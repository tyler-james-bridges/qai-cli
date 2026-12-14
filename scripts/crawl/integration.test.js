const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const { startFixtures } = require('./serve-fixtures');

const CLI = path.join(__dirname, '../../src/index.js');
const API_KEY = 'fc-fixture-key-not-real';

function run(args, fixtures, extraEnv) {
  const summary = path.join(fixtures.dir, 'summary.md');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'crawl', ...args], {
      env: {
        ...process.env,
        FIRECRAWL_API_KEY: API_KEY,
        FIRECRAWL_API_URL: fixtures.apiUrl,
        GITHUB_STEP_SUMMARY: summary,
        ...extraEnv,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (status) => {
      resolve({ status, stdout, stderr, summary });
    });
  });
}

async function fixture(options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-crawl-'));
  const started = await startFixtures(options);
  return { ...started, dir };
}

test('audits a broken fixture offline and a clean one passes', async () => {
  const fixtures = await fixture({ injectSecret: API_KEY });
  try {
    const brokenReport = path.join(fixtures.dir, 'broken.md');
    const broken = await run(
      [fixtures.brokenOrigin + '/', '--report', brokenReport, '--fail-on', 'error'],
      fixtures,
    );
    assert.equal(broken.status, 1, broken.stderr);
    assert.match(broken.stdout, /error/);
    assert.equal(broken.stdout.includes(API_KEY), false);
    assert.equal(broken.stderr.includes(API_KEY), false);
    const markdown = fs.readFileSync(brokenReport, 'utf8');
    const jsonPath = brokenReport.replace(/\.md$/, '.json');
    const jsonText = fs.readFileSync(jsonPath, 'utf8');
    const json = JSON.parse(jsonText);
    assert.equal(markdown.includes(API_KEY), false);
    assert.equal(jsonText.includes(API_KEY), false);
    assert.match(jsonText, /\[REDACTED\]/);
    assert.match(markdown, /pages, .*errors, .*warnings/);
    assert.match(markdown, /## Failing pages/);
    assert.match(markdown, /\| Page \| Errors \| Warnings \|/);
    assert.match(markdown, /## broken-links/);
    assert.match(markdown, /## http-status/);
    assert.match(markdown, /## missing-content/);
    assert.match(markdown, /## performance/);
    assert.match(markdown, /## seo-basics/);
    assert.ok(json.errors > 0);
    assert.ok(json.findings.some((finding) => finding.check === 'broken-links' && finding.severity === 'error'));
    assert.ok(json.findings.some((finding) => finding.check === 'http-status' && /HTTP 404/.test(finding.message)));
    assert.ok(json.findings.some((finding) => finding.check === 'missing-content' && finding.severity === 'error'));
    assert.ok(json.findings.some((finding) => /longer than 2/.test(finding.message)));
    assert.equal(fs.readFileSync(broken.summary, 'utf8').includes('## broken-links'), true);
    assert.equal(fixtures.api.authScheme, 'Bearer');
    assert.equal(fixtures.api.authPresent, true);
    assert.ok(fixtures.api.hits.some((hit) => hit.startsWith('POST /v2/map')));
    assert.ok(fixtures.api.hits.some((hit) => hit.startsWith('POST /v2/batch/scrape')));
    assert.ok(fixtures.broken.hits.some((hit) => hit.method === 'HEAD' && hit.url === '/missing'));
    assert.ok(fixtures.broken.maxInFlight >= 2);

    const cleanReport = path.join(fixtures.dir, 'clean.md');
    const clean = await run([fixtures.cleanOrigin + '/', '--report', cleanReport], fixtures);
    assert.equal(clean.status, 0, clean.stderr);
    const cleanJson = JSON.parse(fs.readFileSync(cleanReport.replace(/\.md$/, '.json'), 'utf8'));
    assert.equal(cleanJson.errors, 0);
    assert.equal(cleanJson.warnings, 0);
    assert.equal(cleanJson.pages.length, 2);
  } finally {
    await fixtures.close();
    fs.rmSync(fixtures.dir, { recursive: true, force: true });
  }
});

test('honors fail-on, filters, the crawl fallback, and a Firecrawl outage', async () => {
  const fixtures = await fixture();
  try {
    const warnOnly = await run(
      [fixtures.brokenOrigin + '/go', '--report', path.join(fixtures.dir, 'go.md'), '--fail-on', 'error'],
      fixtures,
    );
    assert.equal(warnOnly.status, 0, warnOnly.stderr);
    const strict = await run(
      [fixtures.brokenOrigin + '/go', '--report', path.join(fixtures.dir, 'go-warn.md'), '--fail-on', 'warn'],
      fixtures,
    );
    assert.equal(strict.status, 1, strict.stderr);

    const never = await run(
      [fixtures.brokenOrigin + '/', '--report', path.join(fixtures.dir, 'never.md'), '--fail-on', 'never'],
      fixtures,
    );
    assert.equal(never.status, 0, never.stderr);

    const filtered = await run(
      [
        fixtures.brokenOrigin + '/',
        '--exclude',
        '**/empty',
        '--report',
        path.join(fixtures.dir, 'filtered.md'),
      ],
      fixtures,
    );
    const filteredJson = JSON.parse(
      fs.readFileSync(path.join(fixtures.dir, 'filtered.json'), 'utf8'),
    );
    assert.equal(filtered.status, 1);
    assert.ok(filteredJson.pages.every((page) => !page.url.endsWith('/empty')));

    const shallow = await run(
      [
        fixtures.cleanOrigin + '/',
        '--max-depth',
        '0',
        '--report',
        path.join(fixtures.dir, 'shallow.md'),
      ],
      fixtures,
    );
    const shallowJson = JSON.parse(fs.readFileSync(path.join(fixtures.dir, 'shallow.json'), 'utf8'));
    assert.equal(shallow.status, 0, shallow.stderr);
    assert.equal(shallowJson.pages.length, 1);

    const fallback = await run(
      [fixtures.cleanOrigin + '/crawl-fallback', '--report', path.join(fixtures.dir, 'fallback.md')],
      fixtures,
    );
    assert.equal(fallback.status, 0, fallback.stderr);
    assert.ok(fixtures.api.hits.some((hit) => hit.startsWith('POST /v2/crawl')));

    const down = await run(
      [fixtures.cleanOrigin + '/firecrawl-down', '--report', path.join(fixtures.dir, 'down.md')],
      fixtures,
    );
    assert.equal(down.status, 2, down.stdout + down.stderr);
    assert.match(down.stderr, /Firecrawl map failed/);
    assert.match(down.stderr, /status\.firecrawl\.dev/);
    assert.equal(down.stderr.includes(API_KEY), false);
  } finally {
    await fixtures.close();
    fs.rmSync(fixtures.dir, { recursive: true, force: true });
  }
});
