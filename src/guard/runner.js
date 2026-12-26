const { execFile } = require('node:child_process');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { sha256 } = require('../verify/utils');
const { redactString } = require('../verify/redact');

// A fresh directory and process for every run. The only candidate-controlled
// file is the test. No install, shell command, checkout or build hook.
async function execute(files, suite) {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'qai-guard-'));
  try {
    for (const [name, bytes] of files) {
      const target = path.join(cwd, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes, { flag: 'wx' });
    }
    const reporter = require.resolve('./reporter.cjs');
    const env = { HOME: cwd, TMPDIR: cwd, NODE_PATH: path.resolve('node_modules'),
      PATH: path.dirname(process.execPath), TZ: 'UTC', NODE_ENV: 'test' };
    const args = ['--test', '--test-timeout=12000', `--test-reporter=${reporter}`, `./${suite}`];
    const execution = await new Promise((resolve) => {
      execFile(process.execPath, args, { cwd, env, timeout: 15000, killSignal: 'SIGKILL' },
        (error, stdout) => resolve({ code: error ? error.code : 0, stdout }));
    });
    const { code, stdout } = execution;
    if (![0, 1].includes(code)) return { error: 'Test process interrupted or timed out.' };
    let tests;
    try {
      tests = stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
    } catch {
      return { error: 'No usable test report.' };
    }
    // Node emits a synthetic file-level pass when a file registers no tests.
    const emptyFile = tests.length === 1 && tests[0].line === 1 &&
      path.resolve(cwd, tests[0].name || '.') === path.resolve(cwd, suite);
    if (emptyFile || !tests.length || tests.some((t) =>
      !t.name || !['passed', 'assertion'].includes(t.result))) {
      return { error: 'Empty, skipped, incomplete or errored tests.', tests };
    }
    const names = tests.map((t) => t.name);
    if (new Set(names).size !== names.length) return { error: 'Ambiguous duplicate test names.' };
    const caught = tests.filter((t) => t.result === 'assertion');
    if (code !== Number(caught.length > 0)) return { error: 'Exit and assertions disagree.' };
    return { code, tests, caught };
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

async function stableRun(files, suite) {
  const first = await execute(files, suite);
  if (first.error) return first;
  const second = await execute(files, suite);
  return isDeepStrictEqual(first, second) ? first : { error: 'The two attempts disagree.' };
}

function assess(control, probe, witness) {
  if (probe.error) return { status: 'review', reason: probe.error };
  const identity = (result) => result.tests.map(({ name, line }) => [name, line]);
  if (!isDeepStrictEqual(identity(control), identity(probe))) {
    return { status: 'review', reason: 'The test inventory changed under the fault.' };
  }
  if (!probe.caught.length) return { status: 'missed', reason: 'Every test still passed.' };
  if (witness && !probe.caught.some((t) => t.name === witness)) {
    return { status: 'review', reason: 'Other assertions failed, but the required test did not.' };
  }
  return { status: 'caught', reason: 'The same assertion failed twice on the broken module.' };
}

async function runSuite({ suite, files, target, equivalent, cases, testBytes }) {
  const suiteHash = sha256(testBytes);
  const inputs = new Map(files).set(suite, testBytes);
  const control = await stableRun(inputs, suite);
  if (control.error || control.code !== 0) {
    return { suiteHash, error: control.error || 'The clean implementation fails this suite.',
      tests: control.tests || [], results: [] };
  }
  const harmless = await stableRun(new Map(inputs).set(target, equivalent), suite);
  if (!isDeepStrictEqual(control, harmless)) {
    return { suiteHash, error: 'A behavior-preserving rewrite changed the test results.',
      tests: control.tests, results: [] };
  }
  const results = [];
  for (const entry of cases) {
    const { id, behavior, revision, witness, bytes } = entry;
    const probe = await stableRun(new Map(inputs).set(target, bytes), suite);
    const outcome = assess(control, probe, witness);
    results.push({ id, behavior, kind: revision ? 'history' : 'injected', revision, witness,
      moduleHash: sha256(bytes), ...outcome,
      assertions: (probe.caught || []).map(({ name, line, assertionLine, operator }) =>
        ({ name: redactString(name), line: assertionLine || line, operator })) });
  }
  return { suiteHash, equivalentHash: sha256(equivalent), tests: control.tests, results };
}

module.exports = { runSuite, assess };
