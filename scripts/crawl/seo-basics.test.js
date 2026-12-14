const assert = require('node:assert/strict');
const test = require('node:test');
const seoBasics = require('../../src/crawl/checks/seo-basics');

test('passes a page with lang, canonical, and indexable robots', () => {
  assert.deepEqual(
    seoBasics([
      {
        url: 'https://example.com/',
        lang: 'en',
        canonical: 'https://example.com/',
        robots: 'index, follow',
      },
    ]),
    [],
  );
});

test('flags unexpected noindex, missing canonical, and missing lang', () => {
  const findings = seoBasics([
    { url: 'https://example.com/bare', robots: 'noindex, nofollow', canonical: '', lang: '' },
  ]);
  assert.equal(findings.length, 3);
  assert.ok(findings.every((finding) => finding.check === 'seo-basics' && finding.severity === 'warn'));
  assert.ok(findings.some((finding) => /Unexpected noindex/.test(finding.message)));
  assert.ok(findings.some((finding) => /Missing canonical/.test(finding.message)));
  assert.ok(findings.some((finding) => /Missing lang/.test(finding.message)));
});
