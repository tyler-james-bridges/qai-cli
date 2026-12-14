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

function run(t, origin, args, key = randomUUID()) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-crawl-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const summary = path.join(cwd, 'summary.md');
  fs.writeFileSync(summary, 'Earlier step\n');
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
