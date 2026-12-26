const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');
const { promisify } = require('node:util');

const plan = ['--submit', 'Save', '--verify-create', '/api/posts',
  '--data', 'title=Private title', '--data', 'body=Private body'];

async function run(url, args = plan, key = '') {
  const cmd = [require.resolve('../../src/index'), 'flow', url, ...args, '--json'];
  const { stdout, stderr, code = 0 } = await promisify(execFile)(process.execPath, cmd, {
    env: { ...process.env, TYPESAFE_API_KEY: key },
  }).catch(error => error);
  assert.doesNotMatch(stdout + stderr, /Private|secret/);
  return { code, report: stdout && JSON.parse(stdout) };
}

async function site(t, {
  copies = 1, extra = '', location = '/', transform = row => row, next,
} = {}) {
  const rows = [];
  const posts = [];
  const requests = [];
  const server = createServer(async (req, res) => {
    requests.push(req.method);
    if (req.url === '/hop' && next) return res.writeHead(302, { location: next }).end();
    if (req.url === '/api/posts') {
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows));
    }
    if (req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const fields = Object.fromEntries(new URLSearchParams(body));
      posts.push(fields);
      for (let i = 0; i < copies; i++) rows.push(transform({ id: i, ...fields }));
      return res.writeHead(302, { location }).end();
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<form method="post"><input name="title"><textarea name="body"></textarea>' +
      '<input type="submit" value="Save">' + extra + '</form><p>secret</p>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}/`, posts, requests };
}

test('local form verifies one saved record and a retry sends no second POST', async t => {
  const { url, posts } = await site(t);
  const { report, code } = await run(url);
  assert.equal(code, 0, report.summary);
  assert.equal(report.status, 'verified');
  assert.equal(report.verification.outcome, 'created');
  assert.equal(report.verification.postStatus, 302);
  const repeat = await run(url);
  assert.equal(repeat.code, 2);
  assert.equal(repeat.report.verification.outcome, 'existing');
  assert.deepEqual(posts, [{ title: 'Private title', body: 'Private body' }]);
});

test('a redirect cannot hide missing or duplicated writes, even with a model key', async t => {
  for (const [copies, outcome] of [[0, 'missing'], [2, 'duplicate']]) {
    const { url, posts } = await site(t, { copies });
    const { report, code } = await run(url, plan, 'unused');
    assert.equal(code, 1, report.summary);
    assert.equal(report.verification.outcome, outcome);
    assert.equal(posts.length, 1);
  }
});

test('local form refuses ambiguous fields and buttons before submission', async t => {
  for (const extra of ['<button>Save</button>', '<input name="title">']) {
    const { url, posts } = await site(t, { extra });
    const { report, code } = await run(url);
    assert.equal(code, 1);
    assert.equal(report.verification.outcome, 'no_submit');
    assert.deepEqual(posts, []);
  }
});

test('an undeclared form value blocks the write', async t => {
  const { url, posts } = await site(t, { extra: '<input name="extra" value="secret">' });
  const { report, code } = await run(url);
  assert.equal(code, 1);
  assert.equal(report.verification.outcome, 'blocked');
  assert.deepEqual(posts, []);
});

test('a form that moves focus off Save cannot submit another button', async t => {
  const extra = '<button id="other">Publish</button><script>' +
    'document.querySelector("[type=submit]").onfocus = () => other.focus();</script>';
  const { url, posts } = await site(t, { extra });
  const { report, code } = await run(url);
  assert.equal(code, 1);
  assert.equal(report.verification.outcome, 'no_submit');
  assert.deepEqual(posts, []);
});

test('a cross-origin POST redirect needs review and is never followed', async t => {
  const other = await site(t);
  const { url, posts } = await site(t, { location: other.url });
  const { report, code } = await run(url);
  assert.equal(code, 2);
  assert.equal(report.verification.outcome, 'uncertain');
  assert.equal(posts.length, 1);
  assert.deepEqual(other.requests, []);
});

test('local form requires a loopback URL, unique fields and a single explicit plan', async () => {
  assert.equal((await run('https://example.com/')).code, 3);
  for (const args of [
    [...plan, 'goal'], [...plan, '--data', 'title=again'], [...plan, '--data', '__proto__=bad'],
    [...plan, '--submit', 'Save'], ['--submit', 'Save'], [...plan, '--max-steps', '2'],
  ]) assert.equal((await run('http://127.0.0.1:9/', args)).code, 3);
});

test('a saved record with altered text identifies the field without exposing its value', async t => {
  const { url, posts } = await site(t, { transform: row => ({ ...row, body: 'secret' }) });
  const { report, code } = await run(url);
  assert.equal(code, 1);
  assert.equal(report.verification.outcome, 'mismatch');
  assert.deepEqual(report.verification.mismatchedFields, ['body']);
  assert.equal(posts.length, 1);
});

test('a verified POST does not follow a redirect chain to another origin', async t => {
  const other = await site(t);
  const { url, posts } = await site(t, { location: '/hop', next: other.url });
  const { report, code } = await run(url);
  assert.equal(code, 0, report.summary);
  assert.equal(report.verification.postStatus, 302);
  assert.equal(posts.length, 1);
  assert.deepEqual(other.requests, []);
});

test('a multiline textarea accepts native form line endings and stops a repeat', async t => {
  const { url, posts } = await site(t);
  const multiline = [...plan.slice(0, -1), 'body=one\n  two'];
  const { report, code } = await run(url, multiline);
  assert.equal(code, 0, report.summary);
  assert.equal((await run(url, multiline)).code, 2);
  assert.deepEqual(posts, [{ title: 'Private title', body: 'one\r\n  two' }]);
});
