// A loopback Firecrawl v2 adapter for a site with one shared navigation link.
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, readFile, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const { overview } = require('./demo-overview');

function guide(id) {
  const path = `/guide/${id}`;
  const title = id === 1 ? 'Choosing a plan' : `Guide ${id}`;
  const description =
    'Before choosing a plan, count the people who need access to your ' +
    'workspace. Check the monthly usage allowance and what happens when you reach it. ' +
    'Visit Pricing to compare plans and estimate the cost for your team.';
  const html = `<!doctype html><html lang="en"><head><title>${title}</title>
    <link rel="canonical" href="${path}"><meta name="description" content="${title}">
    </head><body><h1>${title}</h1><p>${description}</p>
    <a href="/pricing">Pricing</a></body></html>`;
  return { path, html, markdown: `${title}\n${description}`, links: ['/pricing'] };
}

async function fixture() {
  const guides = Array.from({ length: 100 }, (_, i) => guide(i + 1));
  const pricing = { status: 200, probes: [] };
  const server = createServer(async (req, res) => {
    if (req.url === '/pricing') {
      assert.equal(req.headers.authorization, undefined);
      if (req.method === 'HEAD') pricing.probes.push(pricing.status);
      return res.writeHead(pricing.status).end();
    }
    const page = guides.find((item) => item.path === req.url);
    if (page) {
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(page.html);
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
    const data = guides.map(({ html, markdown, links }, i) => ({
      metadata: { sourceURL: urls[i], statusCode: 200 },
      html,
      markdown,
      links,
    }));
    send({ status: 'completed', total: data.length, completed: data.length, data });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const urls = guides.map(({ path }) => origin + path);
  return { origin, urls, server, pricing };
}

async function demo(cli = require.resolve('../../src/index.js')) {
  const cwd = await mkdtemp(join(tmpdir(), 'qai-shared-link-'));
  const production = await fixture();
  let preview;
  try {
    preview = await fixture();
    const runs = [];
    console.log('Local Firecrawl v2 fixture | 100 guides share one pricing link');
    for (const [name, site, label, status, baseline] of [
      ['Production', production, 'main', 200],
      ['Preview', preview, 'before', 404, 'main.json'],
      ['Repair', preview, 'after', 200, 'before.json'],
    ]) {
      const { origin, urls, pricing } = site;
      pricing.status = status;
      pricing.probes.length = 0;
      const response = await fetch(urls[0]);
      assert.equal(response.status, 200);
      const source = Buffer.from(await response.arrayBuffer());
      assert.ok(source.includes('href="/pricing"'));
      const digest = createHash('sha256').update(source).digest('hex');
      if (baseline) assert.equal(digest, runs[0].digest, '/guide/1 changed during the demo');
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
      console.log(`\n${name} · ${label}.html`);
      let code = 0;
      const result = await promisify(execFile)(process.execPath, [cli, ...args], {
        cwd,
        timeout: 15000,
        env: {
          FIRECRAWL_API_KEY: 'fixture',
          FIRECRAWL_API_URL: origin,
          QAI_CRAWL_DEMO_ORIGIN: origin,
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
      assert.deepEqual(pricing.probes, [status]);
      const [destination] = pricing.probes;
      assert.equal(audit.pages[0].status, response.status);
      assert.deepEqual(audit.pages[0].links, [origin + '/pricing']);
      runs.push({
        name,
        label,
        digest,
        guide: response.status,
        destination,
        code,
        affected: affected.size,
      });
      const hash = digest.slice(0, 10);
      console.log(`GET /guide/1: ${response.status} | HTML ${hash}${baseline ? ' unchanged' : ''}`);
      console.log(
        `HEAD /pricing: ${pricing.probes.length} request | HTTP ${destination} | ` +
          `affected pages: ${affected.size} | exit: ${code}`,
      );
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
    await writeFile(join(cwd, 'index.html'), overview(runs));
    return cwd;
  } finally {
    production.server.close();
    preview?.server.close();
  }
}

if (require.main === module) {
  demo()
    .then((dir) => {
      console.log('\nVerified: /guide/1 stayed unchanged. Its /pricing link broke in the preview.');
      console.log(`Open ${pathToFileURL(join(dir, 'index.html')).href}`);
      console.log(`Reports: ${dir}`);
    })
    .catch((error) => {
      console.error('Demo failed:', error.stderr?.trim() || error.message);
      process.exitCode = 1;
    });
}

module.exports = { demo };
