const test = require('node:test');
const assert = require('node:assert/strict');
const { compareBaseline, parseBaseline } = require('../../dist/crawl/baseline');
const { CrawlError } = require('../../dist/crawl/options');
const { reportRedactor } = require('../../dist/crawl/redact');
const { audit, json } = require('../../dist/crawl/report');

function page(input, overrides) {
  const url = new URL(input).href;
  return {
    url, finalUrl: url, status: 200, title: url, description: 'Guide', h1Count: 1,
    markdownLength: 200, hasLang: true, hasCanonical: true, noindex: false, links: [],
    ...overrides,
  };
}

function report(pages, checkExternal = true) {
  const statuses = new Map(pages.flatMap((p) => p.links.map((link) => [link, 404])));
  const result = audit(pages, { statuses, checkExternal, budgetMs: 100 }, 20);
  return JSON.parse(json(result, reportRedactor('fixture-key')));
}

function compare(before, after) {
  const { coverage, ...findings } = compareBaseline(after, parseBaseline(json(before)));
  assert.equal(coverage.total, before.pages.length);
  const missing = coverage.gaps.reduce((n, gap) => n + gap.count, 0);
  assert.equal(coverage.checked + missing, coverage.total);
  return findings;
}

const old = 'https://release.test';
const next = 'http://preview.test:8080';

test('coverage separates observed HTTP errors from missing, failed and ambiguous evidence', () => {
  const routes = ['/a', '/b', '/c', '/d?token=x', '/d?token=y'];
  const baseline = parseBaseline(json(report(routes.map((path) => page(old + path)))));
  const current = report([page(next + '/a', {status:404}), page(next + '/b', {status:null}),
    page(next + '/d?token=x'), page(next + '/d?token=y'), page(next + '/extra')]);
  assert.deepEqual(compareBaseline(current, baseline).coverage, {
    checked: 1, total: 5, required: false,
    gaps: [
      { path: '/b', reason: 'fetch failed', count: 1 },
      { path: '/c', reason: 'not crawled', count: 1 },
      { path: '/d?token=[REDACTED]', reason: 'ambiguous', count: 2 },
    ],
  });
});

test('match deployment paths and queries, keeping external hosts and destination queries', () => {
  function run(origin, host, query) {
    return report([
      page(origin + '/guide?lang=en', {
        links: [origin + '/go?id=1', origin + '/go?id=' + query, host + '/go?id=1'],
      }),
      page(origin + '/guide?lang=' + query, { hasLang: false }),
    ]);
  }
  const before = run(old, 'https://a.test', 'fr');
  const after = run(next, 'https://b.test', 'de');
  assert.deepEqual(compare(before, after), {
    added: after.findings.slice(1), unchanged: 1,
    resolved: before.findings.slice(1, 3), unverified: 1,
  });
});

test('separate reasons within a check, ignore measurement noise and count escalations once', () => {
  const before = report([page(old, { h1Count: 0, markdownLength: 50, responseMs: 120 })]);
  const after = report([page(next, { h1Count: 3, markdownLength: 71, responseMs: 240 })]);
  assert.deepEqual(compare(before, after), {
    added: after.findings.slice(1), unchanged: 1, resolved: [before.findings[1]], unverified: 0,
  });
  assert.deepEqual(compare(after, before), {
    added: [before.findings[1]], unchanged: 2, resolved: [after.findings[1]], unverified: 0,
  });
});

test('a failed, missing or non-2xx page cannot prove a fix or suppress new failures', () => {
  const before = report(['/ok', '/absent', '/failed', '/error'].map((path) =>
    page(old + path, { hasCanonical: false })));
  const after = report([
    page(next + '/ok'), page(next + '/failed', { status: null }),
    page(next + '/error', { status: 500 }), page(next + '/new', { hasCanonical: false }),
  ]);
  assert.deepEqual(compare(before, after), {
    added: after.findings, unchanged: 0, resolved: [before.findings[0]], unverified: 3,
  });
});

test('a different HTTP failure is new, and a failed fetch cannot verify the old one', () => {
  const before = report([page(old, { status: 404 })]);
  for (const status of [503, null]) {
    const after = report([page(next, { status })]);
    assert.deepEqual(compare(before, after), {
      added: after.findings, unchanged: 0, resolved: [], unverified: 1,
    });
  }
});

test('missing measurements, skipped external links and fewer duplicate pages are unverified', () => {
  const links = ['https://external.test/path'];
  const before = report([
    page(old + '/1', { title: 'Same', redirects: 4, responseMs: 123.4, htmlBytes: 3000000, links }),
    page(old + '/2', { title: 'Same' }),
  ]);
  const after = report([page(next + '/1', { title: 'Same', links })], false);
  assert.deepEqual(compare(before, after), {
    added: [], unchanged: 0, resolved: [], unverified: 6,
  });
});

test('a 404 switching between two masked links on the same page is not proven existing', () => {
  function run(origin, dead) {
    const links = ['first', 'second'].map((key) => `${origin}/checkout?token=${key}`);
    const statuses = new Map(links.map((url, i) => [url, i === dead ? 404 : 200]));
    const result = audit([page(origin + '/bag', { links })], { statuses, budgetMs: 100 }, 20);
    return JSON.parse(json(result, reportRedactor('fixture-key')));
  }
  const before = run(old, 0);
  const after = run(next, 1);
  assert.deepEqual(compare(before, after), {
    added: after.findings, unchanged: 0, resolved: [], unverified: 1,
  });
  assert.doesNotMatch(json(after), /first|second/);
});

test('a single masked source cannot prove page coverage or a repair', () => {
  const before = report([page(old + '/?token=a', { title: '' })]);
  const after = report([page(next + '/?token=b')]);
  const delta = compareBaseline(after, parseBaseline(json(before)), true);
  assert.equal(delta.coverage.checked, 0);
  assert.equal(delta.coverage.gaps[0].reason, 'ambiguous');
  assert.equal(delta.unverified, 1);
  assert.deepEqual(delta.resolved, []);
});

test('relaxing the time budget does not prove that a slow response recovered', () => {
  const before = report([page(old, { responseMs: 240 })]);
  const slower = audit([page(next, { responseMs: 280 })], { budgetMs: 500 }, 10);
  assert.deepEqual(compare(before, slower), {
    added: [], unchanged: 0, resolved: [], unverified: 1,
  });
  const faster = audit([page(next, { responseMs: 100 })], { budgetMs: 500 }, 10);
  assert.deepEqual(compare(before, faster).resolved, before.findings);
});

test('redacted duplicates cannot cancel current failures or inject earlier comparisons', () => {
  const run = (origin, tokens) => report([page(origin + '/?key=fixture-key', {
    links: tokens.map((token) => origin + '/go?token=' + token),
  })]);
  const before = run(old, ['secret1']);
  before.comparison = { added: [{ message: 'injected' }] };
  const after = run(next, ['secret2', 'secret3']);
  const delta = compare(before, after);
  assert.deepEqual(delta, {
    added: after.findings, unchanged: 0, resolved: [], unverified: 1,
  });
  assert.doesNotMatch(json(delta), /secret|fixture-key|injected/);
  assert.deepEqual(compare(after, before), {
    added: before.findings, unchanged: 0, resolved: [], unverified: 2,
  });
});

test('a link that still points to production was not retested on the preview', () => {
  const links = [old + '/checkout/start'];
  const before = report([page(old, {links})]);
  const after = report([page(next, {links})], false);
  assert.deepEqual(compare(before, after), {added:[], unchanged:0, resolved:[], unverified:1});
});

test('one successful page cannot verify two sources with the same redacted URL', () => {
  const before = report(['first', 'second'].map((token) =>
    page(old + '/?token=' + token, { hasLang: false })));
  const after = report([page(next + '/?token=first')]);
  assert.deepEqual(compare(before, after), {
    added: [], unchanged: 0, resolved: [], unverified: 2,
  });
  const failed = report([page(next + '/?token=third', { hasLang: false })]);
  assert.deepEqual(compare(before, failed), {
    added: failed.findings, unchanged: 0, resolved: [], unverified: 2,
  });
});

test('redact untrusted baseline links before comparing, without claiming a repair', () => {
  const source = page(old + '/bag', { links: [old + '/go?sig=private'] });
  const before = audit([source], { statuses: new Map([[source.links[0], 404]]) }, 10);
  const baseline = parseBaseline(json(before));
  assert.doesNotMatch(json(baseline.findings), /private/);
  assert.match(baseline.findings[0].target, /\[REDACTED\]/);
  const delta = compareBaseline(report([page(next + '/bag')]), baseline);
  assert.deepEqual(delta.resolved, []);
  assert.equal(delta.unverified, 1);
  assert.doesNotMatch(json(delta), /private/);
});

test('accept earlier reports without optional metadata and discard untrusted fields', () => {
  const before = report([page(old + '/guide', { title: '' })]);
  const baseline = {
    pages: [{ url: old + '/guide' }],
    findings: [{ ...before.findings[0], extra: 'injected' }],
  };
  assert.deepEqual(compare(baseline, report([page(next + '/guide')])), {
    added: [], unchanged: 0, resolved: before.findings, unverified: 0,
  });
});

test('reject invalid or inconsistent reports with safe guidance', () => {
  const valid = report([page(old + '/', { links: [old + '/404'] })]);
  const altered = (overrides) => ({ ...valid, findings: [{ ...valid.findings[0], ...overrides }] });
  const invalid = [
    null, {}, { findings: [] }, { pages: [] }, { ...valid, findings: null },
    { ...valid, pages: [null] }, { ...valid, errors: 0 }, { ...valid, warnings: 2 },
    { ...valid, pages: [{ url: old, status: 'failed' }] },
    { ...valid, pages: [page(old), page(next)] },
    altered({ url: next }), altered({ severity: 'critical' }), altered({ check: '__proto__' }),
    altered({ target: undefined }), altered({ target: 'file:///private' }),
    altered({ target: 'https://user:secret@test/' }), altered({ message: 'private' }),
    altered({ check: 'seo-basics', message: 'Missing title.' }),
    altered({ message: valid.findings[0].message + '\nprivate' }),
  ];
  for (const raw of ['{private', ...invalid.map((value) => json(value))]) {
    assert.throws(() => parseBaseline(raw), (error) => {
      assert.ok(error instanceof CrawlError);
      assert.match(error.message, /baseline.*qai-crawl\.json/i);
      assert.doesNotMatch(error.message, /private|secret|test\//);
      return true;
    });
  }
});

test('accept nonstandard status codes that the crawler itself reports', () => {
  for (const status of [600, 999]) {
    const before = page(old + '/', { links: [old + '/gone'] });
    const statuses = new Map([[old + '/gone', status]]);
    const pages = [before, page(old + '/b', { status })];
    const result = audit(pages, { statuses, checkExternal: true, budgetMs: 100 }, 20);
    const { findings } = parseBaseline(json(result));
    assert.equal(findings.filter((f) => f.message.includes(`HTTP ${status}`)).length, 2);
  }
});
