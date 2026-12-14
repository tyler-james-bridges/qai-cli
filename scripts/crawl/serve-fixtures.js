#!/usr/bin/env node

const http = require('http');
const fs = require('fs');
const path = require('path');

const FIXTURES = path.join(__dirname, 'fixtures');
const PAD_PATHS = new Set(['/p1', '/p2', '/p3']);

function readFixture(kind, name, origin, secret) {
  const file = path.join(FIXTURES, kind, `${name}.html`);
  return fs
    .readFileSync(file, 'utf8')
    .replaceAll('{{ORIGIN}}', origin)
    .replaceAll('{{SECRET}}', secret || '');
}

function htmlResponse(req, res, status, html, extraHeaders) {
  const body = Buffer.from(html);
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    ...extraHeaders,
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, {
    location,
    'content-length': 0,
  });
  res.end();
}

function createSite(kind, secret) {
  const stats = { hits: [], maxInFlight: 0, inFlight: 0 };
  const server = http.createServer((req, res) => {
    stats.inFlight += 1;
    stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    stats.hits.push({ method: req.method, url: pathname });
    res.on('finish', () => {
      stats.inFlight -= 1;
    });
    void route(kind, secret, req, res, pathname).catch((error) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end(error.message);
      }
    });
  });
  return { server, stats };
}

async function route(kind, secret, req, res, pathname) {
  const origin = `http://${req.headers.host}`;
  if (kind === 'broken' && PAD_PATHS.has(pathname)) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    htmlResponse(req, res, 200, '<!doctype html><title>pad</title><p>pad page for concurrency</p>');
    return;
  }
  if (kind === 'broken' && pathname === '/go') {
    redirect(res, '/a');
    return;
  }
  if (kind === 'broken' && pathname === '/a') {
    redirect(res, '/b');
    return;
  }
  if (kind === 'broken' && pathname === '/b') {
    redirect(res, '/c');
    return;
  }

  const page = pageFor(kind, pathname);
  if (!page) {
    htmlResponse(req, res, 404, '<!doctype html><title>Not found</title><p>Missing fixture.</p>');
    return;
  }
  htmlResponse(req, res, page.status, readFixture(kind, page.name, origin, secret));
}

function pageFor(kind, pathname) {
  if (kind === 'broken') {
    if (pathname === '/') return { name: 'index', status: 200 };
    if (pathname === '/empty') return { name: 'empty', status: 200 };
    if (pathname === '/missing') return { name: 'missing', status: 404 };
    if (pathname === '/c') return { name: 'landed', status: 200 };
    return null;
  }
  if (pathname === '/') return { name: 'index', status: 200 };
  if (pathname === '/about') return { name: 'about', status: 200 };
  if (pathname === '/crawl-fallback') return { name: 'fallback', status: 200 };
  if (pathname === '/firecrawl-down') return { name: 'index', status: 200 };
  return null;
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(json),
  });
  res.end(json);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function noteAuth(req, stats) {
  const header = req.headers.authorization || '';
  const scheme = header.split(' ')[0] || '';
  stats.authScheme = scheme;
  stats.authPresent = header.length > scheme.length + 1;
}

function linksFor(target, brokenOrigin, cleanOrigin) {
  const url = new URL(target);
  if (url.pathname === '/firecrawl-down') return { fail: true };
  if (url.pathname === '/crawl-fallback') return { links: [] };
  if (url.pathname === '/go') return { links: [new URL('/go', url.origin).toString()] };
  if (url.origin === brokenOrigin) {
    return {
      links: ['/', '/empty', '/missing', '/go'].map((item) => new URL(item, url.origin).toString()),
    };
  }
  if (url.origin === cleanOrigin) {
    return {
      links: ['/', '/about'].map((item) => new URL(item, url.origin).toString()),
    };
  }
  return { links: [] };
}

async function fetchPage(target) {
  let current = target;
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(current, { redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.arrayBuffer().catch(() => {});
      if (!location) return { html: '', status: response.status, finalUrl: current };
      current = new URL(location, current).toString();
      continue;
    }
    return {
      html: await response.text(),
      status: response.status,
      finalUrl: current,
    };
  }
  return { html: '', status: 310, finalUrl: current };
}

function hrefs(html, base) {
  const links = [];
  const re = /\shref\s*=\s*"([^"]+)"/gi;
  let match = re.exec(html);
  while (match) {
    try {
      links.push(new URL(match[1], base).toString());
    } catch {
      // Ignore unresolvable fixture links.
    }
    match = re.exec(html);
  }
  return links;
}

async function documentFor(target) {
  const page = await fetchPage(target);
  const text = page.html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    markdown: text,
    html: page.html,
    links: hrefs(page.html, page.finalUrl),
    metadata: {
      sourceURL: target,
      url: page.finalUrl,
      statusCode: page.status,
    },
  };
}

function createApi(brokenOrigin, cleanOrigin) {
  const stats = { hits: [], authScheme: '', authPresent: false };
  const jobs = new Map();
  let seq = 0;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    stats.hits.push(`${req.method} ${pathname}`);
    noteAuth(req, stats);
    const ctx = {
      brokenOrigin,
      cleanOrigin,
      jobs,
      nextId: () => `job-${(seq += 1)}`,
    };
    void handleApi(req, res, pathname, ctx).catch((error) => {
      if (!res.headersSent) sendJson(res, 500, { success: false, error: error.message });
    });
  });
  return { server, stats };
}

async function handleApi(req, res, pathname, ctx) {
  if (req.method === 'GET' && pathname === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (req.method === 'POST' && pathname === '/v2/map') {
    const body = await readBody(req);
    const mapped = linksFor(body.url, ctx.brokenOrigin, ctx.cleanOrigin);
    if (mapped.fail) {
      sendJson(res, 500, { success: false, error: 'upstream unavailable' });
      return;
    }
    sendJson(res, 200, {
      success: true,
      links: mapped.links.map((url) => ({ url })),
    });
    return;
  }
  if (req.method === 'POST' && (pathname === '/v2/batch/scrape' || pathname === '/v2/crawl')) {
    const body = await readBody(req);
    const id = ctx.nextId();
    const urls = pathname === '/v2/crawl' ? [body.url] : body.urls || [];
    ctx.jobs.set(id, urls);
    sendJson(res, 200, {
      success: true,
      id,
      url: `http://${req.headers.host}${pathname}/${id}`,
    });
    return;
  }
  const batchMatch = pathname.match(/^\/v2\/batch\/scrape\/([^/]+)$/);
  const crawlMatch = pathname.match(/^\/v2\/crawl\/([^/]+)$/);
  const jobId = (batchMatch || crawlMatch || [])[1];
  if (req.method === 'GET' && jobId) {
    const urls = ctx.jobs.get(jobId) || [];
    const data = [];
    for (const url of urls) data.push(await documentFor(url));
    sendJson(res, 200, {
      success: true,
      status: 'completed',
      completed: data.length,
      total: data.length,
      next: null,
      data,
    });
    return;
  }
  sendJson(res, 404, { success: false, error: `No fixture route for ${pathname}` });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

async function startFixtures(options = {}) {
  const broken = createSite('broken', options.injectSecret || '');
  const clean = createSite('clean', '');
  const brokenPort = await listen(broken.server, options.brokenPort || 0);
  const cleanPort = await listen(clean.server, options.cleanPort || 0);
  const brokenOrigin = `http://127.0.0.1:${brokenPort}`;
  const cleanOrigin = `http://127.0.0.1:${cleanPort}`;
  const api = createApi(brokenOrigin, cleanOrigin);
  const apiPort = await listen(api.server, options.apiPort || 0);
  return {
    brokenOrigin,
    cleanOrigin,
    apiUrl: `http://127.0.0.1:${apiPort}`,
    broken: broken.stats,
    clean: clean.stats,
    api: api.stats,
    close: () => Promise.all([close(broken.server), close(clean.server), close(api.server)]),
  };
}

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1];
}

async function main() {
  const fixtures = await startFixtures({
    brokenPort: Number(option('--site-broken', '8765')),
    cleanPort: Number(option('--site-clean', '8766')),
    apiPort: Number(option('--api', '8877')),
  });
  process.stdout.write(`BROKEN_URL=${fixtures.brokenOrigin}/\n`);
  process.stdout.write(`CLEAN_URL=${fixtures.cleanOrigin}/\n`);
  process.stdout.write(`FIRECRAWL_API_URL=${fixtures.apiUrl}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {
  startFixtures,
};
