const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const { chromium } = require('playwright');
const { analyzeWithAI, capturePageData } = require('../src/analyze');
const BaseProvider = require('../src/providers/base');

const SITE = 'https://example.test';

function fakeRequest(url, { status, navigation = false, inFlight = false } = {}) {
  const request = {
    url: () => SITE + url,
    method: () => 'GET',
    failure: () => null,
    isNavigationRequest: () => navigation,
    frame: () => 'main',
    response: () => (inFlight ? new Promise(() => {}) : Promise.resolve(response)),
  };
  const response = status
    ? { url: request.url, status: () => status, statusText: () => 'Text', request: () => request }
    : null;
  return request;
}

/** A page that finished loading before capturePageData was called. */
function loadedPage(overrides = {}) {
  return {
    on() {},
    off() {},
    mainFrame: () => 'main',
    url: () => SITE + '/',
    title: async () => 'Example',
    viewportSize: () => null,
    evaluate: async () => 'Headings: None',
    locator: () => ({ ariaSnapshot: async () => '- heading "Hello"' }),
    consoleMessages: async () => [
      { type: () => 'error', text: () => 'load error' },
      { type: () => 'log', text: () => 'fine' },
    ],
    requests: async () => [
      fakeRequest('/old', { status: 200, navigation: true }),
      fakeRequest('/old-missing.png', { status: 404 }),
      fakeRequest('/', { status: 200, navigation: true }),
      fakeRequest('/missing.png', { status: 404 }),
      fakeRequest('/refused.png'),
      fakeRequest('/stream', { inFlight: true }),
    ],
    ...overrides,
  };
}

test('reports console and network errors from before the call, for the current page', async () => {
  const data = await capturePageData(loadedPage(), []);
  assert.deepEqual(data.consoleErrors, ['load error']);
  assert.deepEqual(
    data.networkErrors.map(({ url, status, failure }) => [url, status || failure]),
    [
      [`${SITE}/missing.png`, 404],
      [`${SITE}/refused.png`, 'Unknown error'],
    ],
  );
});

test('says so when Playwright cannot report earlier errors', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  await capturePageData(loadedPage({ consoleMessages: undefined, requests: undefined }), []);
  assert.match(warn.mock.calls[0].arguments[0], /Errors from before this call are not included/);
});

test('captures the accessibility tree on new and old Playwright versions', async () => {
  assert.equal((await capturePageData(loadedPage(), [])).ariaSnapshot, '- heading "Hello"');
  const accessibility = { snapshot: async () => ({ role: 'WebArea' }) };
  const old = await capturePageData(loadedPage({ accessibility }), []);
  assert.deepEqual(JSON.parse(old.ariaSnapshot), { role: 'WebArea' });
});

test('the prompt never prints undefined for a network error', () => {
  const prompt = new BaseProvider('key').buildPrompt(
    {
      pageUrl: SITE,
      pageTitle: 'Example',
      consoleErrors: [],
      screenshots: [],
      networkErrors: [
        { url: '/a', failure: 'net::ERR_CONNECTION_REFUSED' },
        { url: '/b', status: 404, statusText: 'Not Found' },
        { url: '/c', status: 500, statusText: '' },
      ],
    },
    {},
  );
  assert.match(prompt, /- \/a: net::ERR_CONNECTION_REFUSED\n- \/b: 404 Not Found\n- \/c: 500\n/);
  assert.doesNotMatch(prompt, /undefined/);
});

test('sees load-time evidence in a real browser', async () => {
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.statusCode = request.url === '/' ? 200 : 404;
    response.end(
      '<h1>Hello</h1><img src="/missing.png"><script>console.error("load error")</script>',
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(url);
    const data = await capturePageData(page, ['mobile']);
    assert.ok(data.consoleErrors.includes('load error'));
    const missing = data.networkErrors.filter((error) => error.url === `${url}missing.png`);
    assert.deepEqual(missing.map((error) => error.status), [404]);
    assert.match(data.ariaSnapshot, /heading "Hello"/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('the provider option is honoured without an apiKey', async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  process.env = { ANTHROPIC_API_KEY: 'a' };
  await assert.rejects(
    analyzeWithAI(loadedPage(), { provider: 'gemini' }),
    /No API key provided for gemini/,
  );
});
