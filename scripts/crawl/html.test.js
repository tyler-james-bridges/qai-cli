const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { demo } = require('./demo');
const { createHash } = require('node:crypto');
const { parseDocument, DomUtils } = require('htmlparser2');
const { html } = require('../../dist/crawl/html');

const { getElementsByTagName: tags, getElementById: byId, textContent: text } = DomUtils;
const target = 'https://shop.test/checkout/start';
const broken = ['/', '/basket', '/product/1'].map((path) => ({
  check: 'broken-links',
  url: 'https://shop.test' + path,
  target,
  severity: 'error',
  message: `Internal link ${target}: HTTP 404.`,
}));
const warning = {
  check: 'seo-basics',
  url: broken[0].url,
  severity: 'warn',
  message: 'Missing canonical link.',
};

function render(findings, comparison, failOn = 'error') {
  const errors = findings.filter((f) => f.severity === 'error').length;
  const result = {
    pages: broken.map(({ url }) => ({ url, status: 200, title: 'Shop' })),
    errors,
    warnings: findings.length - errors,
    durationMs: 43,
    findings,
    comparison,
  };
  return parseDocument(html(result, failOn));
}

test('one broken destination retains all source links and separates existing evidence', () => {
  const doc = render([...broken, warning], {
    added: structuredClone(broken),
    unchanged: 1,
    resolved: [],
    unverified: 0,
  });
  assert.equal(text(tags('h1', doc)[0]), '1 broken link across 3 pages');
  assert.match(text(doc), /Blocked/);
  const added = byId('new', doc);
  assert.equal(tags('details', added).length, 1);
  assert.deepEqual(
    tags('a', added).map((a) => a.attribs.href),
    [...broken.map((f) => f.url), target],
  );
  assert.match(text(added), /HTTP 404/);
  assert.doesNotMatch(text(added), /canonical/);
  assert.match(text(byId('existing', doc)), /Missing canonical link/);
  assert.doesNotMatch(text(byId('existing', doc)), /checkout/);
});

test('fixed findings show prior evidence and never block on an existing warning', () => {
  const doc = render(
    [warning],
    {
      added: [],
      unchanged: 1,
      resolved: broken,
      unverified: 2,
    },
    'warn',
  );
  assert.match(text(doc), /Passed/);
  assert.match(text(doc), /2 unverified baseline findings/);
  assert.match(text(byId('new', doc)), /No new findings/);
  assert.match(text(byId('fixed', doc)), /Previously observed.*HTTP 404/);
  assert.doesNotMatch(text(byId('fixed', doc)), /HTTP 200/);
});

test('the first crawl has no invented baseline or gate failure', () => {
  const doc = render([]);
  assert.match(text(doc), /No findings in this crawl/);
  assert.equal(tags('section', doc).length, 1);
  assert.deepEqual(
    tags('a', doc).map((a) => a.attribs.href),
    broken.map((f) => f.url),
  );
  assert.match(text(doc), /HTTP 200/);
  assert.match(text(render(broken, undefined, 'never')), /Report only/);
  assert.match(text(render([warning], undefined, 'warn')), /Blocked/);
});

test('identical redacted sources keep their multiplicity without clickable placeholders', () => {
  const issue = { ...warning, url: 'https://shop.test/?key=[REDACTED]' };
  const doc = render([issue, issue], {
    added: [issue],
    unchanged: 1,
    resolved: [],
    unverified: 0,
  });
  for (const id of ['new', 'existing']) {
    assert.equal(tags('details', byId(id, doc)).length, 1);
    assert.match(text(byId(id, doc)), /REDACTED/);
  }
  assert.equal(tags('a', doc).length, 0);
});

test('hostile fields stay inert and only the built-in script and style can run', () => {
  const payload = '"></script><script>alert(1)</script><img src=x onerror=alert(2)>';
  const doc = render([
    { ...broken[0], target: 'javascript:alert(1)', url: 'data:text/html,' + payload },
    { ...warning, url: 'https://shop.test/?a=1&b=' + payload, message: payload },
  ]);
  const policy = tags('meta', doc).find(
    (m) => m.attribs['http-equiv'] === 'Content-Security-Policy',
  );
  assert.match(policy.attribs.content, /default-src 'none'/);
  for (const name of ['script', 'style']) {
    const elements = tags(name, doc);
    assert.equal(elements.length, 1);
    const hash = createHash('sha256').update(text(elements[0])).digest('base64');
    assert.ok(policy.attribs.content.includes(`${name}-src 'sha256-${hash}'`));
  }
  assert.equal(tags('img', doc).length, 0);
  assert.ok(text(byId('current', doc)).includes(payload));
  const anchors = tags('a', doc);
  assert.equal(anchors.length, 1);
  assert.equal(new URL(anchors[0].attribs.href).origin, 'https://shop.test');
  assert.match(anchors[0].attribs.rel, /noreferrer/);
});

test('the demo shows the same guide on two deployments and the measured pricing failure', async (t) => {
  const dir = await demo();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const overview = parseDocument(await readFile(join(dir, 'index.html'), 'utf8'));
  const reports = tags('a', tags('table', overview)[0]).map((a) => a.attribs.href);
  assert.deepEqual(reports, ['main.html', 'before.html', 'removed.html', 'after.html']);
  const rows = tags('tr', tags('tbody', overview)[0]);
  assert.equal(rows.length, 4);
  const [digest] = text(tags('details', overview)[0]).match(/[a-f0-9]{64}/g) || [];
  assert.ok(digest, 'the full guide digest is available for inspection');
  const origins = [];
  for (const [i, row] of rows.entries()) {
    const report = JSON.parse(
      await readFile(join(dir, reports[i].replace('.html', '.json')), 'utf8'),
    );
    const guide = report.pages.find((p) => new URL(p.url).pathname === '/guide/1');
    origins.push(new URL(guide.url).origin);
    assert.equal(guide.status, 200);
    assert.deepEqual(guide.links, i === 2 ? [] : [origins[i] + '/pricing']);
    const [page, destination, verdict] = tags('td', row).map(text);
    if (i === 2) {
      assert.ok(page.includes('HTTP 200') && !page.includes(digest.slice(0, 10)));
      assert.match(destination, /Not requested/);
      assert.match(verdict, /Exit 1/);
      assert.equal(report.errors, 0);
      assert.equal(report.comparison.requiredLink.missing.length, 100);
      assert.equal(report.comparison.resolved.length, 0);
      continue;
    }
    assert.ok(page.includes('HTTP 200') && page.includes(digest.slice(0, 10)));
    assert.ok(destination.includes(i === 1 ? 'HTTP 404' : 'HTTP 200'));
    assert.ok(verdict.includes(i === 1 ? 'Exit 1' : 'Exit 0'));
    if (i === 1) {
      assert.ok(
        report.comparison.added.some((f) => f.url === guide.url && f.target === guide.links[0]),
      );
    }
    if (i === 3) {
      assert.ok(
        report.comparison.resolved.some((f) => f.url === guide.url && f.target === guide.links[0]),
      );
    }
  }
  assert.notEqual(origins[0], origins[1]);
  assert.equal(origins[1], origins[2]);
  assert.equal(origins[1], origins[3]);
  assert.match(text(overview), /Preview and Fix B match/i);
  assert.doesNotMatch(text(overview), /127\.0\.0\.1/);
  const paired = tags('a', overview).find((a) => a.attribs.href === 'review.html');
  assert.ok(paired, 'the comparison is reachable from the overview');
  const review = parseDocument(await readFile(join(dir, paired.attribs.href), 'utf8'));
  for (const [i, status] of [404, null, 200].entries()) {
    const run = byId(`run-${i}`, review);
    const route = DomUtils.findOne((el) => el.attribs.class === 'route', run.children);
    assert.equal(text(route), status ? `/guide/1 → /pricing HTTP ${status}` : '/guide/1 ↛ /pricing Missing');
    assert.doesNotMatch(text(run), /HTTP (undefined|null)/);
    assert.equal(tags('button', run).filter((b) => b.attribs['data-source']).length, 100);
    assert.match(text(run), /100 of 100 pages checked/);
  }
  assert.ok(text(tags('dl', review)[0]).includes(digest));

  for (const name of ['main', 'before', 'after']) {
    const doc = parseDocument(await readFile(join(dir, name + '.html'), 'utf8'));
    const body = text(tags('main', doc)[0]);
    assert.equal(tags('a', doc).length, 0, name);
    assert.match(body, /demo snapshot/i);
    assert.match(body, /server has stopped/);
    assert.match(body, /npm run demo:crawl/);
    assert.doesNotMatch(body, /Open |Follow the link|Reproduce|Copy steps/);
    if (name === 'main') {
      assert.equal(tags('li', doc).length, 100);
      assert.match(body, /\/guide\/100/);
      continue;
    }
    const section = byId(name === 'before' ? 'new' : 'fixed', doc);
    const evidence = DomUtils.findOne((el) => el.attribs.class === 'steps', section.children);
    assert.match(text(evidence), /\/guide\/1\b/);
    assert.match(text(evidence), /\/pricing/);
    assert.match(text(evidence), /HTTP 404/);
    assert.doesNotMatch(text(evidence), /127\.0\.0\.1/);
    assert.match(text(section), /Copy evidence/);
  }
});
