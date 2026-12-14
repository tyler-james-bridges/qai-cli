const DEFAULT_TIMEOUT_MS = 10000;
const LINK_CONCURRENCY = 8;
const MAX_REDIRECTS = 6;

async function mapPool(items, limit, worker) {
  if (items.length === 0) return [];
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  const workers = Math.min(Math.max(limit, 1), items.length);
  await Promise.all(Array.from({ length: workers }, () => run()));
  return results;
}

async function readHeaders(response) {
  const lengthHeader = response.headers.get('content-length');
  const parsed = lengthHeader ? Number.parseInt(lengthHeader, 10) : NaN;
  if (response.body && typeof response.body.cancel === 'function') {
    try {
      await response.body.cancel();
    } catch {
      // The status and headers are enough for a HEAD or redirect hop.
    }
  }
  return {
    status: response.status,
    location: response.headers.get('location'),
    contentLength: Number.isFinite(parsed) ? parsed : null,
    robotsHeader: response.headers.get('x-robots-tag') || '',
  };
}

async function requestOnce(url, method, fetchImpl, timeoutMs) {
  const response = await fetchImpl(url, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'text/html, */*;q=0.5',
      'user-agent': 'qai-cli',
    },
  });
  return readHeaders(response);
}

function failureMessage(error, timeoutMs) {
  if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return `timed out after ${timeoutMs}ms`;
  }
  return error && error.message ? error.message : 'request failed';
}

async function follow(url, method, fetchImpl, timeoutMs) {
  const started = Date.now();
  const chain = [url];
  let status = null;
  let contentLength = null;
  let robotsHeader = '';
  try {
    let current = url;
    for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
      const result = await requestOnce(current, method, fetchImpl, timeoutMs);
      status = result.status;
      if (result.contentLength != null) contentLength = result.contentLength;
      if (result.robotsHeader) robotsHeader = result.robotsHeader;
      const redirect = status >= 300 && status < 400 && result.location;
      if (!redirect) break;
      let next;
      try {
        next = new URL(result.location, current).toString();
      } catch {
        break;
      }
      if (chain.includes(next)) break;
      chain.push(next);
      current = next;
    }
    return {
      url,
      finalUrl: chain[chain.length - 1],
      status,
      redirectCount: Math.max(chain.length - 1, 0),
      contentLength,
      robotsHeader,
      responseTimeMs: Date.now() - started,
      error: null,
    };
  } catch (error) {
    return {
      url,
      finalUrl: url,
      status: null,
      redirectCount: 0,
      contentLength: null,
      robotsHeader: '',
      responseTimeMs: null,
      error: failureMessage(error, timeoutMs),
    };
  }
}

async function probeUrl(url, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const method = options.method || 'GET';
  const result = await follow(url, method, fetchImpl, timeoutMs);
  const retry =
    options.fallbackGet &&
    method === 'HEAD' &&
    (result.status === 405 || result.status === 501);
  if (!retry) return result;
  return follow(url, 'GET', fetchImpl, timeoutMs);
}

async function probeUrls(urls, options = {}) {
  const unique = [...new Set(urls)];
  const probed = await mapPool(unique, options.concurrency || LINK_CONCURRENCY, (url) =>
    probeUrl(url, options),
  );
  return new Map(unique.map((url, index) => [url, probed[index]]));
}

module.exports = {
  LINK_CONCURRENCY,
  mapPool,
  probeUrl,
  probeUrls,
};
