const { execFileSync } = require('child_process');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const {
  cleanupRepo,
  createRepo,
  fixture,
  materializeContract,
  materializeVariant,
  runCli,
} = require('./test-helpers');

// Runs qai verify on a fixture contract in a throwaway repo, then checks it.
function withCase(family, options, assertions) {
  const { variant = 'pass', claim = 'claim.md', extra = ['--json'], input, env } = options;
  const { repo, sha } = createRepo();
  const { contractPath, dir } = materializeVariant(family, variant, sha);
  const claimPath = claim === '-' ? claim : path.resolve(dir, claim);
  const args = ['verify', contractPath, '--claim', claimPath, '--repo', repo, ...extra];
  try {
    if (options.prepare) options.prepare(repo);
    assertions(runCli(args, { input, env }), () => runCli(args, { input, env }));
  } finally {
    cleanupRepo(repo);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--json emits exactly one JSON document on stdout and exit 1 for fail', () => {
  withCase('stale-deploy', { variant: 'fail' }, (result) => {
    assert.equal(result.status, 1);
    assert.equal(result.stderr, '');
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.verdict, 'fail');
    assert.equal(result.stdout.trimStart()[0], '{');
  });
});

test('human output puts review verdict first and last and exits 2', () => {
  withCase('stale-deploy', { variant: 'review', extra: [] }, (result) => {
    assert.equal(result.status, 2);
    assert.match(result.stderr, /collecting declared read-only evidence/);
    assert.match(result.stdout, /^qai verify — NEEDS HUMAN REVIEW/);
    assert.match(result.stdout, /VERDICT {2}NEEDS HUMAN REVIEW/);
    assert.match(result.stdout, /Human/);
  });
});

test('invalid contract exits 3 with details and no stdout report', () => {
  const { repo } = createRepo();
  try {
    const result = runCli([
      'verify',
      fixture('malformed.contract.json'),
      '--claim',
      fixture('secret-claim.md'),
      '--repo',
      repo,
      '--json',
    ]);
    assert.equal(result.status, 3);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Input error: Invalid verification contract/);
    assert.match(result.stderr, /unknown field/);
  } finally {
    cleanupRepo(repo);
  }
});

test('reads a completion claim from stdin', () => {
  const input = 'AC-REPO done. AC-DEPLOY done. AC-AUTOMATION done.\n';
  withCase('incomplete-report', { claim: '-', input }, (result) => {
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).verdict, 'pass');
  });
});

test('--out persists only when requested and refuses overwrite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-out-'));
  const output = path.join(dir, 'report.json');
  const options = { claim: 'complete.md', extra: ['--json', '--out', output] };
  try {
    withCase('incomplete-report', options, (first, runAgain) => {
      assert.equal(first.status, 0);
      assert.equal(JSON.parse(fs.readFileSync(output, 'utf8')).verdict, 'pass');
      const second = runAgain();
      assert.equal(second.status, 3);
      assert.match(second.stderr, /Refusing to overwrite/);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('report output redacts claim secrets', () => {
  withCase('incomplete-report', { claim: fixture('secret-claim.md') }, (result) => {
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stdout, /super-secret-token|abcdefghijklmnop/);
    assert.match(result.stdout, /\[REDACTED\]/);
  });
});

function repoContents(repo) {
  return fs
    .readdirSync(repo, { recursive: true })
    .sort()
    .map((name) => {
      const file = path.join(repo, name);
      return [name, fs.statSync(file).isFile() ? fs.readFileSync(file, 'base64') : null];
    });
}

test('verify does not modify the target repository', () => {
  const { repo, sha } = createRepo();
  const materialized = materializeContract(fixture('placeholder', 'pass.contract.json'), sha);
  const before = repoContents(repo);
  try {
    const result = runCli([
      'verify',
      materialized.contractPath,
      '--claim',
      path.join(materialized.dir, 'claim.md'),
      '--repo',
      repo,
      '--json',
    ]);
    assert.equal(result.status, 0);
    assert.deepEqual(repoContents(repo), before);
  } finally {
    cleanupRepo(repo);
    fs.rmSync(materialized.dir, { recursive: true, force: true });
  }
});

test('explicitly adverse claim wording cannot create a pass by naming IDs', () => {
  const input = 'AC-REPO failed. AC-DEPLOY is not done. AC-AUTOMATION never ran.\n';
  withCase('incomplete-report', { claim: '-', input }, (result) => {
    const report = JSON.parse(result.stdout);
    assert.notEqual(report.verdict, 'pass');
    assert.match(report.inputs.claim.content, /not done/);
  });
});

test('Git collection disables repository-controlled fsmonitor execution', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-fsmonitor-'));
  const marker = path.join(outside, 'executed');
  const monitor = path.join(outside, 'monitor.sh');
  fs.writeFileSync(monitor, `#!/bin/sh\necho executed > '${marker}'\nexit 0\n`);
  fs.chmodSync(monitor, 0o755);
  const prepare = (repo) =>
    execFileSync('git', ['config', 'core.fsmonitor', monitor], { cwd: repo });
  try {
    withCase('placeholder', { prepare }, (result) => {
      assert.equal(result.status, 0);
      assert.equal(fs.existsSync(marker), false);
    });
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('invalid QAI_VERIFY_NOW exits 3', () => {
  withCase('live-stack', { env: { QAI_VERIFY_NOW: 'not-a-date' } }, (result) => {
    assert.equal(result.status, 3);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /QAI_VERIFY_NOW is not a valid timestamp/);
  });
});
