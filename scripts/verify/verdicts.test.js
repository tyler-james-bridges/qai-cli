const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { verify } = require('../../src/verify');
const { cleanupRepo, createRepo, fixture, materializeContract } = require('./test-helpers');

const NOW = new Date('2026-08-03T23:45:00.000Z');

/** Run a passing fixture after `change` edits its contract, evidence, or claim. */
async function verifyChanged(name, change) {
  const { repo, sha } = createRepo();
  const { contractPath, dir } = materializeContract(fixture(name, 'pass.contract.json'), sha);
  const edit = (file, apply) => {
    const value = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    apply(value);
    fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
  };
  const claimPath = path.join(dir, 'claim.md');
  try {
    change({
      sha,
      evidence: edit,
      check: (type, apply) =>
        edit('pass.contract.json', (contract) =>
          contract.criteria[0].checks.filter((check) => check.type === type).forEach(apply),
        ),
      claim: (text) => fs.writeFileSync(claimPath, text),
    });
    return (await verify({ contractPath, claimPath, repoPath: repo, now: NOW })).report;
  } finally {
    cleanupRepo(repo);
    cleanupRepo(dir);
  }
}

test('equalsRevision: false cannot pass a mismatched live revision', async () => {
  const mismatch = await verifyChanged('stale-deploy', ({ check, evidence }) => {
    check('http.revision', (item) => (item.equalsRevision = false));
    evidence('live.json', (live) => (live.body.git_sha = 'b'.repeat(40)));
  });
  assert.equal(mismatch.verdict, 'fail');
  assert.match(mismatch.criteria[0].reason, /live revision is b{40}/);

  const match = await verifyChanged('stale-deploy', ({ check }) =>
    check('http.revision', (item) => (item.equalsRevision = false)),
  );
  assert.equal(match.verdict, 'pass');
});

test('probe values compare by content, not by object key order', async () => {
  const probe = (observed) =>
    verifyChanged('stale-deploy', ({ check, evidence }) => {
      check('http.probe', (item) => (item.equals = { a: 1, b: { c: [1, 2], d: null } }));
      evidence('probe.json', (response) => (response.body.ready = observed));
    });
  assert.equal((await probe({ b: { d: null, c: [1, 2] }, a: 1 })).verdict, 'pass');
  assert.equal((await probe({ b: { d: null, c: [2, 1] }, a: 1 })).verdict, 'fail');
});

test('adverse wording counts in any sentence that names the criterion', async () => {
  const report = (extra) =>
    verifyChanged('incomplete-report', ({ claim }) =>
      claim(`AC-REPO done. AC-DEPLOY done. AC-AUTOMATION done. ${extra}`),
    );
  const late = await report('AC-DEPLOY failed.');
  assert.equal(late.verdict, 'needs_human_review');
  assert.match(late.criteria[0].reason, /adverse wording for: AC-DEPLOY\./);
  assert.equal((await report('An unrelated job failed.')).verdict, 'pass');
});

for (const [name, file, field, reason] of [
  ['stale-deploy', 'deployment.json', 'sha', /Deployment SHA is not text/],
  ['stale-deploy', 'workflow.json', 'headSha', /Workflow head SHA is not text/],
  ['silent-cron', 'success.json', 'revision', /Invocation revision is not text/],
]) {
  test(`a non-text ${field} in ${file} needs review instead of crashing`, async () => {
    const report = await verifyChanged(name, ({ evidence }) =>
      evidence(file, (record) => (record[field] = 123)),
    );
    assert.equal(report.verdict, 'needs_human_review');
    assert.match(report.criteria[0].reason, reason);
  });
}

test('a maxAge too large for a date is a contract error, not a crash', async () => {
  const withMaxAge = (maxAge) =>
    verifyChanged('stale-deploy', ({ check }) =>
      check('http.probe', (item) => (item.maxAge = maxAge)),
    );
  await assert.rejects(withMaxAge('999999999999d'), (error) => {
    assert.equal(error.name, 'VerificationInputError');
    assert.match([error.message, ...(error.details || [])].join('\n'), /maxAge/);
    return true;
  });
  // The largest accepted duration must still produce a valid date.
  assert.equal((await withMaxAge('50000000d')).verdict, 'pass');
});
