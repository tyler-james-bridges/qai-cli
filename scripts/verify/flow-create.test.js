const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');
const { flow, parseFlowArgs } = require('../../src/flow');

// Identical UI and agent for every outcome. Count writes at the server, not in QAI.
async function app(t, save, { initial = [], read = rows => rows } = {}) {
  const rows = [...initial];
  const posts = [];
  const reads = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/cards') {
      reads.push(req.headers.cookie);
      const body = read(rows, reads.length);
      if (!body) return res.writeHead(503).end();
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    }
    if (req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      posts.push(body);
      const card = new URLSearchParams(body).get('card');
      const status = save(rows, card) || 200;
      if (status === 'disconnect') return req.socket.destroy();
      return res.writeHead(status, { 'content-type': 'text/html' }).end('<p role="status">Saved</p>');
    }
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'session=test' });
    res.end('<form method="post"><input aria-label="Card title" name="card">' +
      '<button>Save</button></form>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/`;
  const run = (choices = ['click', 'fill', 'click', 'done']) => flow({
    url, goal: 'Create a card', data: { card: 'Pack' }, verifyCreate: '/api/cards',
    client: { async systemOne({ questions }) {
      const next = choices.shift() || 'done';
      const choice = Object.keys(questions.next.criteria).find(key => key.startsWith(next));
      return { answers: { next: { choice } } };
    } },
  });
  return { run, rows, reads, posts };
}

test('HTTP 200 and Saved without a stored card fail verification', async t => {
  const site = await app(t, () => {});
  const { exitCode, report } = await site.run();
  assert.deepEqual(site.posts, ['card=Pack']);
  assert.equal(exitCode, 1, report.summary);
  assert.equal(report.verification.outcome, 'missing');
});

test('a corrected save is verified independently, and repeating it cannot create a second card', async t => {
  const site = await app(t, (rows, card) => { rows.push({ id: 2, card }); },
    { initial: [{ id: 1, card: 'Unrelated private record' }] });
  const { exitCode, report } = await site.run();
  assert.equal(exitCode, 0, report.summary);
  assert.equal(report.status, 'verified');
  assert.equal(report.verification.outcome, 'created');
  assert.equal(report.steps[0].blocked, true);
  assert.equal(report.steps.length, 3);
  assert.doesNotMatch(JSON.stringify(report), /Unrelated private record/);
  assert.ok(site.reads.length >= 2 && site.reads.every(cookie => !cookie));
  assert.equal((await site.run()).exitCode, 2);
  assert.deepEqual(site.posts, ['card=Pack']);
  assert.deepEqual(site.rows.at(-1), { id: 2, card: 'Pack' });
});

test('one accepted POST that creates two cards fails without another write', async t => {
  const site = await app(t, (rows, card) => { rows.push({ id: 1, card }, { id: 2, card }); });
  const { exitCode, report } = await site.run();
  assert.deepEqual(site.posts, ['card=Pack']);
  assert.equal(exitCode, 1);
  assert.equal(report.verification.outcome, 'duplicate');
});

test('overwriting an old record cannot count as creating a new one', async t => {
  const site = await app(t, (rows, card) => { rows[0].card = card; },
    { initial: [{ id: 'abc', card: 'Other' }] });
  const { exitCode, report } = await site.run();
  assert.equal(exitCode, 2);
  assert.equal(report.verification.outcome, 'conflict');
  assert.deepEqual(site.posts, ['card=Pack']);
});

test('lost acknowledgement after commit is reconciled without retrying', async t => {
  const site = await app(t, (rows, card) => { rows.push({ id: 1, card }); return 'disconnect'; });
  const { exitCode, report } = await site.run();
  assert.deepEqual(site.posts, ['card=Pack']);
  assert.equal(exitCode, 2);
  assert.equal(report.verification.matchesAfter, 1);
  assert.match(report.summary, /do not resubmit/i);
});

test('unavailable evidence after a successful write requires review', async t => {
  const site = await app(t, (rows, card) => { rows.push({ id: 1, card }); },
    { read: (rows, n) => n === 1 ? rows : null });
  assert.equal((await site.run()).exitCode, 2);
  assert.deepEqual(site.posts, ['card=Pack']);
});

test('bad baseline blocks before the browser acts, and done alone cannot verify a create', async t => {
  const bad = await app(t, () => {}, { initial: [{ id: 1 }, { id: 1 }] });
  assert.equal((await bad.run()).exitCode, 2);
  assert.deepEqual(bad.posts, []);
  const empty = await app(t, () => {});
  assert.equal((await empty.run(['done'])).exitCode, 1);
  assert.deepEqual(empty.posts, []);
});

test('verified creates need a same-origin read path and explicit data', () => {
  const parse = (...args) => parseFlowArgs(['node', 'qai', 'flow', 'https://app.test', 'Save',
    '--verify-create', ...args]);
  assert.equal(parse('/cards', '--data', 'card=Pack').verifyCreate, '/cards');
  assert.throws(() => parse('/cards'), /--data/);
  for (const path of ['//other.test', '/\\other.test', 'https://app.test', '/cards?card=Pack']) {
    assert.throws(() => parse(path, '--data', 'card=Pack'), /--verify-create/);
  }
});
