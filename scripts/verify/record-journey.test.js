const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { runCli, TARGET_SHA } = require('./test-helpers');

function project(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'qai-static-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, 'site');
  fs.mkdirSync(site);
  fs.writeFileSync(join(site, 'guide.html'), '<a href="/plans.html">Plans</a>');
  fs.writeFileSync(join(site, 'plans.html'), `<style>@media(max-width:500px){p{opacity:0}}</style>
    <p>Team <b>$29</b>/month</p>`);
  fs.writeFileSync(join(dir, 'claim.txt'), 'Fixed on all screens.');
  const checks = [1280, 390].map((width) => ({
    type: 'browser.journey', link: 'Plans', viewport: { width, height: 800 },
    sources: ['https://range.example/guide.html'], destination: 'https://range.example/plans.html',
    requiredLines: ['Team $29/month'], evidence: `${width}.json`, maxAge: '1h',
  }));
  const run = (...args) => {
    fs.writeFileSync(join(dir, 'input.json'), JSON.stringify({
      schemaVersion: '1', revision: TARGET_SHA, task: 'Restore plans',
      criteria: [{ id: 'plans', text: 'Team price visible', required: true, checks }],
    }));
    return runCli(['journey', 'input.json', '--site', 'site', '--claim', 'claim.txt',
      '--out', 'proof', '--json', ...args], { cwd: dir });
  };
  return { dir, checks, run };
}

test('journey catches a transparent mobile price and replays the evidence offline', (t) => {
  const { dir, run } = project(t);
  const result = run();
  assert.ok(result.stdout, result.stderr);
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  const [desktop, phone] = report.criteria[0].evidence;
  assert.equal(desktop.status, 'pass');
  assert.equal(phone.status, 'fail');
  assert.match(phone.reason, /Missing visible text: Team \$29/);
  assert.equal(phone.subject.viewport.width, 390);
  const replay = runCli(['verify', 'proof/task.json', '--claim', 'proof/claim.txt', '--json'],
    { cwd: dir, env: { QAI_VERIFY_NOW: report.completedAt } });
  assert.equal(replay.status, 1);
  assert.deepEqual(JSON.parse(replay.stdout).criteria, report.criteria);
  assert.equal(run().status, 3, 'a new attempt must not overwrite an existing run');
});

test('journey refuses reused evidence names, outside paths and linked site inputs', (t) => {
  const { checks, run, dir } = project(t);
  for (const jobs of ['0', '9', '1.5']) {
    const result = run('--jobs', jobs);
    assert.equal(result.status, 3);
    assert.match(result.stderr, /--jobs/);
  }
  for (const name of ['../outside.json', '1280.json', 'task.json']) {
    checks[1].evidence = name;
    assert.equal(run().status, 3);
  }
  checks[1].evidence = '390.json';
  fs.symlinkSync(join(dir, 'claim.txt'), join(dir, 'site', 'alias.html'));
  checks[1].sources = ['https://range.example/alias.html'];
  assert.equal(run().status, 3);
  assert.equal(fs.existsSync(join(dir, 'proof')), false);
});

test('the worker limit spans checks and preserves source order and screenshot ownership', (t) => {
  const { checks, run, dir } = project(t);
  fs.writeFileSync(join(dir, 'site', 'second.html'), '<a href="/plans.html">Plans</a>');
  checks[0].sources.push('https://range.example/second.html');
  const result = run('--jobs', '2');
  assert.equal(result.status, 1, result.stderr);
  const events = [];
  for (const check of checks) {
    const file = join(dir, 'proof', check.evidence);
    const { journeys } = JSON.parse(fs.readFileSync(file));
    assert.deepEqual(journeys.map((j) => j.source), check.sources);
    for (const [i, row] of journeys.entries()) {
      assert.equal(row.image, `${check.viewport.width}-${i + 1}.png`);
      assert.ok(fs.existsSync(join(dir, 'proof', row.image)));
      events.push([row.startMs, 1], [row.endMs, -1]);
    }
  }
  let peak = 0;
  let active = 0;
  for (const [, change] of events.sort(([a], [b]) => a - b)) {
    active += change;
    peak = Math.max(active, peak);
  }
  assert.equal(peak, 2);
});
