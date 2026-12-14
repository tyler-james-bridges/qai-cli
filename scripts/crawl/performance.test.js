const assert = require('node:assert/strict');
const test = require('node:test');
const performance = require('../../src/crawl/checks/performance');

test('passes a fast, light page inside the budget', () => {
  assert.deepEqual(
    performance([{ url: 'https://example.com/', responseTimeMs: 100, pageWeightBytes: 2000 }], {
      budgetMs: 3000,
    }),
    [],
  );
});

test('flags crawl-time budget overruns and heavy pages', () => {
  const findings = performance(
    [
      { url: 'https://example.com/slow', responseTimeMs: 4000, pageWeightBytes: 1500000 },
      { url: 'https://example.com/slower', responseTimeMs: 7000, pageWeightBytes: 2500000 },
    ],
    { budgetMs: 3000 },
  );
  const slow = findings.filter((finding) => finding.url.endsWith('/slow'));
  assert.ok(slow.some((finding) => finding.severity === 'warn' && /exceeds the 3000ms budget/.test(finding.message)));
  assert.ok(slow.some((finding) => /page weight/i.test(finding.message)));
  const slower = findings.filter((finding) => finding.url.endsWith('/slower'));
  assert.ok(slower.some((finding) => finding.severity === 'error' && /over 2x the 3000ms budget/.test(finding.message)));
  assert.ok(slower.some((finding) => finding.severity === 'error' && /page weight/i.test(finding.message)));
  assert.ok(findings.every((finding) => /not a Lighthouse score/.test(finding.message)));
});
