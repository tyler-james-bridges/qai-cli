const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { createServer } = require('node:http');
const { once } = require('node:events');
const map = require('./fixtures/map.json');
const batch = require('./fixtures/batch.json');

const cli = path.resolve(__dirname, '../../src/index.js');

async function fixture(t, respond) {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('content-type', 'application/json');
    const data = respond(req, res, body && JSON.parse(body));
    if (data) res.end(JSON.stringify(data));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

function run(t, origin, args, key = randomUUID(), baseline, comparisonKey) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-crawl-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const summary = path.join(cwd, 'summary.md');
  fs.writeFileSync(summary, 'Earlier step\n');
  if (baseline !== undefined) fs.writeFileSync(path.join(cwd, 'base.json'), baseline);
  const env = {
    ...process.env,
    FIRECRAWL_API_KEY: key,
    FIRECRAWL_API_URL: origin,
    QAI_COMPARISON_KEY: comparisonKey,
    GITHUB_STEP_SUMMARY: summary,
  };
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cli, 'crawl', ...args],
      { env, cwd, timeout: 10000 },
      (error, stdout, stderr) => {
        const read = (file) => fs.readFileSync(path.join(cwd, file), 'utf8');
        resolve({ code: error ? error.code : 0, stdout, stderr, read });
      },
    );
  });
}

test('replay the public smoke recording through the SDK without contacting the site', async (t) => {
  const origin = await fixture(t, (req) => {
    if (req.url === '/v2/map') return require('./fixtures/example-map.json');
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'example' };
    assert.equal(req.url, '/v2/batch/scrape/example');
    return require('./fixtures/example-batch.json');
  });
  for (const [threshold, code] of [
    ['error', 0],
    ['warn', 1],
  ]) {
    const result = await run(t, origin, [
      'https://example.com',
      '--limit',
      '1',
      '--fail-on',
      threshold,
    ]);
    assert.equal(result.code, code, result.stderr);
    const data = JSON.parse(result.read('qai-crawl.json'));
    assert.equal(data.pages[0].title, 'Example Domain');
    assert.equal(data.pages[0].status, 200);
    assert.equal(data.pages[0].responseMs, undefined);
    assert.match(result.read('qai-crawl-report.md'), /Errors: 0 \| Warnings: 3/);
  }
});

test('CLI filters map before capping, retries, reconciles missing pages and probes once', async (t) => {
  let maps = 0;
  const heads = [];
  const key = randomUUID();
  const origin = await fixture(t, (req, res, body) => {
    if (req.method === 'HEAD') {
      assert.equal(req.headers.authorization, undefined);
      heads.push(req.url);
      res.statusCode = 404;
      return {};
    }
    assert.ok(req.headers.authorization === `Bearer ${key}`);
    if (req.url === '/v2/map') {
      if (++maps === 1) {
        res.statusCode = 429;
        return { success: false, error: 'Try again' };
      }
      return map;
    }
    if (req.url === '/v2/batch/scrape') {
      assert.deepEqual(body.urls, [origin + '/docs/start', origin + '/docs/gone']);
      for (const format of ['html', 'markdown', 'links']) assert.ok(body.formats.includes(format));
      return { success: true, id: 'fixture' };
    }
    assert.equal(req.url, '/v2/batch/scrape/fixture');
    const response = structuredClone(batch);
    response.data[0].metadata.description = key;
    return response;
  });
  const result = await run(
    t,
    origin,
    [
      origin,
      '--include',
      '/docs/**',
      '--exclude',
      '**/private',
      '--max-depth',
      '2',
      '--limit',
      '2',
      '--budget-ms',
      '150',
      '--report',
      'audit.md',
      '--json',
      'data.json',
    ],
    key,
  );
  assert.equal(result.code, 1, result.stderr);
  const md = result.read('audit.md');
  const raw = result.read('data.json');
  assert.ok(!(md + raw + result.stdout + result.stderr).includes(key));
  assert.equal(result.read('summary.md'), 'Earlier step\n' + md);
  assert.match(md, /Pages crawled: 2 \| Errors: 5 \| Warnings: 1/);
  assert.match(md, /gone: request failed/);
  assert.match(md, /not-found: HTTP 404/);
  assert.match(md, /301 ms/);
  assert.equal(JSON.parse(raw).pages[0].finalUrl, origin + '/docs/current');
  assert.deepEqual(heads, ['/not-found']);
});

test('redact preview values without merging pages or breaking report markup', async (t) => {
  const key = randomUUID();
  const sources = ['/preview?token=DEMO_A&view=full', '/preview?token=DEMO_B&view=full'];
  const link = '/lost?%74oken=DEMO_C&lang=en&X-Amz-Signature=DEMO_D';
  const hits = [];
  const origin = await fixture(t, (req, res) => {
    if (req.method === 'HEAD') {
      hits.push(req.url);
      res.statusCode = 404;
      return {};
    }
    if (req.url === '/v2/map') return { success: true, links: sources.map((url) => ({ url })) };
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'preview' };
    const data = sources.map((sourceURL, i) => ({
      metadata: {
        sourceURL,
        url: `/page/${i}?API_KEY=DEMO_E`,
        statusCode: 200,
        title: `Guide ${i} | Bearer DEMO_F`,
        description: `password=https://example.invalid/DEMO_G\n${key}`,
      },
      markdown: 'Private body DEMO_H. '.repeat(12),
      html: '<html lang="en"><link rel="canonical" href="/"><h1>Guide</h1></html>',
      links: [link],
    }));
    return { success: true, status: 'completed', data };
  });
  const result = await run(t, origin, [origin + sources[0]], key);
  assert.equal(result.code, 1, result.stderr);
  assert.deepEqual(hits, [link]);
  const md = result.read('qai-crawl-report.md');
  const raw = result.read('qai-crawl.json');
  assert.equal(result.read('summary.md'), 'Earlier step\n' + md);
  const output = md + raw + result.stdout + result.stderr;
  assert.ok(!output.includes(key) && !output.includes('DEMO_'));
  const report = JSON.parse(raw);
  const url = origin + '/preview?token=[REDACTED]&view=full';
  const target = origin + '/lost?%74oken=[REDACTED]&lang=en&X-Amz-Signature=[REDACTED]';
  assert.equal(report.pages[0].title, 'Guide 0 | [REDACTED]');
  assert.equal(report.pages[0].description, 'password=[REDACTED]\n[REDACTED]');
  assert.equal(report.pages[0].finalUrl, origin + '/page/0?API_KEY=[REDACTED]');
  assert.deepEqual(report.pages[0].links, [target]);
  assert.deepEqual(report.sharedBrokenLinks, [{ target, affectedPages: 2 }]);
  assert.equal(report.errors, 2);
  assert.equal(report.warnings, 0);
  assert.equal(report.findings[0].message, `Internal link ${target}: HTTP 404.`);
  assert.equal(md.split(`| \`${url}\` | 1 | 0 |`).length - 1, 2);
  assert.ok(md.includes(`| \`${target}\` | 2 |`));
  assert.ok(md.includes(`- **error** \`${url}\` \`Internal link ${target}: HTTP 404.\``));
});

async function linkedPages(t, links, onHead, count = 1) {
  const data = Array.from({ length: count }, (_, i) => ({
    metadata: {
      sourceURL: `/guide/${i}`,
      url: i === 0 ? '/published' : `/guide/${i}`,
      statusCode: 200,
      title: `Guide ${i}`,
      description: 'An example guide',
    },
    html: '<html lang="en"><link rel="canonical" href="/"><h1>Guide</h1></html>',
    markdown: 'A paragraph of guide content. '.repeat(8),
    links,
  }));
  return fixture(t, (req, res) => {
    if (req.method === 'HEAD') {
      assert.equal(req.headers.authorization, undefined);
      onHead(req, res);
      return;
    }
    if (req.url === '/v2/map') {
      return { success: true, links: data.map((doc) => ({ url: doc.metadata.sourceURL })) };
    }
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'guides' };
    assert.equal(req.url, '/v2/batch/scrape/guides');
    return { success: true, status: 'completed', data };
  });
}

test('seven stalled HEADs leave capacity to drain shared links despite failures', async (t) => {
  const targets = Array.from({ length: 24 }, (_, i) => `/probe/${i}`);
  const links = [...targets, '/probe/8#again', '/guide/0', '/published#section'];
  const requests = [];
  const held = [];
  let active = 0;
  let peak = 0;
  const origin = await linkedPages(
    t,
    links,
    (req, res) => {
      const n = requests.push(req.url);
      peak = Math.max(peak, ++active);
      res.on('close', () => active--);
      // Release on progress, not a sleep: a pool waiting for a whole batch would stall.
      if (n <= 7) return held.push(res);
      setImmediate(() => {
        if (n === 8) return res.destroy();
        res.writeHead(n === 9 ? 404 : n === 10 ? 503 : 200).end();
        if (n === targets.length) held.forEach((pending) => pending.end());
      });
    },
    48,
  );

  const result = await run(t, origin, [origin + '/guide/0', '--timeout', '5s']);
  assert.equal(result.code, 1, result.stderr);
  assert.equal(peak, 8);
  assert.deepEqual([...requests].sort(), targets.sort());
  const report = JSON.parse(result.read('qai-crawl.json'));
  assert.equal(report.errors, 144);
  assert.equal(report.warnings, 0);
  const sources = new Set(Array.from({ length: 48 }, (_, i) => `${origin}/guide/${i}`));
  for (const [i, reason] of ['request failed', 'HTTP 404', 'HTTP 503'].entries()) {
    const target = origin + requests[7 + i];
    const findings = report.findings.filter((f) => f.target === target);
    assert.deepEqual(new Set(findings.map((f) => f.url)), sources);
    assert.ok(findings.every((f) => f.message.includes(reason)));
  }
});

test('external opt-in warns on another loopback origin without contacting it', async (t) => {
  let hits = 0;
  const other = await fixture(t, () => {
    hits++;
    return {};
  });
  const origin = await linkedPages(t, [other + '/private'], () => assert.fail('unexpected HEAD'));
  const args = [origin + '/guide/0', '--fail-on', 'warn'];
  const skip = await run(t, origin, args);
  assert.equal(skip.code, 0, skip.stderr);
  assert.deepEqual(JSON.parse(skip.read('qai-crawl.json')).findings, []);
  const check = await run(t, origin, [...args, '--check-external']);
  assert.equal(check.code, 1, check.stderr);
  const { findings } = JSON.parse(check.read('qai-crawl.json'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].target, other + '/private');
  assert.equal(hits, 0);
});

test('a hanging HEAD hits the overall deadline even with --fail-on never', async (t) => {
  const requests = [];
  const origin = await linkedPages(t, ['/hang'], (req) => requests.push(req.url));
  const result = await run(t, origin, [
    origin + '/guide/0',
    '--timeout',
    '1s',
    '--fail-on',
    'never',
  ]);
  assert.deepEqual(requests, ['/hang']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /--timeout/);
  assert.equal(result.read('summary.md'), 'Earlier step\n');
});

test('gate the preview on new issues, then verify the fix without hiding old errors', async (t) => {
  const origin = await linkedPages(t, ['/checkout/start'], (_, res) => res.writeHead(404).end(), 3);
  const seed = origin + '/guide/0';
  const flags = [seed, '--baseline', 'base.json', '--html', 'review.html', '--fail-on', 'warn'];
  const base = await run(t, origin, [seed]);
  assert.equal(base.code, 1);
  const existing = await run(t, origin, flags, undefined, base.read('qai-crawl.json'));
  assert.equal(existing.code, 0, existing.stderr);
  assert.equal(JSON.parse(existing.read('qai-crawl.json')).comparison.unchanged, 3);
  const good = await linkedPages(t, ['/checkout'], (_, res) => res.writeHead(200).end(), 3);
  const fixed = await run(
    t,
    good,
    [good + '/guide/0', ...flags.slice(1)],
    undefined,
    base.read('qai-crawl.json'),
  );
  assert.equal(fixed.code, 0, fixed.stderr);
  assert.equal(JSON.parse(fixed.read('qai-crawl.json')).comparison.resolved.length, 3);
  const regression = await run(t, origin, flags, undefined, fixed.read('qai-crawl.json'));
  assert.equal(regression.code, 1, regression.stderr);
  assert.equal(JSON.parse(regression.read('qai-crawl.json')).comparison.added.length, 3);
  const review = regression.read('review.html');
  assert.ok(review.includes(`href="${seed}"`));
  assert.ok(review.includes(`href="${origin}/checkout/start"`));
  assert.match(review, /Follow the link/);
  assert.match(review, /Copy steps/);
  assert.doesNotMatch(review, /demo snapshot/i);
  assert.match(regression.stdout, /3 new/);
  assert.match(regression.read('summary.md'), /3 new/);
});

test('required link distinguishes a repair from deletion, unavailable evidence and redirects', async (t) => {
  let status = 404;
  const probes = [];
  const docs = [0, 1].map((i) => ({
    metadata: { sourceURL: `/guide/${i}`, statusCode: 200 },
    html: `<html lang="en"><title>Guide ${i}</title><link rel="canonical" href="/guide/${i}">
      <meta name="description" content="Guide"><h1>Guide</h1>
      <a href="/pricing#plans">Plans</a></html>`,
    markdown: 'guide '.repeat(50), links: ['/pricing#plans'],
  }));
  const origin = await fixture(t, (req, res) => {
    if (req.method === 'HEAD') {
      probes.push(req.url);
      res.writeHead(status).end();
      return;
    }
    if (req.url === '/v2/map') return { success: true, links: docs.map(d => ({ url: d.metadata.sourceURL })) };
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'guides' };
    return { success: true, status: 'completed', data: docs };
  });
  const seed = origin + '/guide/0';
  const before = (await run(t, origin, [seed])).read('qai-crawl.json');
  const flags = [seed, '--baseline', 'base.json', '--html', 'review.html'];
  const check = async (code, extra = []) => {
    probes.length = 0;
    const r = await run(t, origin, [...flags, '--require-link', '/pricing', ...extra], undefined, before);
    assert.equal(r.code, code, r.stderr);
    const {comparison} = JSON.parse(r.read('qai-crawl.json'));
    for (const output of [r.stdout, r.read('summary.md'), r.read('review.html')]) {
      assert.match(output, /Required link/);
      assert.match(output, /\/pricing/);
    }
    return comparison;
  };
  const originals = structuredClone(docs);
  for (const d of docs) { d.links = []; d.html = d.html.replace(/<a .*?<\/a>/, ''); }
  const ordinary = await run(t, origin, [...flags, '--require-coverage'], undefined, before);
  assert.equal(ordinary.code, 0);
  assert.equal(JSON.parse(ordinary.read('qai-crawl.json')).comparison.resolved.length, 2);
  const deleted = await check(1);
  assert.equal(deleted.coverage.checked, 2);
  assert.equal(deleted.resolved.length, 0);
  assert.deepEqual(deleted.requiredLink.missing, ['/guide/0', '/guide/1']);
  assert.equal(deleted.requiredLink.head, 'not requested');
  assert.deepEqual(probes, []);
  assert.deepEqual((await check(0, ['--fail-on', 'never'])).requiredLink, deleted.requiredLink);
  status = 200;
  docs[0] = originals[0];
  const partial = await check(1);
  assert.deepEqual(partial.requiredLink.missing, ['/guide/1']);
  assert.equal(partial.resolved.length, 1);
  assert.deepEqual(probes, ['/pricing']);
  docs[1].links = ['/pricing']; // extraction alone cannot prove an anchor exists
  assert.deepEqual((await check(1)).requiredLink.unverified, ['/guide/1']);
  docs[1] = {...originals[1], links: undefined};
  assert.deepEqual((await check(1)).requiredLink.unverified, ['/guide/1']);
  docs.pop();
  assert.deepEqual((await check(1)).requiredLink.unverified, ['/guide/1']);
  docs.push(originals[1]);
  for (status of [302, 204, 404]) {
    const failed = await check(1);
    assert.equal(failed.resolved.length, 0);
    assert.equal(failed.requiredLink.head, status);
  }
  status = 200;
  const repaired = await check(0);
  assert.equal(repaired.resolved.length, 2);
  assert.equal(repaired.requiredLink.present, 2);
  assert.equal(repaired.requiredLink.head, 200);
  assert.deepEqual(probes, ['/pricing']);
  const withWarning = JSON.parse(before);
  withWarning.findings.push({ url: seed, check: 'performance', severity: 'warn',
    message: 'Crawl-time response: 9000 ms (budget 3000 ms).' });
  withWarning.warnings++;
  const prior = await run(t, origin, [...flags, '--require-link', '/pricing'], undefined, JSON.stringify(withWarning));
  assert.equal(prior.code, 0, prior.stderr);
  assert.match(prior.read('summary.md'), /Some prior findings could not be retested/);
});

test('reject unsafe, repeated or unscoped required routes before discovery', async (t) => {
  const origin = await fixture(t, () => assert.fail('unexpected discovery request'));
  const baseline = JSON.stringify({ pages: [{ url: origin }], findings: [] });
  const routes = ['//other.test', '/a/../pricing', '/a?token=secret', '/pricing#plans', '/a\\b'];
  for (const args of [
    ['--require-link', '/pricing'],
    ['--baseline', 'base.json', '--require-link', '/pricing', '--require-link', '/different'],
    ...routes.map(route => ['--baseline', 'base.json', '--require-link', route]),
  ]) {
    const result = await run(t, origin, [origin, ...args], undefined, baseline);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--require-link/);
    assert.doesNotMatch(result.stderr, /secret/);
  }
});

test('a missing clean baseline path is visible even if another page replaces it', async (t) => {
  const origin = await linkedPages(t, [], () => assert.fail('unexpected HEAD'), 2);
  const baseline = JSON.stringify({
    pages: [{ url: 'https://main.test/guide/0' }, { url: 'https://main.test/bag?token=DEMO' }],
    findings: [],
  });
  const args = [origin + '/guide/0', '--baseline', 'base.json', '--html', 'review.html'];
  const partial = await run(t, origin, args, undefined, baseline);
  assert.equal(partial.code, 0, partial.stderr);
  assert.match(partial.stdout, /PARTIAL/);
  const strict = await run(t, origin, [...args, '--require-coverage'], undefined, baseline);
  assert.equal(strict.code, 1, strict.stderr);
  assert.match(strict.stdout, /BLOCKED/);
  const data = JSON.parse(strict.read('qai-crawl.json'));
  assert.deepEqual(data.comparison.coverage, {
    checked: 1,
    total: 2,
    required: true,
    gaps: [{ path: '/bag?token=[REDACTED]', reason: 'not crawled', count: 1 }],
  });
  assert.equal(data.errors, 0);
  assert.equal(data.comparison.unverified, 0);
  for (const output of [
    strict.stdout,
    strict.read('summary.md'),
    strict.read('review.html'),
    strict.read('qai-crawl-report.md'),
  ]) {
    assert.match(output, /1 of 2 baseline pages/);
    assert.match(output, /\/bag/);
    assert.doesNotMatch(output, /DEMO/);
  }
  const observe = await run(
    t,
    origin,
    [...args, '--require-coverage', '--fail-on', 'never'],
    undefined,
    baseline,
  );
  assert.equal(observe.code, 0, observe.stderr);
  assert.match(observe.stdout, /REPORT ONLY/);
  const summary = observe.read('summary.md');
  assert.match(summary, /Report only/);
  assert.doesNotMatch(summary, /Full baseline coverage required/);
});

test('reject an invalid baseline or conflicting report paths before spending credits', async (t) => {
  let calls = 0;
  const origin = await fixture(t, (req, res) => {
    calls++;
    res.statusCode = 401;
    return { success: false };
  });
  for (const flags of [
    ['--baseline', 'base.json'],
    ['--require-coverage'],
    ['--html', 'qai-crawl.json'],
    ['--baseline', './qai-crawl.json'],
    ['--report', './summary.md'],
  ]) {
    const result = await run(t, origin, [origin, ...flags], undefined, '{bad JSON');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /baseline|path/i);
  }
  assert.equal(calls, 0);
});

test('conflicting batch entries for one URL must not pass based on their order', async (t) => {
  let statuses;
  const origin = await fixture(t, (req) => {
    if (req.url === '/v2/map') return { success: true, links: [] };
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'duplicate' };
    const data = statuses.map((statusCode) => ({ metadata: { sourceURL: origin, statusCode } }));
    return { success: true, status: 'completed', data };
  });
  for (statuses of [
    [503, 200],
    [200, 503],
  ]) {
    const result = await run(t, origin, [origin, '--fail-on', 'never']);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /conflicting.*retry/i);
    assert.equal(result.read('summary.md'), 'Earlier step\n');
  }
  statuses = [200, 200];
  const repeated = await run(t, origin, [origin, '--fail-on', 'never']);
  assert.equal(repeated.code, 0, repeated.stderr);
  assert.equal(JSON.parse(repeated.read('qai-crawl.json')).pages.length, 1);
});

test('strict comparisons distinguish identical and changed masked routes without exposing values', async (t) => {
  const secret = require('node:crypto').randomBytes(32).toString('hex');
  let path;
  const origin = await fixture(t, (req, res, body) => {
    if (req.url === '/v2/map') return { success: true, links: [] };
    if (req.url === '/v2/batch/scrape') {
      path = body.urls[0];
      return { success: true, id: 'sample' };
    }
    const metadata = { sourceURL: path, statusCode: 200, title: 'Bag', description: 'Bag' };
    const html = '<html lang="en"><link rel="canonical" href="/"><h1>Bag</h1></html>';
    return {
      success: true,
      status: 'completed',
      data: [{ metadata, html, markdown: 'Bag '.repeat(60) }],
    };
  });
  const url = origin + '/bag?token=SYNTHETIC_A';
  const base = await run(t, origin, [url], undefined, undefined, secret);
  assert.equal(base.code, 0, base.stderr);
  const raw = base.read('qai-crawl.json');
  const flags = ['--baseline', 'base.json', '--require-coverage', '--html', 'report.html'];
  for (const [target, key, expected] of [
    [url, secret, 0],
    [url.replace('_A', '_B'), secret, 1],
    [url, undefined, 1],
    [url, 'c'.repeat(64), 1],
  ]) {
    const result = await run(t, origin, [target, ...flags], undefined, raw, key);
    assert.equal(result.code, expected, result.stderr);
    const json = result.read('qai-crawl.json');
    const display =
      result.read('report.html') + result.read('summary.md') + result.stdout + result.stderr;
    assert.ok(
      ![secret, 'SYNTHETIC_', 'c'.repeat(64)].some((s) => (display + json + raw).includes(s)),
    );
    assert.equal(JSON.parse(json).comparison.coverage.checked, expected === 0 ? 1 : 0);
    assert.ok(!display.includes('urlProof'));
    if (expected === 0) assert.notDeepEqual(JSON.parse(json).urlProof, JSON.parse(raw).urlProof);
  }
});

test('masked link comparisons require matching evidence, not a copied proof or missing links', async (t) => {
  const secret = require('node:crypto').randomBytes(32).toString('hex');
  let links;
  let status;
  const origin = await fixture(t, (req, res) => {
    if (req.method === 'HEAD') {
      res.statusCode = status;
      return {};
    }
    if (req.url === '/v2/map') return { success: true, links: [] };
    if (req.url === '/v2/batch/scrape') return { success: true, id: 'sample' };
    const metadata = { sourceURL: origin, statusCode: 200, title: 'Bag', description: 'Bag' };
    const html = '<html lang="en"><link rel="canonical" href="/"><h1>Bag</h1></html>';
    return {
      success: true,
      status: 'completed',
      data: [{ metadata, html, markdown: 'Bag '.repeat(60), links }],
    };
  });
  async function check(targets, code, base) {
    links = targets;
    status = code;
    const args = base ? [origin, '--baseline', 'base.json'] : [origin];
    const r = await run(t, origin, args, undefined, base && JSON.stringify(base), secret);
    const raw = r.read('qai-crawl.json');
    assert.ok(!raw.includes(secret) && !raw.includes('SYNTHETIC_'));
    return { report: JSON.parse(raw), exit: r.code };
  }
  const a = ['/buy?token=SYNTHETIC_A'];
  const b = ['/buy?token=SYNTHETIC_B'];
  const { report: prior } = await check(a, 404);
  const { report: other } = await check(b, 200);
  assert.equal((await check(a, 404, prior)).exit, 0);
  assert.equal((await check(b, 404, prior)).exit, 1);
  assert.equal((await check(b, 404, { ...prior, urlProof: other.urlProof })).exit, 1);
  const { report: unknown } = await check(undefined, 200, prior);
  assert.equal(unknown.comparison.unverified, 1);
  assert.equal(unknown.comparison.resolved.length, 0);
  const { report: removed } = await check([], 200, prior);
  assert.equal(removed.comparison.resolved.length, 1);
});

test('invalid comparison keys fail before contacting Firecrawl', async (t) => {
  const origin = await fixture(t, () => assert.fail('unexpected API request'));
  for (const key of ['too-short', 'z'.repeat(64), 'f'.repeat(64)]) {
    const result = await run(t, origin, [origin], 'f'.repeat(64), undefined, key);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /QAI_COMPARISON_KEY/);
    assert.ok(!result.stderr.includes(key));
  }
});

test('invalid batch evidence is a tool error even when findings cannot fail CI', async (t) => {
  const key = randomUUID();
  for (const scenario of ['missing job id', 'unidentified document', 'invalid status']) {
    const origin = await fixture(t, (req) => {
      if (req.url === '/v2/map') return { success: true, links: [] };
      if (req.url === '/v2/batch/scrape') {
        return scenario === 'missing job id' ? { success: true } : { success: true, id: 'test' };
      }
      const metadata =
        scenario === 'unidentified document'
          ? { statusCode: 200 }
          : { sourceURL: origin, statusCode: 'unknown' };
      return { success: true, status: 'completed', data: [{ metadata, title: key }] };
    });
    const result = await run(t, origin, [origin, '--fail-on', 'never'], key);
    assert.equal(result.code, 2, scenario);
    assert.match(result.stderr, /Firecrawl.*retry/i);
    assert.ok(!(result.stdout + result.stderr).includes(key));
    assert.equal(result.read('summary.md'), 'Earlier step\n');
  }
});

test('a failed batch start retries with the same idempotency key', async (t) => {
  const ids = [];
  const origin = await fixture(t, (req, res) => {
    if (req.url === '/v2/map') return { success: true, links: [] };
    if (req.url === '/v2/batch/scrape') {
      ids.push(req.headers['x-idempotency-key']);
      if (ids.length === 1) {
        res.statusCode = 503;
        return { success: false };
      }
      return { success: true, id: 'retry' };
    }
    return { success: true, status: 'completed', total: 1, completed: 0, data: [] };
  });
  const result = await run(t, origin, [origin]);
  assert.equal(result.code, 1, result.stderr);
  assert.equal(ids.length, 2);
  assert.ok(ids[0]);
  assert.equal(ids[0], ids[1]);
  assert.match(result.read('qai-crawl-report.md'), /Page fetch failed/);
});

test('bad input, missing key, rejected key and deadline are tool errors even with never', async (t) => {
  const key = randomUUID();
  const origin = await fixture(t, (req, res, body) => {
    if (body.url.endsWith('/hang')) return;
    res.statusCode = 401;
    return { success: false, error: key };
  });
  for (const [args, secret, hint] of [
    [[origin], '', /set FIRECRAWL_API_KEY/i],
    [['file:///tmp'], key, /https?/i],
    [[origin, '--limit', '0'], key, /limit/],
    [[origin, '--fail-on', 'never'], key, /FIRECRAWL_API_KEY/],
    [[origin + '/hang', '--timeout', '100ms'], key, /--timeout/],
  ]) {
    const result = await run(t, origin, args, secret);
    assert.equal(result.code, 2);
    assert.ok(!(result.stdout + result.stderr).includes(key));
    assert.match(result.stderr, hint);
  }
});
