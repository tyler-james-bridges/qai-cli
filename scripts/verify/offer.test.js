const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { runCli, TARGET_SHA } = require('./test-helpers');
const { sha256 } = require('../../src/verify/utils');
const { replayMatrix } = require('./shopping');
const { bindOffer } = require('../../src/verify/collectors/offer');
const { offers } = require('./fixtures/sony-offers.json');
const picks = require('./fixtures/agent-picks.json');

test('the same dollar amount from the pink variant cannot prove the black offer', () => {
  const twin = bindOffer(offers, picks.twin);
  assert.equal(twin.status, 'fail');
  assert.deepEqual(twin.mismatches, ['price']);
  assert.equal(twin.owners.price, 'WH1000XM6/P');
  assert.deepEqual(bindOffer(offers, picks.splice).mismatches, ['price', 'delivery']);
  assert.equal(bindOffer(offers, picks.repair).status, 'pass');
});

test('missing, wrong-kind, ambiguous or extra citations never establish an offer', () => {
  for (const pick of [null, {}, { ...picks.repair, price: 778 }, { ...picks.repair, price: 1 },
    { ...picks.repair, extra: 'free shipping' }, { ...picks.repair, price: '780' }]) {
    assert.equal(bindOffer(offers, pick).status, 'needs_human_review');
  }
  assert.equal(bindOffer([...offers, offers[0]], picks.repair).status, 'needs_human_review');
});

test('all 729 representative combinations include 28 value matches with bad citations', () => {
  const matrix = replayMatrix(offers);
  assert.equal(new Set(matrix.map((item) => JSON.stringify(item.pick))).size, 729);
  assert.equal(matrix.filter((item) => item.amountsMatch && item.status === 'fail').length, 28);
  assert.equal(matrix.filter((item) => item.status === 'pass').length, 9);
});

test('the CLI rejects a coherent offer for another product and refuses stale or changed proof',
  (t) => {
    const cwd = fs.mkdtempSync(join(tmpdir(), 'qai-offer-'));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const observedAt = '2026-12-16T18:44:56.062Z';
    const raw = JSON.stringify({ observedAt, offers });
    const check = { type: 'offer.binding', evidence: 'offers.json', product: 'WH-1000XM6/B',
      catalogSHA256: sha256(raw), maxAge: '1h' };
    fs.writeFileSync(join(cwd, 'task.json'), JSON.stringify({
      schemaVersion: '1', revision: TARGET_SHA, task: 'Check the black model',
      criteria: [{ id: 'offer', required: true, text: 'One listing', checks: [check] }],
    }));
    const run = (pick, now = observedAt) => runCli(['verify', 'task.json', '--claim', '-', '--json'],
      { cwd, input: JSON.stringify(pick), env: { QAI_VERIFY_NOW: now } });
    fs.writeFileSync(join(cwd, 'offers.json'), raw);
    assert.equal(run(picks.repair).status, 0);
    assert.equal(run(offers[3].lines).status, 1);
    assert.equal(run(picks.repair, '2026-12-16T19:45:00Z').status, 2);
    fs.appendFileSync(join(cwd, 'offers.json'), '\n');
    assert.equal(run(picks.repair).status, 2);
  });
