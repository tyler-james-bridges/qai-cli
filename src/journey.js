const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { verify, formatHuman } = require('./verify');
const { loadClaim, loadContract } = require('./verify/contract');
const { resolveEvidencePath } = require('./verify/collectors/common');
const { VerificationInputError } = require('./verify/errors');
const { sha256, parseDuration } = require('./verify/utils');
const { observe } = require('./observe-journey');

// Resolve reviewed URLs once, before launching Chrome. A page cannot nominate a file to read.
function snapshot(site, checks) {
  const origin = new URL(checks[0].destination).origin;
  const pages = new Map();
  const filenames = new Set(['task.json', 'verdict.json', 'snapshot.json']);
  for (const check of checks) {
    if (!check.viewport || !check.maxAge || !(parseDuration(check.maxAge) > 0)) {
      throw new VerificationInputError('Recording requires a viewport and positive maxAge.');
    }
    if (!/^[\w-]+\.json$/i.test(check.evidence) || filenames.has(check.evidence.toLowerCase())) {
      throw new VerificationInputError('Use a distinct, non-reserved JSON filename per check.');
    }
    filenames.add(check.evidence.toLowerCase());
    for (const address of [...check.sources, check.destination]) {
      if (pages.has(address)) continue;
      const url = new URL(address);
      if (url.origin !== origin || address !== origin + url.pathname ||
          !/^\/(?:[\w-]+\/)*[\w.-]+\.html$/.test(url.pathname)) {
        throw new VerificationInputError('Use plain .html paths on one origin.');
      }
      const file = resolveEvidencePath(site, url.pathname.slice(1));
      if (!fs.existsSync(file)) {
        throw new VerificationInputError(`Missing snapshot file: ${url.pathname}`);
      }
      pages.set(address, fs.readFileSync(file));
    }
  }
  const files = Object.fromEntries(Array.from(pages, ([url, html]) => [url, sha256(html)]));
  return { pages, files, digest: sha256(JSON.stringify(files)) };
}

async function record(browser, check, index, pages, out) {
  const source = check.sources[index];
  const context = await browser.newContext({
    viewport: check.viewport, offline: true, javaScriptEnabled: false,
    serviceWorkers: 'block', acceptDownloads: false,
  });
  try {
    context.setDefaultTimeout(3500);
    await context.route('**/*', (route) => {
      const req = route.request();
      if (req.resourceType() !== 'document' || req.method() !== 'GET') return route.abort();
      const html = pages.get(req.url());
      return route.fulfill({
        status: html ? 200 : 404, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
        body: html ?? 'Outside the declared static snapshot',
      });
    });
    const page = await context.newPage();
    const row = await observe(page, source, check.link, check.requiredLines);
    const image = `${check.evidence.slice(0, -5)}-${index + 1}.png`;
    const pixels = await page.screenshot({ path: path.join(out, image) });
    return { ...row, image, imageSHA256: sha256(pixels) };
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    return { source, error: 'Browser observation timed out' };
  } finally {
    await context.close();
  }
}

// Use one queue for the entire run, not one pool per viewport or per criterion.
async function recordAll(browser, checks, pages, out, jobs) {
  const records = checks.map((check) => ({ check, journeys: [] }));
  const tasks = records.flatMap((entry) =>
    entry.check.sources.map((_, index) => ({ entry, index })));
  const queue = tasks.values();
  const start = performance.now();
  let failure;
  async function worker() {
    for (const { entry, index } of queue) {
      if (failure) return;
      entry.observedAt ??= new Date().toISOString();
      const startMs = performance.now() - start;
      try {
        const row = await record(browser, entry.check, index, pages, out);
        entry.journeys[index] = { ...row, startMs, endMs: performance.now() - start };
      } catch (error) {
        failure ??= error;
        return;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(tasks.length, jobs) }, worker));
  if (failure) throw failure;
  return records;
}

async function runJourney(args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    site: { type: 'string' }, claim: { type: 'string' }, out: { type: 'string' },
    chrome: { type: 'boolean' }, json: { type: 'boolean' },
    jobs: { type: 'string', default: '3' },
  } });
  const { site, out, claim } = values;
  if (!site || !out || !claim || positionals.length !== 1) {
    throw new VerificationInputError(
      'Usage: qai journey <contract> --site <dir> --claim <file|-> --out <new-dir> [--jobs 1-8] [--chrome] [--json]',
    );
  }
  if (!/^[1-8]$/.test(values.jobs)) {
    throw new VerificationInputError('--jobs must be an integer from 1 to 8.');
  }
  const loaded = loadContract(positionals[0]);
  const checks = loaded.contract.criteria.flatMap((criterion) => criterion.checks);
  if (!checks.every((check) => check.type === 'browser.journey')) {
    throw new VerificationInputError('Recording only supports browser.journey checks.');
  }
  const source = fs.realpathSync(site);
  const { pages, files, digest } = snapshot(source, checks);
  const completion = loadClaim(claim);
  fs.mkdirSync(out, { mode: 0o700 });
  const save = (name, value) => fs.writeFileSync(path.join(out, name), value, { flag: 'wx' });
  const json = (name, value) => save(name, JSON.stringify(value, null, 2) + '\n');
  save('task.json', loaded.raw);
  save('claim.txt', completion.claim);
  json('snapshot.json', { mode: 'offline-static', files, digest });
  const browser = await chromium.launch(values.chrome ? { channel: 'chrome' } : {});
  try {
    const records = await recordAll(browser, checks, pages, out, Number(values.jobs));
    for (const { check, observedAt, journeys } of records) {
      json(check.evidence, {
        observedAt, revision: loaded.contract.revision, snapshotSHA256: digest,
        link: check.link, viewport: check.viewport, journeys,
      });
    }
  } finally {
    await browser.close();
  }
  const { exitCode, report } = await verify({
    contractPath: path.join(out, 'task.json'), claimPath: path.join(out, 'claim.txt'),
    repoPath: source, outPath: path.join(out, 'verdict.json'), json: true,
  });
  console.log(values.json ? JSON.stringify(report, null, 2) : formatHuman(report));
  process.exitCode = exitCode;
}

module.exports = { runJourney };
