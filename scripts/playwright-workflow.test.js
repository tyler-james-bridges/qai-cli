'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');

const root = path.resolve(__dirname, '..');
const file = path.join(root, '.github/workflows/playwright-qa.yml');
const workflow = load(fs.readFileSync(file, 'utf8'));
const { steps } = workflow.jobs['playwright-qa'];
const step = (name) => steps.find((item) => item.name === name);
const cli = path.join(root, 'node_modules/playwright/cli.js');
const runner = path.join(root, 'node_modules/playwright/test.js');

// Resolves the few expressions these steps use, as the runner does before bash starts.
function expand(text, inputs, outputs) {
  return String(text).replace(/\$\{\{ (.+?) \}\}/g, (_, expression) => {
    const [, input] = /^inputs\.(\w+)$/.exec(expression) || [];
    if (input) return inputs[input] || '';
    const [, output] = /^steps\.playwright\.outputs\.(\w+)$/.exec(expression) || [];
    if (output) return outputs[output] || '';
    if (/^secrets\./.test(expression)) return '';
    throw new Error(`unexpected expression ${expression}`);
  });
}

function bash(item, cwd, inputs, outputs = {}) {
  const dest = path.join(cwd, 'github-output');
  fs.writeFileSync(dest, '');
  const env = { PATH: process.env.PATH, HOME: cwd, CI: 'true', GITHUB_OUTPUT: dest };
  for (const [key, value] of Object.entries(item.env || {})) {
    env[key] = expand(value, inputs, outputs);
  }
  const result = spawnSync('bash', ['-e', '-c', expand(item.run, inputs, outputs)], {
    cwd, env, encoding: 'utf8',
  });
  const lines = fs.readFileSync(dest, 'utf8').split('\n').filter(Boolean);
  return { ...result, outputs: Object.fromEntries(lines.map((line) => line.split('='))) };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-playwright-workflow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Runs the real test step, then evaluates the real failure step. Returns the job status.
function job(t, assertion, testCommand = `"${process.execPath}" "${cli}" test`) {
  const cwd = tempDir(t);
  fs.writeFileSync(path.join(cwd, 'playwright.config.js'), 'module.exports = {};\n');
  fs.writeFileSync(path.join(cwd, 'a.spec.js'), `
    const { test, expect } = require(${JSON.stringify(runner)});
    test('first', () => {});
    test('second', () => { ${assertion} });
  `);
  const inputs = { test_command: testCommand };
  const tests = bash(step('Run Playwright tests'), cwd, inputs);
  assert.equal(tests.status, 0, 'a failing test must not stop the results being posted');
  const gate = step('Fail if tests failed');
  const condition = gate.if.replace(
    /steps\.playwright\.outputs\.(\w+)/g, (_, name) => JSON.stringify(tests.outputs[name] || ''),
  );
  const applies = new Function(`return ${condition}`)();
  const status = applies ? bash(gate, cwd, inputs, tests.outputs).status : 0;
  return { status, outputs: tests.outputs };
}

test('a failing Playwright test fails the job and its counts reach the comment', (t) => {
  const { status, outputs } = job(t, 'expect(1).toBe(2);');
  assert.equal(status, 1);
  assert.deepEqual([outputs.total, outputs.passed, outputs.failed], ['2', '1', '1']);
});

test('passing Playwright tests keep the job green and report their counts', (t) => {
  const { status, outputs } = job(t, 'expect(1).toBe(1);');
  assert.equal(status, 0);
  assert.deepEqual([outputs.total, outputs.passed, outputs.failed], ['2', '2', '0']);
});

test('a custom command that fails without a JSON report fails the job', (t) => {
  assert.equal(job(t, '', 'node -e "process.exit(3)" --').status, 1);
});

test('a multi-line test command keeps its flags and stops at the first failure', (t) => {
  const run = `"${process.execPath}" "${cli}" test\n`;
  assert.equal(job(t, '', `true\n${run}`).status, 0);
  assert.equal(job(t, '', `false\n${run}`).status, 1);
});

test('the AI step runs a scan instead of printing help', (t) => {
  const cwd = tempDir(t);
  fs.symlinkSync(root, path.join(cwd, '_qai'));
  const result = bash(step('Run AI QA Analysis'), cwd, { preview_url: 'http://127.0.0.1:9' });
  assert.match(result.stdout, /URL: http:\/\/127\.0\.0\.1:9/);
  assert.match(result.stderr, /No API key provided/);
  assert.equal(result.status, 1);
});
