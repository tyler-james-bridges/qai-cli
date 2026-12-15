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

function run(t, origin, args, key = randomUUID(), baseline) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-crawl-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const summary = path.join(cwd, 'summary.md');
  fs.writeFileSync(summary, 'Earlier step\n');
  if (baseline !== undefined) fs.writeFileSync(path.join(cwd, 'base.json'), baseline);
  const env = {
    ...process.env,
    FIRECRAWL_API_KEY: key,
    FIRECRAWL_API_URL: origin,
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
  assert.match(regression.read('review.html'), /checkout\/start/);
  assert.match(regression.stdout, /3 new/);
  assert.match(regression.read('summary.md'), /3 new/);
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
