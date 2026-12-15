// Hosted Firecrawl cannot reach the runner. Serve a tiny site and a loopback v2 adapter.
const { createServer } = require('node:http');
const origin = 'http://127.0.0.1:4173';
const pages = {
  '/clean': `<html lang="en"><head><title>Home</title><meta name="description" content="Welcome">
    <link rel="canonical" href="/clean"></head><body><h1>Welcome</h1>
    <p>${'This is a complete page with useful information. '.repeat(6)}</p></body></html>`,
  '/broken': '<html><body><a href="/missing">Dead link</a></body></html>',
};

createServer(async (req, res) => {
  if (!req.url.startsWith('/v2/')) {
    res.writeHead(pages[req.url] ? 200 : 404, { 'Content-Type': 'text/html' });
    return res.end(pages[req.url] ?? 'Not found');
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const json = (data) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, ...data }));
  };
  if (req.url === '/v2/map') return json({ links: [{ url: JSON.parse(raw).url }] });
  if (req.url === '/v2/batch/scrape') {
    const [url] = JSON.parse(raw).urls;
    return json({ id: new URL(url).pathname.slice(1) });
  }
  const path = '/' + req.url.split('/').pop();
  if (!Object.hasOwn(pages, path)) return res.writeHead(404).end();
  const response = await fetch(origin + path);
  const html = await response.text();
  const links = [...html.matchAll(/<a href="([^"]+)"/g)].map((match) => origin + match[1]);
  const metadata = { statusCode: response.status, sourceURL: response.url };
  const markdown = html.replace(/<[^>]*>/g, '');
  json({
    status: 'completed',
    total: 1,
    completed: 1,
    data: [{ metadata, html, markdown, links }],
  });
}).listen(4173, '127.0.0.1');
