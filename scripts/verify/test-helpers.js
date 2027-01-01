const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const FIXTURES = path.join(__dirname, 'fixtures');
const TARGET_SHA = 'a'.repeat(40);

function fixture(...parts) {
  return path.join(FIXTURES, ...parts);
}

function createRepo(options = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-verify-repo-'));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['config', 'user.name', 'QAI Test'], { cwd: repo });
  execFileSync('git', ['config', 'user.email', 'qai-test@example.test'], { cwd: repo });
  execFileSync('git', ['config', 'commit.gpgSign', 'false'], { cwd: repo });
  fs.writeFileSync(path.join(repo, 'README.md'), 'fixture\n');
  execFileSync('git', ['add', 'README.md'], { cwd: repo });
  execFileSync('git', ['commit', '-q', '-m', 'fixture'], { cwd: repo });
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  if (options.dirty) fs.appendFileSync(path.join(repo, 'README.md'), 'dirty\n');
  return { repo, sha };
}

// Fail and review variants are pass.contract.json with other evidence files.
const EVIDENCE_SWAPS = {
  'stale-deploy/fail': { 'deployment.json': 'deployment-old.json', 'live.json': 'live-old.json' },
  'stale-deploy/review': { 'live.json': 'live-missing.json' },
  'bad-model/fail': { 'pass.json': 'fail.json' },
  'bad-model/review': { 'pass.json': 'review.json' },
  'silent-cron/fail': { 'success.json': 'missing.json' },
  'silent-cron/review': { 'success.json': 'inaccessible.json' },
  'placeholder/fail': { 'pass.json': 'fail.json' },
  'placeholder/review': { 'pass.json': 'review.json' },
};

function materializeVariant(family, variant, revision) {
  const swaps = EVIDENCE_SWAPS[`${family}/${variant}`];
  const name = swaps ? 'pass' : variant;
  const materialized = materializeContract(fixture(family, `${name}.contract.json`), revision);
  if (swaps) {
    const contract = JSON.parse(fs.readFileSync(materialized.contractPath, 'utf8'));
    for (const check of contract.criteria.flatMap((criterion) => criterion.checks)) {
      check.evidence = swaps[check.evidence] || check.evidence;
    }
    fs.writeFileSync(materialized.contractPath, JSON.stringify(contract, null, 2) + '\n');
  }
  return materialized;
}

function responseFromFixture(recorded) {
  const body =
    recorded.body == null
      ? '<!doctype html><html><body>not json</body></html>'
      : JSON.stringify(recorded.body);
  return {
    url: recorded.url,
    status: recorded.status,
    headers: {
      get(name) {
        return name.toLowerCase() === 'content-type' ? recorded.contentType : null;
      },
    },
    async text() {
      return body;
    },
  };
}

function fetchFromSpec(spec) {
  return async (url) => {
    const recorded = spec[url] || spec[url.replace(/\/$/, '')] || spec['*'];
    if (!recorded) {
      throw new Error(`No fixture for ${url}`);
    }
    if (recorded.unreachable) {
      throw new Error(recorded.message || `getaddrinfo ENOTFOUND ${url}`);
    }
    return responseFromFixture(recorded);
  };
}

function materializeContract(contractPath, revision) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-verify-contract-'));
  const sourceDir = path.dirname(contractPath);
  fs.cpSync(sourceDir, dir, { recursive: true });
  for (const evidencePath of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const file = path.join(dir, evidencePath);
    let raw = fs.readFileSync(file, 'utf8');
    raw = raw.replaceAll('OLD_REVISION', 'b'.repeat(40)).replaceAll('REVISION', revision);
    fs.writeFileSync(file, raw);
  }
  const copied = path.join(dir, path.basename(contractPath));
  return { contractPath: copied, dir };
}

function cleanupRepo(repo) {
  fs.rmSync(repo, { recursive: true, force: true });
}

function runCli(args, options = {}) {
  return require('child_process').spawnSync(
    process.execPath,
    [path.join(PROJECT_ROOT, 'src/index.js'), ...args],
    {
      cwd: options.cwd || PROJECT_ROOT,
      encoding: 'utf8',
      input: options.input,
      env: {
        ...process.env,
        QAI_VERIFY_NOW: '2026-08-03T23:45:00.000Z',
        ...options.env,
      },
    },
  );
}

module.exports = {
  PROJECT_ROOT,
  TARGET_SHA,
  cleanupRepo,
  createRepo,
  fetchFromSpec,
  fixture,
  materializeContract,
  materializeVariant,
  responseFromFixture,
  runCli,
};
