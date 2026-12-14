const assert = require('node:assert/strict');
const test = require('node:test');
const brokenLinks = require('../../src/crawl/checks/broken-links');

function page(links) {
  return { url: 'https://example.com/', links };
}

test('passes healthy internal links and skips external links by default', () => {
  const findings = brokenLinks([
    page([
      { url: 'https://example.com/ok', internal: true, status: 200 },
      { url: 'https://other.example/missing', internal: false, status: 404 },
    ]),
  ]);
  assert.deepEqual(findings, []);
});

test('flags broken internal links and optional external links', () => {
  const findings = brokenLinks(
    [
      page([
        { url: 'https://example.com/missing', internal: true, status: 404 },
        { url: 'https://example.com/down', internal: true, status: null, error: 'timed out' },
        { url: 'https://other.example/missing', internal: false, status: 503 },
      ]),
    ],
    { checkExternal: true },
  );
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].message, /HTTP 404/);
  assert.match(findings[1].message, /timed out/);
  assert.equal(findings[2].severity, 'warn');
  assert.match(findings[2].message, /External link/);
});
