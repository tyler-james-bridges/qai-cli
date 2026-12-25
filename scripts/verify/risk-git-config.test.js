const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { cleanupRepo, createRepo, runCli } = require('./test-helpers');

function setup() {
  const { repo } = createRepo();
  const git = (...args) => execFileSync('git', args, { cwd: repo });
  git('branch', 'before');
  fs.writeFileSync(path.join(repo, 'app.js'), 'module.exports = 1;\n');
  git('add', 'app.js');
  git('commit', '-qm', 'change');
  const home = path.join(repo, '.git', 'test-home');
  fs.mkdirSync(home);
  const ran = path.join(home, 'external-diff-ran');
  const tool = path.join(home, 'tool.sh');
  fs.writeFileSync(tool, `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
  return { repo, git, home, ran, tool };
}

function changedFiles(repo, home) {
  const env = { HOME: home, XDG_CONFIG_HOME: home, TYPESAFE_API_KEY: '' };
  const result = runCli(['risk', '--base', 'before', '--repo', repo, '--json'], { env });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).files.map((file) => file.path);
}

test('risk ignores an external diff tool in the global Git config', () => {
  const { repo, home, ran, tool } = setup();
  try {
    fs.writeFileSync(path.join(home, '.gitconfig'), `[diff]\n\texternal = ${tool}\n`);
    assert.deepEqual(changedFiles(repo, home), ['app.js']);
    assert.equal(fs.existsSync(ran), false);
  } finally {
    cleanupRepo(repo);
  }
});

test('risk ignores a global diff prefix setting that hides changed files', () => {
  const { repo, home } = setup();
  try {
    fs.writeFileSync(path.join(home, '.gitconfig'), '[diff]\n\tnoprefix = true\n');
    assert.deepEqual(changedFiles(repo, home), ['app.js']);
  } finally {
    cleanupRepo(repo);
  }
});

test('risk ignores external diff and textconv tools in the repository config', () => {
  const { repo, git, home, ran, tool } = setup();
  try {
    git('config', 'diff.external', tool);
    git('config', 'diff.custom.textconv', tool);
    fs.writeFileSync(path.join(repo, '.git', 'info', 'attributes'), '*.js diff=custom\n');
    assert.deepEqual(changedFiles(repo, home), ['app.js']);
    assert.equal(fs.existsSync(ran), false);
  } finally {
    cleanupRepo(repo);
  }
});
