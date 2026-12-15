// A loopback Firecrawl v2 adapter for a site with one shared navigation link.
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');

async function demo(cli = require.resolve('../../src/index.js')) {
  const cwd = await mkdtemp(join(tmpdir(), 'qai-shared-link-'));
  const paths = Array.from({ length: 100 }, (_, i) => `/guide/${i + 1}`);
  let destination = 404;
  let heads = 0;
  const server = createServer(async (req, res) => {
    if (req.method === 'HEAD' && req.url === '/pricing') {
      assert.equal(req.headers.authorization, undefined);
      heads++;
      return res.writeHead(destination).end();
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const send = (data) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, ...data }));
    };
    if (req.url === '/v2/map') return send({ links: urls.map((url) => ({ url })) });
    if (req.url === '/v2/batch/scrape') {
      assert.deepEqual(JSON.parse(body).urls, urls);
      return send({ id: 'guides' });
    }
    if (req.url !== '/v2/batch/scrape/guides') return res.writeHead(404).end();
    const data = urls.map((url, i) => {
      const title = `Guide ${i + 1}`;
      const markdown = `${title}\n${'Follow the setup instructions and verify your changes. '.repeat(4)}`;
      const html = `<html lang="en"><head><title>${title}</title>
        <link rel="canonical" href="${url}"><meta name="description" content="${title}">
        </head><body><h1>${title}</h1><p>${markdown}</p>
        <a href="/pricing">Pricing</a></body></html>`;
      return { metadata: { sourceURL: url, statusCode: 200 }, html, markdown, links: ['/pricing'] };
    });
    send({ status: 'completed', total: data.length, completed: data.length, data });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const urls = paths.map((path) => origin + path);
  console.log('Local Firecrawl v2 fixture | 100 guides share one pricing link');
  try {
    for (const [label, status, baseline] of [
      ['main', 200],
      ['before', 404, 'main.json'],
      ['after', 200, 'before.json'],
    ]) {
      destination = status;
      heads = 0;
      const args = [
        'crawl',
        urls[0],
        '--report',
        `${label}.md`,
        '--json',
        `${label}.json`,
        '--html',
        `${label}.html`,
      ];
      if (baseline) args.push('--baseline', baseline, '--require-coverage');
      console.log(`\n${label}.html · /pricing returns HTTP ${destination}`);
      let code = 0;
      const result = await promisify(execFile)(process.execPath, [cli, ...args], {
        cwd,
        timeout: 15000,
        env: {
          ...process.env,
          FIRECRAWL_API_KEY: 'fixture',
          FIRECRAWL_API_URL: origin,
          QAI_CRAWL_DEMO_ORIGIN: origin,
          GITHUB_STEP_SUMMARY: '',
          NO_PROXY: '127.0.0.1',
        },
      }).catch((error) => {
        if (error.code !== 1) throw error;
        code = error.code;
        return error;
      });
      process.stdout.write(result.stdout);
      const audit = JSON.parse(await readFile(join(cwd, `${label}.json`), 'utf8'));
      const affected = new Set(audit.findings.map((f) => f.url));
      console.log(
        `HEAD /pricing: ${heads} request | affected pages: ${affected.size} | exit: ${code}`,
      );
      assert.equal(heads, 1);
      assert.equal(code, destination === 404 ? 1 : 0);
      assert.deepEqual(
        audit.pages.map((p) => p.url),
        urls,
      );
      assert.deepEqual(affected, new Set(destination === 404 ? urls : []));
      assert.equal(audit.errors, affected.size);
      assert.equal(audit.warnings, 0);
      const target = origin + '/pricing';
      const expected = destination === 404 ? [{ target, affectedPages: urls.length }] : [];
      assert.deepEqual(audit.sharedBrokenLinks, expected);
      const report = await readFile(join(cwd, `${label}.md`), 'utf8');
      if (baseline) {
        assert.equal(audit.comparison.coverage.checked, urls.length);
        assert.equal(audit.comparison.added.length, affected.size);
        assert.equal(audit.comparison.resolved.length, urls.length - affected.size);
      }
      if (expected.length) {
        assert.ok(report.includes(`| \`${target}\` | ${urls.length} |`));
      } else {
        assert.ok(report.includes('No findings.'));
      }
      assert.ok(
        audit.findings.every(
          (f) => f.check === 'broken-links' && f.message.includes('/pricing: HTTP 404'),
        ),
      );
    }
    return cwd;
  } finally {
    server.close();
  }
}

if (require.main === module) {
  demo().then((dir) => {
    console.log('\nVerified baseline, regression and repair. Compare before.html with after.html.');
    console.log('These are local snapshots. The fixture has stopped. Replay with npm run demo:crawl.');
    console.log(`Reports: ${dir}`);
  });
}

module.exports = { demo };
