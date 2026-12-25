const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const test = require('node:test');
const { crawlSite } = require('../src/generate');

test('generate crawls each document once and keeps client-side routes', async (t) => {
  const anchors = Array.from({ length: 12 }, (_, i) => `<a href="#s${i}">Section ${i}</a>`);
  const home = `${anchors.join('')}<a href="/about#team">About</a><a href="/app#/cart">Cart</a>`;
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(req.url === '/' ? home : '<h1>Page</h1>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;

  const { pages } = await crawlSite(origin);
  assert.deepEqual(
    pages.map((page) => page.url.slice(origin.length)),
    ['/', '/about', '/app#/cart'],
  );
});
