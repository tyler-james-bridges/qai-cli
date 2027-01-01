'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('js-yaml');
const { PNG } = require('pngjs');

const root = path.resolve(__dirname, '..');
const file = path.join(root, '.github/workflows/visual-regression.yml');
const workflow = load(fs.readFileSync(file, 'utf8'));
const { steps } = workflow.jobs['visual-regression'];

function image(shade) {
  const png = new PNG({ width: 10, height: 10 });
  for (let i = 0; i < png.data.length; i += 4) png.data.set([shade, shade, shade, 255], i);
  return PNG.sync.write(png);
}

// Lays out a checkout with one baseline and one current screenshot.
function checkout(t, baseline, current) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-visual-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.symlinkSync(__dirname, path.join(cwd, 'scripts'));
  fs.mkdirSync(path.join(cwd, 'screenshots/baseline'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'screenshots/baseline/home.png'), baseline);
  fs.writeFileSync(path.join(cwd, 'screenshots/home.png'), current);
  return cwd;
}

function compare(cwd) {
  return spawnSync(process.execPath, ['scripts/visual-regression.cjs', 'compare'], {
    cwd, encoding: 'utf8',
  });
}

test('compare passes equal images and fails changed ones with a diff image', (t) => {
  const same = compare(checkout(t, image(0), image(0)));
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /\*\*Passed\*\*: 1/);

  const cwd = checkout(t, image(0), image(255));
  const changed = compare(cwd);
  assert.equal(changed.status, 1, changed.stderr);
  assert.match(changed.stdout, /100% pixels differ/);
  assert.ok(fs.existsSync(path.join(cwd, 'screenshots/diff/diff-home.png')));
});

test('compare exits nonzero when it cannot read an image', (t) => {
  const result = compare(checkout(t, image(0), 'not a png'));
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /pixelmatch is not a function/);
});

test('the comparison step reports its files for upload even when images differ', (t) => {
  const cwd = checkout(t, image(0), image(255));
  const output = path.join(cwd, 'github-output');
  const step = steps.find((item) => item.id === 'comparison');
  const script = step.run.replace(/\$\{\{ env\.(\w+) \}\}/g, (_, name) => workflow.env[name]);
  const result = spawnSync('bash', ['-e', '-c', script], {
    cwd, env: { ...process.env, GITHUB_OUTPUT: output }, encoding: 'utf8',
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(fs.readFileSync(output, 'utf8'), /^report_exists=true$/m);
  assert.ok(fs.existsSync(path.join(cwd, 'screenshots/diff/diff-home.png')));
});
