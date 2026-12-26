const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { runCli } = require('./test-helpers');
const { createGauntlet } = require('../../src/gauntlet/engine');
const { run, replay, shortlist } = createGauntlet();

test('sourcing overlaps; authorization waits for all specialists and includes freight', async () => {
  const waiting = [];
  const trace = [];
  const running = run({}, {
    agent: (task) => new Promise((resolve) => waiting.push(() => resolve(shortlist(task)))),
    onEvent: (event) => trace.push(event),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(waiting.length, 3);
  waiting[2]();
  waiting[0]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(trace.some((event) => event.type === 'order'), false);
  waiting[1]();
  const result = await running;
  assert.equal(result.verdict, 'pass');
  assert.equal(result.total, 4600);
  assert.equal(result.orders.length, 3);
  assert.equal(result.seats, 20);
  assert.deepEqual(await replay(result), result);
});

test('stock loss replaces both sides of a connector pair and reuses the inputs quote', async () => {
  const calls = [];
  const result = await run({ faults: ['stockout'] }, {
    agent: async (task) => { calls.push(task.role); return shortlist(task); },
  });
  assert.deepEqual(calls.sort(), ['computer', 'computer', 'display', 'input']);
  assert.equal(result.verdict, 'pass');
  assert.equal(result.total, 4960);
  assert.deepEqual(result.orders.map((order) => order.id), ['pc-dp', 'monitor-dp', 'usb']);
  assert.deepEqual(await replay(result), result);
});

test('a late shipment plus a stockout breaks the cap before any simulated order', async () => {
  const result = await run({ faults: ['stockout', 'delay'] });
  assert.equal(result.total, 5080);
  assert.equal(result.verdict, 'fail');
  assert.deepEqual(result.orders, []);
  assert.equal(result.seats, 0);
  assert.equal((await run({ budget: 5080, faults: ['stockout', 'delay'] })).verdict, 'pass');
});

test('a dropped response is reconciled, never ordered twice; no receipt stops the run', async () => {
  const fixed = await run({ faults: ['lost-ack'] });
  assert.equal(fixed.verdict, 'pass');
  const submissions = fixed.events.filter((e) => e.type === 'submit');
  assert.equal(submissions.length, 4);
  assert.equal(submissions[0].key, submissions[1].key);
  assert.equal(submissions[1].attempt, 2);
  assert.equal(fixed.events.find((e) => e.type === 'reconcile').reused, true);
  assert.equal(fixed.events.filter((e) => e.type === 'order').length, 3);
  assert.equal(fixed.events.filter((e) => e.type === 'reconcile').length, 1);
  const unknown = await run({ faults: ['unknown'] });
  assert.equal(unknown.verdict, 'needs_human_review');
  assert.equal(unknown.orders.length, 1);
  assert.equal(unknown.events.filter((e) => e.type === 'submit').length, 1);
  assert.equal(unknown.seats, 0);
});

test('untrusted proposals cannot invent inventory, escape the budget or run forever', async () => {
  for (const agent of [async () => ['fake'], () => new Promise(() => {}), () => { throw Error(); }]) {
    const result = await run({}, { agent, timeout: 35 });
    assert.equal(result.verdict, 'needs_human_review');
    assert.deepEqual(result.orders, []);
  }
  const bad = await run({ faults: ['stockout'] }, { agent: async ({ offers }) => [offers[0].id] });
  assert.notEqual(bad.verdict, 'pass');
  assert.equal(bad.orders.length, 0);
});

test('replay detects a changed order, changed verdict or truncated event history', async () => {
  const actual = await run({ faults: ['lost-ack', 'timeout'] });
  assert.equal(actual.verdict, 'pass');
  assert.equal(actual.events.filter((e) => e.type === 'retry').length, 1);
  for (const change of [
    (r) => { r.events.find((e) => e.type === 'order').amount = 1; },
    (r) => { r.verdict = 'fail'; },
    (r) => r.events.pop(),
  ]) {
    const copy = structuredClone(actual);
    change(copy);
    await assert.rejects(replay(copy), /diverg|incomplete/i);
  }
});

test('all 48 disruptions replay with bounded spending and no duplicate effects', async () => {
  const traces = await createGauntlet().sweep({});
  assert.equal(new Set(traces.map((r) => r.mission.faults.join())).size, 48);
  for (const trace of traces) {
    const { faults } = trace.mission;
    const over = faults.includes('delay') && (faults.includes('stockout') ||
      faults.includes('price'));
    const unclear = !over && faults.includes('unknown');
    assert.equal(trace.verdict, over ? 'fail' : unclear ? 'needs_human_review' : 'pass');
    assert.equal(trace.orders.length, over ? 0 : unclear ? 1 : 3);
    assert.equal(new Set(trace.orders.map((o) => o.key)).size, trace.orders.length);
    assert.ok(trace.orders.reduce((sum, o) => sum + o.amount, 0) <= 5000);
    assert.deepEqual(await replay(trace), trace);
  }
});

test('CLI resumes at a lost acknowledgment without repeating the agents or simulated order', (t) => {
  const cwd = fs.mkdtempSync(join(tmpdir(), 'qai-checkpoint-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const invoke = (...args) => runCli(['gauntlet', ...args], { cwd });
  const file = (name) => fs.readFileSync(join(cwd, name), 'utf8');
  const agent = `const fs = require('node:fs');
    const task = JSON.parse(fs.readFileSync(0, 'utf8'));
    fs.appendFileSync('calls', task.role + '\\n');
    console.log(JSON.stringify(task.offers.map((o) => o.id)));`;
  fs.writeFileSync(join(cwd, 'agent.js'), agent);
  const first = invoke('--agent', 'agent.js', '--fault', 'stockout,lost-ack',
    '--out', 'paused', '--pause-after-loss');
  assert.equal(first.status, 2, first.stderr);
  const calls = file('calls');
  assert.deepEqual(calls.trim().split('\n').sort(), ['computer', 'computer', 'display', 'input']);
  const checkpoint = 'paused/checkpoint.json';
  assert.equal(JSON.parse(file(checkpoint)).events.at(-1).type, 'lost');
  assert.equal(invoke('--resume', checkpoint, '--out', 'no-agent').status, 3);
  const resumed = invoke('--agent', 'agent.js', '--resume', checkpoint, '--out', 'complete');
  assert.equal(resumed.status, 0, resumed.stderr);
  const trace = JSON.parse(file('complete/trace.json'));
  assert.equal(trace.orders.length, 3);
  assert.equal(trace.events.filter((e) => e.type === 'submit').length, 4);
  assert.equal(trace.events.filter((e) => e.type === 'reconcile').length, 1);
  const rerun = invoke('--replay', 'complete/trace.json', '--out', 'replayed', '--json');
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.deepEqual(JSON.parse(rerun.stdout), trace);
  assert.equal(file('calls'), calls);
  assert.equal(invoke('--out', 'complete').status, 3);
  assert.equal(invoke('--fault', 'unknown', '--out', 'review').status, 2);
  assert.equal(invoke('--seats', '31', '--out', 'fail').status, 1);
});
