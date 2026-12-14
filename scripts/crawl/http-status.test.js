const assert = require('node:assert/strict');
const test = require('node:test');
const httpStatus = require('../../src/crawl/checks/http-status');

test('passes a 2xx page with at most two redirects', () => {
  assert.deepEqual(
    httpStatus([
      { url: 'https://example.com/', status: 200, redirectCount: 0 },
      { url: 'https://example.com/moved', status: 200, redirectCount: 2 },
    ]),
    [],
  );
});

test('flags a non-2xx page and a redirect chain longer than two', () => {
  const findings = httpStatus([
    { url: 'https://example.com/missing', status: 404, redirectCount: 0 },
    { url: 'https://example.com/hop', status: 200, redirectCount: 3 },
  ]);
  assert.equal(findings[0].check, 'http-status');
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].message, /HTTP 404/);
  assert.equal(findings[1].severity, 'warn');
  assert.match(findings[1].message, /longer than 2/);
});
