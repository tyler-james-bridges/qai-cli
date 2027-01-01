'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');

const root = path.resolve(__dirname, '..');
const file = path.join(root, '.github/workflows/qa-engineer.yml');
const { steps } = load(fs.readFileSync(file, 'utf8')).jobs['qa-test'];
const gate = steps.find((step) => step.id === 'severity');

// Runs the real classifier and then the real gate step on a saved run log.
function run(t, log, report) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-gate-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ['scripts', 'src']) fs.symlinkSync(path.join(root, dir), path.join(cwd, dir));
  fs.writeFileSync(path.join(cwd, 'qa-run.log'), log);
  if (report) fs.writeFileSync(path.join(cwd, 'qa-report.md'), report);
  const output = path.join(cwd, 'github-output');
  const classified = spawnSync(process.execPath, ['scripts/classify-qa-run.js', 'qa-run.log'], {
    cwd, env: { ...process.env, GITHUB_OUTPUT: output }, encoding: 'utf8',
  });
  assert.equal(classified.status, 0, classified.stderr);
  const [, outcome] = /^outcome=(.*)$/m.exec(fs.readFileSync(output, 'utf8'));
  return spawnSync('bash', ['-e', '-c', gate.run], {
    cwd, env: { ...process.env, QA_OUTCOME: outcome }, encoding: 'utf8',
  });
}

for (const [name, log] of [
  ['a timeout', '⚠️ QA testing timed out after 5 minutes\n'],
  ['a crash', 'Error: page.goto: net::ERR_CONNECTION_REFUSED\n(exit code: 1)\n'],
  ['an empty log', ''],
]) {
  test(`${name} with no report fails the check`, (t) => {
    const result = run(t, log);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /::error::QA testing timed out or crashed without a report/);
  });
}

for (const [name, log] of [
  ['auth', 'Error: 401 {"error":{"type":"authentication_error","message":"invalid x-api-key"}}'],
  ['OpenAI auth', 'Error: 401 Incorrect API key provided: sk-x.'],
  ['billing', 'Credit balance is too low'],
  ['OpenAI quota', 'Error: 429 You exceeded your current quota, please check your plan.'],
  ['Anthropic usage limit', 'Error: 400 You have reached your specified API usage limits.'],
]) {
  test(`a provider ${name} outage with no report stays a skip`, (t) => {
    const result = run(t, log);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Provider unavailable - skipping bug check/);
  });
}

test('a written report is still judged by its severities', (t) => {
  const log = 'QA testing timed out after 5 minutes';
  assert.equal(run(t, log, 'No issues found\n').status, 0);
  assert.equal(run(t, log, '### Broken\n\n**Severity:** high\n').status, 1);
});

test('the gate receives the classifier outcome and the browser server package is published', () => {
  assert.equal(gate.env.QA_OUTCOME, '${{ steps.qa-classify.outputs.outcome }}');
  const config = JSON.parse(fs.readFileSync(path.join(root, '.claude/mcp-config.json'), 'utf8'));
  assert.ok(config.mcpServers.playwright.args.some((arg) => arg.startsWith('@playwright/mcp@')));
});
