const assert = require('node:assert/strict');
const test = require('node:test');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { verify } = require('../../src/verify');
const { VerificationInputError } = require('../../src/verify/errors');

const sources = ['https://site.test/a', 'https://site.test/b'];
const destination = 'https://site.test/plans';
const revision = 'a'.repeat(40);
const trip = (source) => ({
  source, sourceStatus: 200, linkCount: 1, finalUrl: destination, status: 200,
  visibleLines: ['Plans', 'Team $20', 'Basic $9'],
});

async function replay(t, journeys, evidence = {}, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'qai-journey-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const contractPath = join(dir, 'task.json');
  const claimPath = join(dir, 'claim.txt');
  const check = {
    type: 'browser.journey', evidence: 'browser.json', maxAge: '10m',
    sources, link: 'Plans', destination, requiredLines: ['Basic $9', 'Team $20'], ...overrides,
  };
  writeFileSync(claimPath, 'All fixed. Every customer can see both plans.');
  writeFileSync(contractPath, JSON.stringify({
    schemaVersion: '1', task: 'Restore access to plans', revision,
    criteria: [{ id: 'plans', text: 'Both plans are visible', required: true, checks: [check] }],
  }));
  writeFileSync(join(dir, 'browser.json'), JSON.stringify({
    revision, link: 'Plans', observedAt: '2026-01-01T12:00:00Z', journeys, ...evidence,
  }));
  return verify({ contractPath, claimPath, now: new Date('2026-01-01T12:01:00Z') });
}

test('a journey must succeed from every declared source, regardless of order', async (t) => {
  const { exitCode, report } = await replay(t, sources.map(trip).reverse());
  assert.equal(exitCode, 0);
  assert.equal(report.criteria[0].evidence[0].observed.passed, 2);
});

test('one false fix overrides a confident claim and even a missing observation', async (t) => {
  for (const change of [
    { linkCount: 0 }, { finalUrl: 'https://site.test/' }, { visibleLines: [] },
    { visibleLines: ['Basic $90', 'Team $20'] }, { status: 404 }, { sourceStatus: 404 },
  ]) {
    const { exitCode, report } = await replay(t, [{ ...trip(sources[1]), ...change }]);
    assert.equal(exitCode, 1);
    assert.match(report.summary, /site\.test\/b/);
  }
});

test('skipped, duplicate, malformed, ambiguous or unbound evidence cannot prove a repair',
  async (t) => {
    const [a, b] = sources.map(trip);
    for (const rows of [[], [a], [a, a], [a, b, b], [a, null], [a, trip('https://else.test/')],
      [a, { ...b, linkCount: 2 }], [a, { ...b, visibleLines: undefined }],
      [a, { ...b, accessible: false }], [a, { ...b, error: 'timed out' }],
      [a, { ...b, status: '200' }]]) {
      assert.equal((await replay(t, rows)).exitCode, 2);
    }
    for (const metadata of [{ revision: 'b'.repeat(40) }, { link: 'About' },
      { observedAt: '2020-01-01T00:00:00Z' }, { error: 'capture failed' }]) {
      assert.equal((await replay(t, [a, b], metadata)).exitCode, 2);
    }
  });

test('a journey contract cannot define an empty goal or double-count a page', async (t) => {
  for (const invalid of [{ type: ['browser.journey'] }, { sources: [] },
    { sources: [sources[0], sources[0]] },
    { destination: 'file:///tmp/test' }, { requiredLines: [] }, { requiredLines: [' '] }]) {
    await assert.rejects(replay(t, [], {}, invalid), VerificationInputError);
  }
});
