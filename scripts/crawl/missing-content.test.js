const assert = require('node:assert/strict');
const test = require('node:test');
const missingContent = require('../../src/crawl/checks/missing-content');

function goodPage(overrides = {}) {
  return {
    url: 'https://example.com/',
    title: 'Home',
    description: 'A description of the home page that is present.',
    h1s: ['Home'],
    text: 'This body has more than forty characters of real content.',
    ...overrides,
  };
}

test('passes a page with title, description, one h1, and body text', () => {
  assert.deepEqual(missingContent([goodPage()]), []);
});

test('flags empty content and duplicate titles', () => {
  const findings = missingContent([
    goodPage({
      url: 'https://example.com/empty',
      title: '',
      description: '',
      h1s: [],
      text: 'Hi',
    }),
    goodPage({
      url: 'https://example.com/two',
      title: 'Shared',
      h1s: ['One', 'Two'],
    }),
    goodPage({
      url: 'https://example.com/also',
      title: 'Shared',
    }),
  ]);
  const empty = findings.filter((finding) => finding.url.endsWith('/empty'));
  assert.ok(empty.some((finding) => finding.severity === 'error' && /Missing title/.test(finding.message)));
  assert.ok(empty.some((finding) => /Missing meta description/.test(finding.message)));
  assert.ok(empty.some((finding) => finding.severity === 'error' && /Missing h1/.test(finding.message)));
  assert.ok(empty.some((finding) => /Near-empty body/.test(finding.message)));
  assert.ok(findings.some((finding) => /Duplicate h1/.test(finding.message) && finding.severity === 'warn'));
  const duplicates = findings.filter((finding) => /Duplicate title/.test(finding.message));
  assert.equal(duplicates.length, 2);
  assert.ok(duplicates.every((finding) => finding.severity === 'warn'));
});
