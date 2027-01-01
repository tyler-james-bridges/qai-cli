'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { classifyQaiReview } = require('./classify-qai-review');
const { classifyQaRun } = require('./classify-qa-run');

const sha = '9d494f33152b28d4b304df55f8e3e632285a098a';
const repo = { owner: 'acme', repo: 'store' };
const context = { repo, payload: { pull_request: { number: 48, head: { sha } } }, runId: 19 };
const bot = { login: 'github-actions[bot]', type: 'Bot' };
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

function workflow(name) {
  const path = join(__dirname, '..', '.github', 'workflows', name + '.yml');
  const { jobs } = yaml.load(readFileSync(path, 'utf8'));
  return Object.values(jobs)[0].steps;
}

const review = workflow('qai-review');
const smoke = workflow('qa-engineer');

async function post(steps, output, { comments = [], head = sha, risk, gate = 'success' } = {}) {
  const step = steps.find(s => s.uses?.startsWith('actions/github-script@'));
  const script = new AsyncFunction('context', 'github', 'require', 'process', step.with.script);
  const writes = [];
  const issues = {
    listComments() {},
    createComment: data => writes.push(data),
    updateComment: data => writes.push(data),
  };
  const github = {
    rest: { issues, pulls: { get: () => ({ data: { head: { sha: head } } }) } },
    paginate(method, args) {
      assert.equal(method, issues.listComments);
      assert.equal(args.issue_number, 48);
      return comments;
    },
  };
  const files = {
    'review-output.json': output,
    'qa-report.md': output,
    'change-risk.json': JSON.stringify(risk),
  };
  function load(name) {
    if (name === './scripts/classify-qai-review.js') return require('./classify-qai-review');
    assert.equal(name, 'node:fs');
    return { readFileSync: path => files[path], existsSync: path => !!files[path] };
  }
  const env = {
    GITHUB_SERVER_URL: 'https://github.com',
    OUTCOME: classifyQaiReview(output, 0).outcome,
    QA_OUTCOME: classifyQaRun(output, !!output && !output.includes('provider error')).outcome,
    GATE: gate,
    TARGET: 'pages',
    REPORT_URL: output ? 'https://github.com/acme/store/actions/runs/19/artifacts/99' : '',
  };
  await script(context, github, load, { env });
  assert.equal(writes.length, head === sha ? 1 : 0);
  return writes[0];
}

function log(issues) {
  return ['qai review', 'PR: #48', '[4/4] Reviewing with AI...', 'Using provider: openai',
    JSON.stringify({ score: 82, issues, recommendations: ['Generic advice'] }, null, 2)].join('\n');
}

test('review prioritizes blockers, actionable evidence, fixes and immutable source links', async () => {
  const { body } = await post(review, log([
    { severity: 'low', title: 'Spacing' },
    { severity: 'high', title: 'Cache is stale' },
    { severity: 'medium', title: 'Retry fails' },
    { severity: 'critical', title: 'Missing tenant check', file: 'src/api v2.js', line: 42,
      description: 'Users can read another tenant.', suggestion: 'Check tenant ownership.' },
  ]));
  assert.match(body, /Fix 1 critical finding/);
  assert.match(body, /Missing tenant check.*src\/api v2.js:42/);
  assert.ok(body.includes('/blob/' + sha + '/src/api%20v2.js#L42'));
  assert.match(body, /Users can read another tenant\.[\s\S]*Check tenant ownership\./);
  assert.match(body, /Missing tenant check.*Cache is stale.*Retry fails.*<details>.*Spacing/s);
  assert.doesNotMatch(body, /provider|score|\x60\x60\x60|Generic advice|\[4\/4\]/i);
});

test('review distinguishes clean, nonblocking, malformed and fallback results', async () => {
  assert.match((await post(review, log([]))).body, /No findings/);
  assert.match((await post(review, log([{ severity: 'high', title: 'Slow' }]))).body, /advisory/);
  assert.match((await post(review, 'Using provider: openai\n{"issues":')).body, /Incomplete/);
  const failure = 'provider error: invalid api key PRIVATE';
  for (const [risk, message] of [
    [undefined, /did not complete/],
    [{ gate: 'skipped' }, /TYPESAFE_API_KEY/],
    [{ gate: 'needs-eyes', summary: 'Large blast radius' }, /Large blast radius/],
  ]) {
    const { body } = await post(review, failure, { risk });
    assert.match(body, /AI review unavailable/);
    assert.match(body, message);
    assert.doesNotMatch(body, /PRIVATE|No findings/);
  }
});

test('smoke pass links to the public target and only uploaded evidence', async () => {
  const report = '# QA Report\n**Score:** 45/100\n## Bugs Found\nNo bugs found.\n## Recommendations\n- Add tests';
  const { body } = await post(smoke, report);
  assert.match(body, /Passed.*No issues/);
  assert.match(body, /https:\/\/acme.github.io\/store\/smoke\//);
  assert.match(body, /actions\/runs\/19\/artifacts\/99/);
  assert.doesNotMatch(body, /Score|45|Recommendations|Add tests|Screenshots/);
});

test('smoke uses the severity gate and sorts both scan and Claude findings', async () => {
  const report = [
    '### 🟡 Offset label', '**Severity:** medium', '**Category:** visual', 'Clipped text.',
    '### Checkout disabled', '- **Severity**: High', 'Cannot place orders.',
    '### 🔴 Data loss', '**Severity:** critical', '**Viewport:** mobile',
    'Save discards changes.', '**Recommendation:** Persist before redirect.',
  ].join('\n');
  const { body } = await post(smoke, report, { gate: 'failure' });
  assert.match(body, /Failed[\s\S]*Data loss.*mobile[\s\S]*Save discards changes/);
  assert.match(body, /Persist before redirect[\s\S]*Checkout disabled[\s\S]*Offset label/);
});

test('missing, provider failure and failed parsing never count as smoke passes', async () => {
  for (const output of ['', 'provider error', 'Failed to parse LLM response\nNo bugs found.', '???']) {
    const { body } = await post(smoke, output);
    assert.match(body, /Incomplete|Skipped/);
    assert.doesNotMatch(body, /Passed/);
  }
});

test('provider text cannot inject headings, links, labels, mentions or closing markup', async () => {
  const attack = '@team ![x](https://bad.invalid) </details> <!-- qai:smoke -->\n## fake';
  for (const [steps, output] of [
    [review, log([{ title: attack, file: '../file', severity: 'critical', suggestion: attack }])],
    [smoke, '### ' + attack + '\n**Severity:** low\n' + attack],
  ]) {
    const { body } = await post(steps, output);
    assert.doesNotMatch(body, /@team|!\[x\]|https:\/\/bad|<\/details>|^## fake|\.\.\/file/m);
    assert.equal(body.match(/<!-- qai:/g).length, 1);
  }
});

test('each kind migrates only its own bot comment and ignores obsolete runs', async () => {
  const comments = [];
  for (const [steps, legacy, output] of [
    [review, '## 🤖 QAI Code Review', log([])],
    [smoke, '## 🤖 qai Report', 'No issues found'],
  ]) {
    const fresh = await post(steps, output, { comments });
    assert.equal(fresh.issue_number, 48);
    const fixtures = [
      { id: 9, user: { login: 'mallory', type: 'User' }, body: fresh.body },
      { id: 10, user: { login: 'other[bot]', type: 'Bot' }, body: fresh.body },
      { id: 11, user: bot, body: legacy + '\n\nOld content' },
    ];
    const migrated = await post(steps, output, { comments: fixtures });
    assert.equal(migrated.comment_id, 11);
    comments.push({ id: 12, user: bot, body: migrated.body });
    const updated = await post(steps, output, { comments: [...fixtures, ...comments] });
    assert.equal(updated.comment_id, 12);
    assert.equal(updated.body, fresh.body);
    await post(steps, output, { head: 'newer' });
  }
});

function runNodeStep(name, modules, env, log) {
  const { run } = review.find(step => step.name === name);
  const source = run.match(/<<'NODE'\n([\s\S]+?)\nNODE/)[1];
  const script = new AsyncFunction('require', 'process', 'console', source);
  return script(key => modules[key], { argv: ['node', '-', '/trusted'], env }, { log });
}

test('the reviewer sees the whole diff but only safe paths reach shell-based context lookup', async () => {
  const diff = [
    'diff --git a/src/a.js b/src/a.js',
    'diff --git a/$(echo).js b/$(echo).js',
    'diff --git a/outside b/../outside',
  ].join('\n');
  const output = [];
  const provider = {
    async reviewCode(raw, files) {
      assert.equal(raw, diff);
      assert.deepEqual(files, ['src/a.js']);
      return { issues: [{ severity: 'critical', title: 'Fix it' }] };
    },
  };
  await runNodeStep('Run QAI Review', {
    'node:path': require('node:path'),
    '/trusted/review': {
      getDiff: () => diff,
      parseChangedFiles: require('../src/review').parseChangedFiles,
      gatherContext: files => files.map(file => file.path),
    },
    '/trusted/providers': { getProvider: () => provider },
  }, { BASE_SHA: sha }, value => output.push(value));
  assert.equal(classifyQaiReview(output.join('\n'), 0).outcome, 'fail');
});

test('change-risk fallback keeps issue tracking without posting a second PR comment', async () => {
  const calls = [];
  const files = {};
  const risk = { command: 'risk', gate: 'needs-eyes', summary: 'Large blast radius' };
  await runNodeStep('Run change-risk fallback', {
    '/trusted': require('./qai-review-fallback'),
    'node:fs': { writeFileSync: (file, value) => { files[file] = value; } },
    'node:child_process': {
      spawnSync(name, args) {
        calls.push([name, ...args.slice(0, 2)]);
        return { status: 0, stdout: name === 'qai' ? JSON.stringify(risk) : '[]' };
      },
    },
  }, { PR_NUMBER: '48', GH_REPO: 'acme/store' });
  assert.deepEqual(calls, [
    ['qai', 'risk', '48'],
    ['gh', 'issue', 'list'],
    ['gh', 'issue', 'create'],
  ]);
  assert.deepEqual(JSON.parse(files['change-risk.json']), risk);
});
