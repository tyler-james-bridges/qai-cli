'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { findDependents, getDiff } = require('../src/review');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a changed file name is searched as text, never run by a shell', (t) => {
  const cwd = tempDir(t);
  for (const name of ['$(touch PWNED).js', '`touch PWNED`.js', '"; touch PWNED; ".js']) {
    findDependents(name, cwd);
    assert.deepEqual(fs.readdirSync(cwd), [], name);
  }
});

test('a base ref or PR value is never run by a shell', (t) => {
  const cwd = tempDir(t);
  assert.throws(() => getDiff({ base: 'main; touch PWNED; #', cwd }));
  assert.throws(() => getDiff({ pr: '1; touch PWNED; #', cwd }));
  assert.deepEqual(fs.readdirSync(cwd), []);
});

test('dependents are still found, without the file itself or node_modules', (t) => {
  const cwd = tempDir(t);
  fs.mkdirSync(path.join(cwd, 'node_modules'));
  fs.writeFileSync(path.join(cwd, 'cart.js'), '// cart');
  fs.writeFileSync(path.join(cwd, 'page.ts'), "import { total } from './cart';");
  fs.writeFileSync(path.join(cwd, 'notes.md'), 'cart');
  fs.writeFileSync(path.join(cwd, 'node_modules', 'dep.js'), "require('cart')");
  assert.deepEqual(findDependents('cart.js', cwd), ['page.ts']);
});
