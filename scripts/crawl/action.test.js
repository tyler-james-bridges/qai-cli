'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');
const { renderComment } = require('../crawl-action.cjs');

const root = resolve(__dirname, '../..');
const { runs, inputs, outputs } = load(fs.readFileSync(join(root, 'action.yml'), 'utf8'));
const audit = runs.steps.find((step) => step.id === 'audit');
const comment = runs.steps.find((step) => step.uses?.startsWith('actions/github-script@'));
const marker = '<!-- qai-crawl-report -->';
const origin = 'https://preview.example';
const pages = Array.from({ length: 100 }, (_, i) => ({ url: `${origin}/guide/${i + 1}` }));
const broken = pages.map(({ url }) => ({
  url, severity: 'error', check: 'broken-links', target: origin + '/pricing',
  message: `Internal link ${origin}/pricing: HTTP 404.`,
}));
const warning = {
  url: pages[0].url, severity: 'warn', check: 'missing-content', message: 'Missing title.',
};
const clean = { pages, findings: [], errors: 0, warnings: 0 };
const failed = { pages, findings: broken, errors: 100, warnings: 0 };
const comparison = { added: [], unchanged: 0, resolved: [], unverified: 0 };

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'qai action ')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('one broken target shows one row, a repair and a bounded list of distinct sources', () => {
  const findings = [warning, ...broken, broken[0]];
  const body = renderComment({
    ...failed, findings, warnings: 1,
    comparison: { ...comparison, added: findings.slice(1), unchanged: 1 },
  }, { status: 1 });
  assert.ok(body.startsWith(marker + '\n'));
  assert.match(body, /Site check failed/);
  assert.match(body, /Preview `https:\/\/preview.example`/);
  assert.match(body, /101 new.*1 existing.*0 fixed/);
  assert.equal(body.match(/\/pricing/g).length, 1);
  assert.match(body, /HTTP 404.*100.*\/guide\/1`.*\/guide\/2`.*\/guide\/3`/);
  assert.match(body, /restore the route/);
  assert.doesNotMatch(body, /Missing title|\/guide\/4|score/i);
});

test('redacted URLs cannot prove a single affected page or a shared destination', () => {
  const masked = origin + '/guide?token=[REDACTED]';
  const target = origin + '/pricing?key=[REDACTED]';
  for (const findings of [
    broken.slice(0, 4).map((finding) => ({ ...finding, url: masked })),
    broken.slice(0, 4).map((finding) => ({
      ...finding, target, message: `Internal link ${target}: HTTP 404.`,
    })),
  ]) {
    const body = renderComment({
      ...failed, pages: findings.map(({ url }) => ({ url })), findings, errors: 4,
    }, { status: 1 });
    assert.match(body, /HTTP 404.*4 findings.*redacted/i);
    assert.doesNotMatch(body, /shared link|on the affected page or restore/);
  }
});

test('report scope follows the CLI comparison and status, including partial coverage', () => {
  const existing = renderComment({
    ...failed,
    pages: [{ ...pages[0], status: null }, ...pages.slice(1)],
    comparison: { ...comparison, unchanged: 100, resolved: [warning], unverified: 2 },
  }, { status: 0, failOn: 'warn' });
  assert.match(existing, /Site check passed/);
  assert.match(existing, /0 new.*100 existing.*1 fixed.*2 unverified/);
  assert.match(existing, /same page coverage/);
  assert.match(existing, /could not fetch 1 of 100 pages/);
  assert.doesNotMatch(existing, /HTTP 404|No findings/);
  const warned = { ...clean, findings: [warning], warnings: 1 };
  assert.match(renderComment(warned, { status: 1, failOn: 'warn' }), /Site check failed/);
  assert.match(renderComment(warned, { status: 0 }), /Site check passed/);
  const reportOnly = renderComment(failed, { status: 0, failOn: 'never' });
  assert.match(reportOnly, /Report only/);
  assert.match(reportOnly, /100 errors.*0 warnings.*No baseline/);
  assert.doesNotMatch(reportOnly, /new|fixed|failed|passed/);
  assert.match(renderComment(clean, { status: 0 }), /No findings.*qai-crawl.json/);
  assert.match(renderComment(null, { status: 2 }), /Audit incomplete/);
});

test('partial baseline coverage names the omitted route and explains the gate', () => {
  const coverage = { checked: 3, total: 4, required: false,
    gaps: [{ path: '/bag', count: 1, reason: 'not crawled' }] };
  const preview = { ...clean, comparison: { ...comparison, coverage } };
  const partial = renderComment(preview, { status: 0 });
  assert.match(partial, /Partial coverage/);
  assert.doesNotMatch(partial, /Site check passed/);
  coverage.required = true;
  const blocked = renderComment(preview, { status: 1 });
  assert.match(blocked, /Site check failed/);
  assert.match(blocked, /3 of 4 baseline pages/);
  assert.match(blocked, /`\/bag`/);
  assert.match(blocked, /coverage required/i);
});

test('untrusted data cannot create markup, mentions, new rows, links or an unbounded comment', () => {
  const attack = '`|\n## @org/team <img> \\ \u202e' + 'a'.repeat(5000);
  const findings = Array.from({ length: 100 }, (_, i) => ({
    ...warning, url: origin + '/' + attack, message: i + attack,
  }));
  const body = renderComment({ ...clean, warnings: 100, findings }, {
    status: 0, artifactUrl: 'https://evil.example/)![bad](x)', headSha: attack,
    runUrl: 'javascript:alert(1)',
  });
  assert.doesNotMatch(body, /@org|<img>|\u202e|javascript|evil\.example|\n## @/);
  assert.equal(body.match(/^\| Warning /gm).length, 4);
  assert.match(body, /4 of 100/);
  assert.ok(body.length < 3000);
});

test('GitHub script creates or updates only the marked Actions comment across pages', async (t) => {
  const dir = fixture(t);
  const report = join(dir, 'report.json');
  fs.writeFileSync(report, JSON.stringify(failed));
  const repo = { owner: 'org', repo: 'app' };
  const sha = 'abcdef1234567890'.repeat(2) + '12345678';
  const context = {
    repo, issue: { number: 9 }, payload: { pull_request: { head: { sha } } },
    serverUrl: 'https://github.example', runId: 12,
  };
  const env = {
    QAI_ACTION_PATH: root, REPORT_JSON: report, AUDIT_STATUS: '1', FAIL_ON: 'error',
    ARTIFACT_URL: 'https://github.example/org/app/actions/runs/12/artifacts/77',
  };
  const bot = { login: 'github-actions[bot]', type: 'Bot' };
  const first = Array(100).fill({ id: 1, user: { login: 'someone' }, body: marker });
  first[0] = { id: 2, user: bot, body: marker + ' other report' };
  const second = [];
  const writes = [];
  const issues = {
    listComments() {},
    createComment: (data) => writes.push(['create', data]),
    updateComment: (data) => writes.push(['update', data]),
  };
  let latest = sha;
  const github = {
    rest: { issues, pulls: { get: async () => ({ data: { head: { sha: latest } } }) } },
    paginate: {
      async *iterator(method, params) {
        assert.equal(method, issues.listComments);
        assert.deepEqual(params, { ...repo, issue_number: 9, per_page: 100 });
        yield { data: first };
        yield { data: second };
        if (second.length) assert.fail('Pagination should stop at the sticky comment');
      },
    },
  };
  assert.equal(comment.env.QAI_ACTION_PATH, '${{ github.action_path }}');
  assert.doesNotMatch(comment.with.script, /\$\{\{/);
  const run = new Function('require', 'process', 'github', 'context', 'core',
    'return (async () => {' + comment.with.script + '})();');
  await run(require, { env }, github, context);
  const body = writes[0][1].body;
  assert.match(body, /Site check failed/);
  assert.ok(body.includes(`[\`abcdef1\`](https://github.example/org/app/commit/${sha})`));
  assert.ok(body.includes(`[Download reports](${env.ARTIFACT_URL})`));
  assert.ok(body.includes('[Workflow run](https://github.example/org/app/actions/runs/12)'));
  assert.deepEqual(writes, [['create', { ...repo, issue_number: 9, body }]]);
  second.push({ id: 101, user: bot, body });
  await run(require, { env: { QAI_ACTION_PATH: root } }, github, context);
  assert.equal(writes.length, 2);
  const updated = writes[1][1].body;
  assert.match(updated, /Audit incomplete/);
  assert.doesNotMatch(updated, /Download reports|Site check passed/);
  assert.deepEqual(writes[1], ['update', { ...repo, comment_id: 101, body: updated }]);
  latest = 'newer-commit';
  await run(require, { env }, github, context);
  assert.equal(writes.length, 2, 'stale results must not overwrite the current review');
  latest = sha;
  const warnings = [];
  const core = { warning: (message) => warnings.push(message) };
  issues.updateComment = async () => { throw Object.assign(new Error(), { status: 403 }); };
  await run(require, { env }, github, context, core);
  assert.match(warnings[0], /pull-requests: write/);
  issues.updateComment = async () => { throw new Error('unexpected failure'); };
  await assert.rejects(run(require, { env }, github, context, core), /unexpected failure/);
});

test('action resolves the baseline before cd, uploads all reports and preserves exit status', (t) => {
  const dir = fixture(t);
  const workspace = join(dir, 'checkout');
  fs.mkdirSync(workspace);
  fs.mkdirSync(join(dir, 'src'));
  fs.symlinkSync(join(root, 'scripts'), join(dir, 'scripts'), 'dir');
  const file = 'base $(false) [old].json';
  fs.writeFileSync(join(workspace, file), '{}');
  fs.writeFileSync(join(dir, 'src/index.js'), `
    const fs = require('node:fs');
    fs.writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));
    fs.writeFileSync('qai-crawl.json', '{"errors":3,"warnings":4}');
    process.exitCode = Number(process.env.EXIT);
  `);
  const output = join(dir, 'outputs');
  const url = origin + '/$HOME?a=1&b=2';
  function run(baseline, status) {
    return spawnSync('bash', ['-eo', 'pipefail', '-c', audit.run], {
      encoding: 'utf8', cwd: workspace,
      env: {
        PATH: process.env.PATH, GITHUB_WORKSPACE: workspace, GITHUB_ACTION_PATH: dir,
        GITHUB_OUTPUT: output, RUNNER_TEMP: dir, BASELINE: baseline, EXIT: String(status),
        REQUIRE_COVERAGE: baseline ? 'true' : 'false',
        LIMIT: '4', FAIL_ON: 'warn', URL: url,
      },
    });
  }
  assert.equal(inputs.baseline.required, false);
  assert.equal(audit.env.BASELINE, '${{ inputs.baseline }}');
  assert.equal(audit.env.REQUIRE_COVERAGE, '${{ inputs.require-coverage }}');
  const upload = runs.steps.find((step) => step.id === 'reports');
  assert.deepEqual(upload.with.path.trim().split('\n'), [
    '${{ steps.audit.outputs.report-path }}', '${{ steps.audit.outputs.json }}',
    '${{ steps.audit.outputs.html }}',
  ]);
  for (const status of [0, 1]) {
    fs.writeFileSync(output, '');
    const result = run(status ? file : '', status);
    assert.equal(result.status, 0, result.stderr);
    const data = Object.fromEntries(fs.readFileSync(output, 'utf8').trim().split('\n')
      .map((line) => line.split('=')));
    assert.equal(data.status, String(status));
    assert.equal(data.errors, '3');
    assert.equal(data.warnings, '4');
    for (const name of ['report-path', 'errors', 'warnings']) {
      assert.equal(outputs[name].value, '${{ steps.audit.outputs.' + name + ' }}');
    }
    assert.equal(data.html, join(dir, data.artifact, 'qai-crawl.html'));
    const args = JSON.parse(fs.readFileSync(join(dir, data.artifact, 'args.json'), 'utf8'));
    assert.deepEqual(args, [
      'crawl', '--limit=4', '--fail-on=warn', '--include=', '--exclude=', '--html', 'qai-crawl.html',
      ...(status ? ['--baseline', join(workspace, file), '--require-coverage'] : []), '--', url,
    ]);
    const gate = runs.steps.at(-1);
    assert.equal(gate.env.STATUS, '${{ steps.audit.outputs.status }}');
    assert.equal(spawnSync('bash', ['-c', gate.run], { env: { STATUS: data.status } }).status, status);
  }
  assert.equal(run('', 2).status, 2);
  fs.symlinkSync(output, join(workspace, 'escape.json'));
  for (const bad of ['missing.json', join(workspace, file), '../outputs', 'escape.json', '.']) {
    const result = run(bad, 0);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /workspace-relative/);
  }
});
