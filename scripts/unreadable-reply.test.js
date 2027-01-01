const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const BaseProvider = require('../src/providers/base');
const { invokeWithFallback } = require('../src/providers');
const { classifyQaiReview } = require('./classify-qai-review');
const { cleanupRepo, createRepo } = require('./verify/test-helpers');

const COMPLETE = JSON.stringify({
  summary: 'One problem',
  issues: [{ severity: 'critical', title: 'SQL injection', description: 'Bad query' }],
  score: 10,
});

function reviewWithReply(reply, args = []) {
  const { repo } = createRepo();
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => response.end(JSON.stringify({ response: reply })));
  });
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PROVIDER: 'ollama' };
  fs.appendFileSync(path.join(repo, 'README.md'), 'changed\n');

  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      env.OLLAMA_BASE_URL = `http://127.0.0.1:${server.address().port}`;
      const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: repo });
      git('branch', 'before');
      git('commit', '-qam', 'change');
      const cli = path.resolve(__dirname, '../src/index.js');
      const child = spawn(process.execPath, [cli, 'review', '--base', 'before', ...args], {
        cwd: repo,
        env,
      });
      let output = '';
      let stdout = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => (output += chunk));
      child.on('error', reject);
      child.on('close', (code) => {
        const wroteReport = fs.existsSync(path.join(repo, 'review-report.md'));
        server.close();
        cleanupRepo(repo);
        resolve({ code, output, stdout, wroteReport });
      });
    });
  });
}

test('every strict prefix of a reply is rejected, and the whole reply is accepted', () => {
  const provider = new BaseProvider('key');
  for (let end = 0; end < COMPLETE.length; end += 1) {
    assert.throws(
      () => provider.parseResponse(COMPLETE.slice(0, end), 'issues'),
      /Unreadable model reply/,
    );
  }
  assert.equal(provider.parseResponse(COMPLETE, 'issues').issues.length, 1);
  assert.equal(provider.parseResponse(`\`\`\`json\n${COMPLETE}\n\`\`\``, 'issues').score, 10);
});

test('valid JSON without the findings list is rejected', () => {
  const provider = new BaseProvider('key');
  for (const reply of ['{}', 'null', '[]', '{"bugs":null}', '{"issues":[]}']) {
    assert.throws(() => provider.parseResponse(reply, 'bugs'), /no "bugs" list/);
  }
  assert.deepEqual(provider.parseResponse('{"bugs":[]}', 'bugs').bugs, []);
});

test('an unreadable reply does not look like a billing or auth failure', async () => {
  const provider = new BaseProvider('key');
  provider.reviewCode = async () => provider.parseResponse('billing unauthorized', 'issues');
  const names = [];
  await assert.rejects(
    invokeWithFallback([{ provider: 'a' }, { provider: 'b' }], 'reviewCode', [], {
      createProvider: (name) => names.push(name) && provider,
      logger: { log() {}, error() {} },
    }),
    /Unreadable model reply/,
  );
  assert.deepEqual(names, ['a']);
});

test('qai review exits non-zero and CI does not pass on a cut-off reply', async () => {
  for (const args of [[], ['--json']]) {
    const result = await reviewWithReply(COMPLETE.slice(0, -20), args);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /Unreadable model reply/);
    assert.doesNotMatch(result.output, /Review Summary/);
    assert.equal(result.wroteReport, false);
    assert.notEqual(classifyQaiReview(result.output, result.code).outcome, 'pass');
  }
});

test('qai review still reports a readable clean reply', async () => {
  const result = await reviewWithReply('{"summary":"ok","issues":[],"score":95}');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.wroteReport, true);
});

test('qai review --json prints only the report on stdout, and still fails on a critical issue', async () => {
  const { code, output, stdout } = await reviewWithReply(COMPLETE, ['--json']);
  assert.equal(JSON.parse(stdout).issues[0].title, 'SQL injection');
  assert.match(output, /Reviewing with AI/);
  assert.equal(code, 1);
});
