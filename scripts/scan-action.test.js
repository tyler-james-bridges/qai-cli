'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');

const root = path.resolve(__dirname, '..');
const action = load(fs.readFileSync(path.join(root, 'scan/action.yml'), 'utf8'));
const gate = action.runs.steps.find((step) => step.name === 'Check for critical bugs');

// Runs the real scan command with the browser and the model replaced.
const SCAN = `
  const [root, severities] = process.argv.slice(1);
  require(root + '/src/capture').capturePage = async () => ({
    pageUrl: 'https://example.com', pageTitle: 't', timestamp: 'now',
    consoleErrors: [], networkErrors: [], screenshots: [],
  });
  require(root + '/src/providers').getProvider = () => ({
    analyze: async () => ({
      score: 1,
      bugs: JSON.parse(severities).map((severity) => ({ severity, title: 't', description: 'd' })),
    }),
  });
  process.argv.length = 1;
  require(root + '/src/ai-cli').dispatch('scan');
`;

function scan(t, severities, format) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-scan-action-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const file = path.join(cwd, 'github-output');
  fs.writeFileSync(file, '');
  const env = {
    PATH: process.env.PATH,
    GITHUB_OUTPUT: file,
    INPUT_URL: 'https://example.com',
    INPUT_OUTPUT_FORMAT: format,
  };
  const result = spawnSync(process.execPath, ['-e', SCAN, root, JSON.stringify(severities)], {
    cwd, env, encoding: 'utf8',
  });
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
  const outputs = Object.fromEntries(lines.map((line) => line.split(/=(.*)/s).slice(0, 2)));
  return { cwd, result, outputs };
}

function resolve(value, outputs) {
  return String(value).replace(
    /\$\{\{ steps\.qa-test\.outputs\.([\w-]+) \}\}/g, (_, name) => outputs[name] || '',
  );
}

function runGate(cwd, outputs) {
  const env = { PATH: process.env.PATH };
  for (const [key, value] of Object.entries(gate.env || {})) env[key] = resolve(value, outputs);
  return spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', gate.run], {
    cwd, env, encoding: 'utf8',
  });
}

for (const format of ['markdown', 'json', 'all']) {
  test(`fail_on_bugs fails on critical and high bugs with ${format} output`, (t) => {
    const { cwd, result, outputs } = scan(t, ['critical', 'high', 'low'], format);
    assert.equal(result.status, 0, result.stderr);
    const checked = runGate(cwd, outputs);
    assert.equal(checked.status, 1, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /Found 2 critical\/high severity bugs/);
  });

  test(`fail_on_bugs passes on lower severities with ${format} output`, (t) => {
    const { cwd, outputs } = scan(t, ['medium', 'low'], format);
    const checked = runGate(cwd, outputs);
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  });
}

test('the gate fails when the scan gave no usable count and never expands it in the script', () => {
  for (const count of ['', 'x', '$(touch pwned)']) {
    assert.equal(runGate(os.tmpdir(), { critical_bugs: count }).status, 1, count);
  }
  assert.doesNotMatch(gate.run, /\$\{\{/);
});

test('every public output resolves to what the scan step wrote', (t) => {
  const { cwd, outputs } = scan(t, ['critical', 'low'], 'markdown');
  const values = Object.fromEntries(
    Object.entries(action.outputs).map(([name, { value }]) => [name, resolve(value, outputs)]),
  );
  assert.deepEqual(values, {
    report: 'qa-report.md', screenshots: './screenshots', bugs_found: '2', critical_bugs: '1',
  });
  assert.ok(fs.existsSync(path.join(cwd, values.report)));
});

test('an output format that writes no report is rejected, and sarif is not advertised', (t) => {
  const { result, outputs } = scan(t, [], 'sarif');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unsupported output format "sarif".*markdown, json, all/);
  assert.deepEqual(outputs, {});
  assert.doesNotMatch(action.inputs.output_format.description, /sarif/i);
});

test('the public actions never look for a lockfile in the calling repository', () => {
  for (const file of ['action.yml', 'scan/action.yml']) {
    const { steps } = load(fs.readFileSync(path.join(root, file), 'utf8')).runs;
    const setup = steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    assert.equal(setup.with['package-manager-cache'], false, file);
    assert.equal(setup.with.cache, undefined, file);
  }
});
