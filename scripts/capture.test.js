const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { capturePage } = require('../src/capture');

test('a page that keeps a request open is still captured', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/poll') return;
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>Live</title><h1>Dashboard</h1><script>fetch("/poll")</script>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const screenshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-capture-'));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(screenshotDir, { recursive: true, force: true });
  });

  const url = `http://127.0.0.1:${server.address().port}/`;
  const capture = await capturePage(url, { timeout: 20000, screenshotDir });
  assert.equal(capture.pageTitle, 'Live');
  assert.deepEqual(
    capture.screenshots.map((shot) => shot.viewport),
    ['desktop', 'mobile'],
  );
});
