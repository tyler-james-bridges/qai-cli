const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { audit, exitCode, markdown, json } = require('../../dist/crawl/report');

const page = {
  url: 'https://site.test/',
  finalUrl: 'https://site.test/',
  status: 200,
  title: 'Hello',
  description: 'Welcome',
  h1Count: 1,
  markdownLength: 200,
  hasLang: true,
  hasCanonical: true,
  noindex: false,
  links: [],
};

function run(overrides = {}, statuses = new Map(), checkExternal = false) {
  return audit([{ ...page, ...overrides }], { statuses, budgetMs: 3000, checkExternal }, 42);
}

test('all checks pass at the inclusive limits and with unknown timings', () => {
  const result = run({ responseMs: 3000, htmlBytes: 2 * 1024 * 1024, redirects: 2 });
  assert.deepEqual(result.findings, []);
  assert.deepEqual(run().findings, []);
  assert.equal(exitCode(result, 'warn'), 0);
});

test('broken-links uses failed and HTTP results, external only by request', () => {
  const links = ['ok', 'missing', 'failed'].map((path) => page.url + path);
  links.push('https://other.test/');
  const statuses = new Map(links.map((link, i) => [link, [200, 404, null, 502][i]]));
  const result = run({ links }, statuses);
  assert.equal(result.errors, 2);
  assert.equal(result.warnings, 0);
  assert.match(result.findings[0].message, /missing.*404/);
  assert.match(result.findings[1].message, /failed/);
  assert.equal(run({ links }, statuses, true).warnings, 1);
});

test('http-status reports non-2xx, long chains and unavailable pages', () => {
  for (const status of [301, 400, 503, null]) {
    const result = run({ status });
    assert.equal(result.errors, 1);
    assert.equal(result.findings[0].check, 'http-status');
  }
  assert.equal(run({ redirects: 3 }).warnings, 1);
});

test('missing-content distinguishes missing titles and short pages from metadata warnings', () => {
  const result = run({ markdownLength: 199, title: '', description: '', h1Count: 0 });
  assert.equal(result.errors, 2);
  assert.equal(result.warnings, 2);
  assert.ok(result.findings.every((f) => f.check === 'missing-content'));
  assert.equal(run({ h1Count: 2 }).warnings, 1);
  const second = { ...page, url: page.url + 'copy', title: ' HELLO ' };
  const duplicate = audit([page, second], { statuses: new Map(), budgetMs: 1 }, 0);
  assert.deepEqual(
    duplicate.findings.map((f) => f.url),
    [page.url, second.url],
  );
});

test('performance uses strict crawl-time budgets, not job duration', () => {
  assert.equal(run({ responseMs: 6000 }).warnings, 1);
  assert.equal(run({ responseMs: 6001 }).errors, 1);
  assert.equal(run({ htmlBytes: 2097153 }).warnings, 1);
});

test('seo-basics checks indexing, canonical and language', () => {
  const result = run({ hasCanonical: false, hasLang: false, noindex: true });
  assert.equal(result.warnings, 3);
  assert.ok(result.findings.every((f) => f.check === 'seo-basics'));
  assert.equal(run({ noindex: true, status: 404 }).warnings, 0);
});

test('surface shared broken destinations first without dropping page-level evidence', () => {
  const common = page.url + 'pricing';
  const pair = page.url + 'docs';
  const single = page.url + 'archive';
  const pages = [[pair, single, common], [common, pair], [common]].map((links, i) => ({
    ...page,
    links,
    title: `Guide ${i}`,
    url: `${page.url}${i}`,
  }));
  const statuses = new Map([
    [pair, 500],
    [single, 404],
    [common, 404],
  ]);
  const result = audit(pages, { statuses, budgetMs: 1000, checkExternal: false }, 0);
  assert.equal(result.errors, 6);
  assert.deepEqual(JSON.parse(json(result)).sharedBrokenLinks, [
    { target: common, affectedPages: 3 },
    { target: pair, affectedPages: 2 },
  ]);
  const [top, details] = markdown(result).split('## Failing pages');
  assert.match(top, /pricing` \| 3 \|[\s\S]+docs` \| 2 \|/);
  assert.doesNotMatch(top, /archive/);
  assert.match(details, /archive: HTTP 404/);
});

test('thresholds and markdown snapshot agree with JSON', () => {
  const warning = run({ hasLang: false });
  assert.equal(exitCode(warning, 'warn'), 1);
  assert.equal(exitCode(warning, 'error'), 0);
  const result = run({ hasLang: false, markdownLength: 12 });
  assert.equal(exitCode(result, 'error'), 1);
  assert.equal(exitCode(result, 'warn'), 1);
  assert.equal(exitCode(result, 'never'), 0);
  assert.deepEqual(JSON.parse(json(result)), result);
  assert.equal(markdown(result), readFileSync(join(__dirname, 'fixtures/report.md'), 'utf8'));
});
