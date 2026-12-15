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

test('the stopped demo keeps evidence and replay instructions without live links', async (t) => {
  const dir = await demo();
  t.after(() => rm(dir, { recursive: true, force: true }));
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
    assert.match(text(evidence), /npm run demo:crawl/);
    assert.match(text(section), /Copy evidence/);
  }
});
