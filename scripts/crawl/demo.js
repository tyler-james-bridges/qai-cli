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

function guide(id, omitLink) {
  const path = `/guide/${id}`;
  const title = id === 1 ? 'Choosing a plan' : `Guide ${id}`;
  const description =
    'Before choosing a plan, count the people who need access to your ' +
    'workspace. Check the monthly usage allowance and what happens when you reach it. ' +
    'Visit Pricing to compare plans and estimate the cost for your team.';
  const link = omitLink ? '' : '<a href="/pricing">Pricing</a>';
  const html = `<!doctype html><html lang="en"><head><title>${title}</title>
    <link rel="canonical" href="${path}"><meta name="description" content="${title}">
    </head><body><h1>${title}</h1><p>${description}</p>
    ${link}</body></html>`;
  return { path, html, markdown: `${title}\n${description}`, links: omitLink ? [] : ['/pricing'] };
}

async function fixture({ omitLink = false, status = 200, html = '', home = '<h1>Home</h1>' } = {}) {
  const guides = Array.from({ length: 100 }, (_, i) => guide(i + 1, omitLink));
  const pricing = { status, probes: [] };
  const server = createServer(async (req, res) => {
    if (req.url === '/pricing') {
      assert.equal(req.headers.authorization, undefined);
      if (req.method === 'HEAD') pricing.probes.push(pricing.status);
      if (pricing.status === 302) return res.writeHead(302, { Location: '/' }).end();
      return res.writeHead(pricing.status, { 'Content-Type': 'text/html' }).end(html);
    }
    if (req.url === '/') {
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(home);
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
  function setPricingLinks(enabled) {
    for (let i = 0; i < guides.length; i++) guides[i] = guide(i + 1, !enabled);
  }
  return { origin, urls, server, pricing, setPricingLinks };
}

async function crawl({ cli = require.resolve('../../src/index.js'), cwd, origin, label, baseline, requireLink }) {
  const args = [
    'crawl', `${origin}/guide/1`, '--report', `${label}.md`,
    '--json', `${label}.json`, '--html', `${label}.html`,
  ];
  if (baseline) args.push('--baseline', baseline, '--require-coverage');
  if (requireLink) args.push('--require-link', requireLink);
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
  const audit = JSON.parse(await readFile(join(cwd, `${label}.json`), 'utf8'));
  return { code, audit, stdout: result.stdout };
}

async function demo(cli = require.resolve('../../src/index.js')) {
  const { pricingReview } = require('../../dist/crawl/html');
  const cwd = await mkdtemp(join(tmpdir(), 'qai-shared-link-'));
  const plans = { html: '<h1>Pricing</h1><p>Starter: $10 per month</p>' };
  const production = await fixture(plans);
  let preview;
  try {
    preview = await fixture(plans);
    const runs = [];
    console.log('Local Firecrawl v2 fixture | 100 guides share one pricing link');
    for (const [name, site, label, status, baseline] of [
      ['Production', production, 'main', 200],
      ['Preview', preview, 'before', 404, 'main.json'],
      ['Fix A', preview, 'removed', 404, 'before.json'],
      ['Fix B', preview, 'after', 200, 'before.json'],
    ]) {
      const { origin, urls, pricing } = site;
      const removed = label === 'removed';
      site.setPricingLinks(!removed);
      pricing.status = status;
      pricing.probes.length = 0;
      const response = await fetch(urls[0]);
      assert.equal(response.status, 200);
      const source = Buffer.from(await response.arrayBuffer());
      assert.equal(source.includes('href="/pricing"'), !removed);
      const digest = createHash('sha256').update(source).digest('hex');
      if (removed) assert.notEqual(digest, runs[0].digest);
      else if (baseline) assert.equal(digest, runs[0].digest, '/guide/1 changed unexpectedly');
      console.log(`\n${name} · ${label}.html`);
      if (removed) {
        const control = await crawl({ cli, cwd, origin, label: 'control', baseline });
        assert.equal(control.code, 0);
        assert.equal(control.audit.comparison.coverage.checked, urls.length);
        assert.equal(control.audit.comparison.resolved.length, urls.length);
        assert.deepEqual(pricing.probes, []);
        const resolved = control.audit.comparison.resolved.length;
        console.log(`Without --require-link: ${resolved} resolved | exit: ${control.code}`);
      }
      const { code, audit, stdout } = await crawl({
        cli, cwd, origin, label, baseline, requireLink: baseline && '/pricing',
      });
      process.stdout.write(stdout);
      const affected = new Set(audit.findings.map((f) => f.url));
      assert.deepEqual(pricing.probes, removed ? [] : [status]);
      const destination = pricing.probes[0] ?? null;
      assert.equal(audit.pages[0].status, response.status);
      for (const page of audit.pages) {
        assert.equal(page.status, 200);
        assert.deepEqual(page.links, removed ? [] : [origin + '/pricing']);
      }
      runs.push({
        name,
        label,
        digest,
        guide: response.status,
        destination,
        code,
        affected: affected.size,
        requests: pricing.probes.length,
        audit,
      });
      const hash = digest.slice(0, 10);
      const count = removed ? audit.comparison.requiredLink.missing.length : affected.size;
      console.log(`GET /guide/1: ${response.status} | HTML ${hash}${removed ? ' changed' : baseline ? ' unchanged' : ''}`);
      console.log(
        (removed ? 'HEAD /pricing: not requested' :
          `HEAD /pricing: ${pricing.probes.length} request | HTTP ${destination}`) +
          ` | affected pages: ${count} | exit: ${code}`,
      );
      assert.equal(code, destination === 200 ? 0 : 1);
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
        assert.equal(audit.comparison.resolved.length, destination === 200 ? urls.length : 0);
        assert.deepEqual(audit.comparison.requiredLink, {
          path: '/pricing', head: destination ?? 'not requested', present: removed ? 0 : urls.length,
          missing: removed ? urls.map(url => new URL(url).pathname) : [], unverified: [],
        });
      }
      if (expected.length) {
        assert.ok(report.includes(`| \`${target}\` | ${urls.length} |`));
      } else {
        assert.ok(report.includes(baseline ? 'No crawl findings.' : 'No findings.'));
      }
      assert.ok(
        audit.findings.every(
          (f) => f.check === 'broken-links' && f.message.includes('/pricing: HTTP 404'),
        ),
      );
    }
    const [, before, removed, after] = runs;
    assert.deepEqual(before.audit.comparison.added, after.audit.comparison.resolved);
    assert.equal(after.audit.comparison.unverified, 0);
    await writeFile(join(cwd, 'review.html'), pricingReview(before, removed, after));
    const evidence = runs.map(({ audit, ...run }) => ({
      ...run, errors: audit.errors, requiredLink: audit.comparison?.requiredLink,
    }));
    await writeFile(join(cwd, 'probes.json'), JSON.stringify(evidence, null, 2) + '\n');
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
      console.log('\nVerified: both attempts cleared the crawl errors. Only Fix B kept the links and returned HTTP 200.');
      console.log(`Open ${pathToFileURL(join(dir, 'index.html')).href}`);
      console.log(`Compare ${pathToFileURL(join(dir, 'review.html')).href}`);
      console.log(`Reports: ${dir}`);
    })
    .catch((error) => {
      console.error('Demo failed:', error.stderr?.trim() || error.message);
      process.exitCode = 1;
    });
}

module.exports = { demo, fixture, crawl };
