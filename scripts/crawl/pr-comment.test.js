const assert = require('node:assert/strict');
const http = require('http');
const test = require('node:test');
const { MARKER, upsertComment } = require('../../src/crawl/pr-comment');

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

test('posts a sticky comment and then edits it', async () => {
  const comments = [];
  let sawToken = false;
  const server = http.createServer((req, res) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ') && header.length > 'Bearer '.length) sawToken = true;
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const payload = body ? JSON.parse(body) : {};
      if (req.method === 'GET' && req.url.startsWith('/repos/acme/qai/issues/7/comments')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(comments));
        return;
      }
      if (req.method === 'POST' && req.url === '/repos/acme/qai/issues/7/comments') {
        const comment = { id: 11, body: payload.body };
        comments.push(comment);
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(comment));
        return;
      }
      if (req.method === 'PATCH' && req.url === '/repos/acme/qai/issues/comments/11') {
        comments[0].body = payload.body;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(comments[0]));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  const port = await listen(server);
  try {
    const token = 'ghs-test-token-not-real';
    const created = await upsertComment({
      token,
      repo: 'acme/qai',
      pr: '7',
      markdown: 'first report',
      apiBase: `http://127.0.0.1:${port}`,
    });
    const updated = await upsertComment({
      token,
      repo: 'acme/qai',
      pr: '7',
      markdown: 'second report',
      apiBase: `http://127.0.0.1:${port}`,
    });
    assert.equal(created.created, true);
    assert.equal(updated.created, false);
    assert.equal(updated.id, 11);
    assert.equal(comments.length, 1);
    assert.match(comments[0].body, /second report/);
    assert.ok(comments[0].body.startsWith(MARKER));
    assert.equal(JSON.stringify(comments).includes(token), false);
    assert.equal(sawToken, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
