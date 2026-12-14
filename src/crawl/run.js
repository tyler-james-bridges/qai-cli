const { parseCrawlArgs, parseCrawlUrl } = require('./args');
const { batchScrape, crawlSeed, createClient, mapUrls } = require('./client');
const { runChecks } = require('./checks');
const { CrawlInputError, CrawlRuntimeError } = require('./errors');
const { collectLinks, extractSignals } = require('./extract');
const { probeUrls } = require('./probe');
const { exitCodeFor, jsonPathFor, renderMarkdown, summaryLine, writeOutputs } = require('./report');
const { redactText } = require('./redact');
const { isSelected, normalizeUrl, selectUrls } = require('./urls');

function requireKey() {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key || !key.trim()) {
    throw new CrawlInputError(
      'FIRECRAWL_API_KEY is not set. Create a key at https://www.firecrawl.dev/app/api-keys, export FIRECRAWL_API_KEY, and run qai crawl again.',
    );
  }
  return key.trim();
}

function pageUrlOf(doc, fallback) {
  const metadata = (doc && doc.metadata) || {};
  return metadata.sourceURL || metadata.url || fallback || '';
}

function documentsToPages(documents, requested, seed, options) {
  const pages = [];
  const seen = new Set();
  documents.forEach((doc, index) => {
    const rawUrl = pageUrlOf(doc, requested[index] || seed);
    if (!rawUrl || !isSelected(seed, rawUrl, options)) return;
    let url;
    try {
      url = normalizeUrl(rawUrl);
    } catch {
      return;
    }
    if (seen.has(url)) return;
    seen.add(url);
    const metadata = doc.metadata || {};
    const signals = extractSignals(doc.html || '', doc.markdown || '', metadata);
    pages.push({
      url,
      html: doc.html || '',
      status: Number.isInteger(metadata.statusCode) ? metadata.statusCode : null,
      redirectCount: 0,
      responseTimeMs: null,
      pageWeightBytes: doc.html ? Buffer.byteLength(doc.html) : null,
      robotsHeader: '',
      links: collectLinks({
        html: doc.html || '',
        docLinks: doc.links || [],
        pageUrl: url,
        seedUrl: seed,
      }),
      ...signals,
    });
  });
  return pages.slice(0, options.limit);
}

async function attachProbes(pages, options) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const pageProbes = await probeUrls(
    pages.map((page) => page.url),
    { method: 'GET', fetchImpl, concurrency: 4 },
  );
  for (const page of pages) {
    const probe = pageProbes.get(page.url);
    if (!probe) continue;
    if (probe.status != null) page.status = probe.status;
    page.redirectCount = probe.redirectCount || 0;
    page.responseTimeMs = probe.responseTimeMs;
    if (probe.contentLength != null) page.pageWeightBytes = probe.contentLength;
    if (probe.robotsHeader) {
      page.robots = [page.robots, probe.robotsHeader].filter(Boolean).join(', ');
    }
  }

  const linkUrls = [];
  for (const page of pages) {
    for (const link of page.links) {
      if (!link.internal && !options.checkExternal) continue;
      linkUrls.push(link.url);
    }
  }
  const linkProbes = await probeUrls(linkUrls, {
    method: 'HEAD',
    fallbackGet: true,
    fetchImpl,
    concurrency: 8,
  });
  for (const page of pages) {
    page.links = page.links.map((link) => {
      if (!link.internal && !options.checkExternal) return link;
      const probe = linkProbes.get(link.url);
      return {
        ...link,
        status: probe ? probe.status : null,
        error: probe ? probe.error : 'not probed',
      };
    });
  }
  return pages;
}

function publicPage(page) {
  return {
    url: page.url,
    status: page.status,
    redirectCount: page.redirectCount,
    title: page.title,
    description: page.description,
    h1s: page.h1s,
    lang: page.lang,
    robots: page.robots,
    canonical: page.canonical,
    textLength: (page.text || '').length,
    responseTimeMs: page.responseTimeMs,
    pageWeightBytes: page.pageWeightBytes,
    links: (page.links || []).map((link) => ({
      url: link.url,
      internal: link.internal,
      status: link.status == null ? null : link.status,
    })),
  };
}

async function loadDocuments(client, seed, options, secrets) {
  const discovered = await mapUrls(client, seed, options.limit, secrets);
  if (discovered.length === 0) {
    const documents = await crawlSeed(client, seed, options, secrets);
    if (documents.length === 0) {
      throw new CrawlRuntimeError(
        `Firecrawl returned no pages for ${seed}. Confirm the URL is public and retry.`,
      );
    }
    return {
      documents,
      requested: documents.map((doc) => pageUrlOf(doc, seed)),
    };
  }
  const urls = selectUrls(seed, discovered, options);
  if (urls.length === 0) {
    throw new CrawlInputError(
      'No URLs matched --include, --exclude, and --max-depth. Relax the filters and retry.',
    );
  }
  const documents = await batchScrape(client, urls, secrets);
  if (documents.length === 0) {
    throw new CrawlRuntimeError(
      `Firecrawl batch scrape returned no pages for ${seed}. Confirm the URL is public and retry.`,
    );
  }
  return { documents, requested: urls };
}

async function crawl(options) {
  const started = Date.now();
  const seedUrl = parseCrawlUrl(options.url);
  const seed = seedUrl.toString();
  const apiKey = requireKey();
  const secrets = [apiKey];
  const client = options.client || createClient(apiKey, process.env.FIRECRAWL_API_URL);
  const loaded = await loadDocuments(client, seed, options, secrets);
  const pages = await attachProbes(
    documentsToPages(loaded.documents, loaded.requested, seed, options),
    options,
  );
  if (pages.length === 0) {
    throw new CrawlRuntimeError(
      `No crawled pages matched the filters for ${seed}. ` +
        'Relax --include, --exclude, or --max-depth and retry.',
    );
  }
  const findings = runChecks(pages, options);
  const counted = exitCodeFor(findings, options.failOn);
  const reportPath = options.reportPath;
  const report = {
    url: seed,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    pages: pages.map(publicPage),
    findings,
    errors: counted.errors,
    warnings: counted.warnings,
    failOn: options.failOn,
    exitCode: counted.exitCode,
    reportPath,
    jsonPath: jsonPathFor(reportPath),
  };
  const markdown = renderMarkdown(report);
  writeOutputs(report, markdown, secrets);
  return { report, markdown: redactText(markdown, secrets), exitCode: counted.exitCode };
}

async function runCrawl(argv = process.argv) {
  try {
    const options = parseCrawlArgs(argv);
    if (!options.json) console.error(`qai crawl: auditing ${options.url}`);
    const result = await crawl(options);
    if (options.json) {
      process.stdout.write(redactText(JSON.stringify(result.report, null, 2) + '\n', [
        process.env.FIRECRAWL_API_KEY,
      ]));
    } else {
      process.stdout.write(`${summaryLine(result.report)}\nReport: ${result.report.reportPath}\n`);
    }
    process.exitCode = result.exitCode;
  } catch (error) {
    const known = error instanceof CrawlInputError || error instanceof CrawlRuntimeError;
    const prefix = error instanceof CrawlInputError ? 'Input error' : 'Crawl error';
    const message = redactText(error && error.message ? error.message : 'qai crawl failed.', [
      process.env.FIRECRAWL_API_KEY,
    ]);
    console.error(`${known ? prefix : 'Crawl error'}: ${message}`);
    if (!known && process.env.DEBUG) console.error(error.stack);
    process.exitCode = 2;
  }
}

module.exports = {
  crawl,
  runCrawl,
};
