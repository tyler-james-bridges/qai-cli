const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const providers = require('../src/providers');

let replies = [];
let modelCalls = 0;
let lastPrompt = '';
providers.getProvider = () => ({
  generateTests: async (prompt) => {
    modelCalls += 1;
    lastPrompt = prompt;
    return replies.shift();
  },
});
const { generateTests, parseGeneratedFiles, writeTestFiles } = require('../src/generate');

const reply = (...files) => JSON.stringify(files);
const file = (name, content = `// ${name}`) => ({ name, content });

function workspace(t, sources = ['a.js']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-generate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'src');
  fs.mkdirSync(target);
  for (const name of sources) {
    fs.writeFileSync(path.join(target, name), 'module.exports = function example() {};\n'.repeat(3));
  }
  modelCalls = 0;
  return { root, target, outDir: path.join(root, 'out') };
}

test('refuses model file names that leave --out, and writes nothing', async (t) => {
  const { root, target, outDir } = workspace(t);
  for (const name of ['../escaped.spec.ts', 'x/../../escaped.spec.ts', path.join(root, 'escaped.spec.ts')]) {
    replies = [reply(file('fine.spec.ts'), file(name))];
    await assert.rejects(generateTests({ target, outDir }), /outside/);
    assert.equal(fs.existsSync(path.join(root, 'escaped.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(outDir, 'fine.spec.ts')), false);
  }
});

test('accepts names in a subdirectory and names that start with dots', (t) => {
  const { outDir } = workspace(t);
  writeTestFiles([file('sub/x.spec.ts'), file('..x.spec.ts')], outDir);
  assert.equal(fs.readFileSync(path.join(outDir, 'sub/x.spec.ts'), 'utf8'), '// sub/x.spec.ts');
  assert.equal(fs.existsSync(path.join(outDir, '..x.spec.ts')), true);
});

test('does not save unreadable replies as tests, and keeps the readable ones', async (t) => {
  const { target, outDir } = workspace(t, ['a.js', 'b.js', 'c.js']);
  replies = ['[{"name":"a.test.js","content":"// cut', reply(file('b.test.js')), 'Sorry, no.'];
  await assert.rejects(generateTests({ target, outDir }), (error) => {
    assert.match(error.message, /2 of 3 source files/);
    assert.match(error.message, /a\.js: .*cut off/);
    assert.match(error.message, /c\.js: /);
    return true;
  });
  assert.deepEqual(fs.readdirSync(outDir), ['b.test.js']);
});

test('rejects JSON that holds no usable test file', () => {
  for (const text of ['[]', '{}', 'null', '{"error":"no"}', '[{"name":"a"}]', '{"files":"a"}']) {
    assert.throws(() => parseGeneratedFiles(text), /no test files/, text);
  }
  assert.equal(parseGeneratedFiles(`\`\`\`json\n${reply(file('a'))}\n\`\`\`\n`).length, 1);
});

test('files with the same name from two sources do not overwrite each other', async (t) => {
  const { target, outDir } = workspace(t, ['a.js', 'b.js']);
  replies = [reply(file('index.test.js', '// a')), reply(file('Index.test.js', '// b'))];
  const result = await generateTests({ target, outDir });
  assert.deepEqual(result.files, ['index.test.js', '2-Index.test.js']);
  assert.equal(fs.readFileSync(path.join(outDir, 'index.test.js'), 'utf8'), '// a');
  assert.equal(fs.readFileSync(path.join(outDir, '2-Index.test.js'), 'utf8'), '// b');
});

test('fails before calling the model when no page loads', async (t) => {
  const { outDir } = workspace(t);
  const page = {
    goto: async () => {
      throw new Error('net::ERR_CONNECTION_REFUSED');
    },
  };
  const playwright = require('playwright');
  t.mock.method(playwright.chromium, 'launch', async () => ({
    newContext: async () => ({ newPage: async () => page }),
    close: async () => {},
  }));
  replies = [reply(file('home.spec.ts'))];
  await assert.rejects(
    generateTests({ target: 'http://127.0.0.1:1/', outDir }),
    /No page could be loaded from http:\/\/127\.0\.0\.1:1\/: net::ERR_CONNECTION_REFUSED/,
  );
  assert.equal(modelCalls, 0);
  assert.equal(fs.existsSync(outDir), false);
});

test('source files get unit tests unless another framework is requested', async (t) => {
  const { target, outDir } = workspace(t);
  replies = [reply(file('a.test.js')), reply(file('b.test.js'))];
  await generateTests({ target, outDir });
  assert.match(lastPrompt, /Use Jest/);
  await generateTests({ target, outDir, framework: 'playwright' });
  assert.match(lastPrompt, /Use @playwright\/test/);
});
