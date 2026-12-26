const test = require('node:test');
const assert = require('node:assert/strict');
const { runSuite } = require('../../src/guard/runner');
const { compare } = require('../../src/guard');

// Real Node processes: regress the guard itself, including misleading exits.
const suite = 'checkout.test.js';
const target = 'links.js';
const moduleText = (body) => Buffer.from(`module.exports = () => { ${body} };`);
const setup = `const { test } = require('node:test');
  const assert = require('node:assert/strict');
  const get = require('./links');`;
const strong = `${setup}
  test('plans', () => assert.deepEqual(get(), ['starter','team']));`;
const weak = `${setup}
  test('plans', () => assert.equal(get().length, 2));`;

function check(source, cases) {
  return runSuite({ suite, target, testBytes: Buffer.from(source),
    equivalent: moduleText("return Array.of('starter','team')"),
    files: new Map([[target, moduleText("return ['starter','team']")]]), cases });
}

test('a source fingerprint masquerading as a behavioral assertion cannot pass', async () => {
  const source = `${setup}
    test('plans', () => assert.ok(require('node:fs').readFileSync('links.js', 'utf8')
      .includes("['starter','team']")));`;
  const result = await check(source, [{ id: 'wrong', bytes: moduleText('return []') }]);
  assert.match(result.error, /behavior-preserving/);
  assert.deepEqual(result.results, []);
});

test('equally green suites can lose protection without losing a test', async () => {
  const cases = [{ id: 'wrong-plan', bytes: moduleText("return ['starter','starter']") }];
  const [previous, current] = await Promise.all([check(strong, cases), check(weak, cases)]);
  assert.equal(previous.tests.length, 1);
  assert.equal(current.tests.length, 1);
  assert.equal(previous.results[0].assertions[0].name, 'plans');
  assert.deepEqual(compare(previous, current).lost, ['wrong-plan']);
  assert.deepEqual(compare(current, previous).gained, ['wrong-plan']);
});

test('a crash, a missing witness or an early exit cannot establish a detection', async () => {
  const result = await check(strong, [
    { id: 'crash', bytes: moduleText("throw new Error('broken')") },
    { id: 'wrong-witness', witness: 'different', bytes: moduleText('return []') },
    { id: 'early', bytes: moduleText('process.exit(0)') },
  ]);
  assert.deepEqual(result.results.map((r) => r.status), ['review', 'review', 'review']);
});

test('broken, skipped and empty controls cannot certify a test', async () => {
  const cases = [{ id: 'missing', bytes: moduleText('return []') }];
  for (const source of [strong.replace('starter', 'wrong'), strong.replace('test(', 'test.skip('),
    setup]) {
    const result = await check(source, cases);
    assert.ok(result.error, JSON.stringify(result));
    assert.deepEqual(result.results, []);
  }
});
