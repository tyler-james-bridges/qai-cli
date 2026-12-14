const { Firecrawl } = require('@mendable/firecrawl-js');
const { CrawlRuntimeError } = require('./errors');
const { redactText } = require('./redact');

const SCRAPE_FORMATS = ['markdown', 'html', 'links'];

function createClient(apiKey, apiUrl) {
  const options = { apiKey };
  if (apiUrl) options.apiUrl = apiUrl.replace(/\/$/, '');
  return new Firecrawl(options);
}

function failureDetail(error, secrets) {
  const status = error && (error.status || (error.response && error.response.status));
  const message = (error && error.message) || 'unknown error';
  const detail = status ? `HTTP ${status}: ${message}` : message;
  return redactText(detail, secrets);
}

function firecrawlMessage(action, error, secrets) {
  const status = error && error.status;
  if (status === 401 || status === 403) {
    return (
      `Firecrawl rejected the API key (HTTP ${status}) during ${action}. ` +
      'Confirm FIRECRAWL_API_KEY is active, then retry.'
    );
  }
  return (
    `Firecrawl ${action} failed (${failureDetail(error, secrets)}). ` +
    'Check https://status.firecrawl.dev and retry.'
  );
}

function assertJob(job, label) {
  if (!job || job.status === 'failed' || job.status === 'cancelled') {
    throw new CrawlRuntimeError(
      `Firecrawl ${label} ${job && job.status ? job.status : 'returned no job'}. ` +
        'Check https://status.firecrawl.dev and retry.',
    );
  }
  return job.data || [];
}

async function mapUrls(client, seed, limit, secrets) {
  try {
    const result = await client.map(seed, {
      limit,
      sitemap: 'include',
      timeout: 60000,
    });
    return (result && result.links ? result.links : [])
      .map((link) => (typeof link === 'string' ? link : link && link.url))
      .filter(Boolean);
  } catch (error) {
    throw new CrawlRuntimeError(firecrawlMessage('map', error, secrets));
  }
}

async function batchScrape(client, urls, secrets) {
  try {
    const job = await client.batchScrape(urls, {
      options: { formats: SCRAPE_FORMATS },
      pollInterval: 1,
      timeout: 180,
    });
    return assertJob(job, 'batch scrape');
  } catch (error) {
    if (error instanceof CrawlRuntimeError) throw error;
    throw new CrawlRuntimeError(firecrawlMessage('batch scrape', error, secrets));
  }
}

async function crawlSeed(client, seed, options, secrets) {
  const request = {
    limit: options.limit,
    sitemap: 'include',
    scrapeOptions: { formats: SCRAPE_FORMATS },
    pollInterval: 1,
    timeout: 180,
  };
  if (options.maxDepth != null) request.maxDiscoveryDepth = options.maxDepth;
  try {
    const job = await client.crawl(seed, request);
    return assertJob(job, 'crawl');
  } catch (error) {
    if (error instanceof CrawlRuntimeError) throw error;
    throw new CrawlRuntimeError(firecrawlMessage('crawl', error, secrets));
  }
}

module.exports = {
  SCRAPE_FORMATS,
  batchScrape,
  crawlSeed,
  createClient,
  mapUrls,
};
