import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Firecrawl, SdkError } from '@mendable/firecrawl-js';
import { CrawlError, httpUrl, Options } from './options';
import { toPage } from './page';
import type { Page } from './types';

function invalidResponse(field: string): never {
  throw new CrawlError(`Invalid Firecrawl ${field}. Check Firecrawl service status and retry.`);
}

// Never propagate SDK errors: their details can contain request headers or response bodies.
async function request<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      const status = error instanceof SdkError ? error.status : undefined;
      if (status === 401 || status === 403) {
        throw new CrawlError('Firecrawl denied access. Check FIRECRAWL_API_KEY and permissions.');
      }
      if (status === 402) throw new CrawlError('Check your Firecrawl credit balance and plan.');
      if (attempt < 2 && (!status || status === 429 || status >= 500)) {
        await delay(1000 * 2 ** attempt);
        continue;
      }
      if (status === 429) throw new CrawlError('Firecrawl rate limited this run. Retry later.');
      const code = status ? ` (HTTP ${status})` : '';
      throw new CrawlError(
        `Firecrawl request failed${code}. Check the URL and service status, then retry.`,
      );
    }
  }
}

function select(links: string[], { url, include, exclude, maxDepth, limit }: Options) {
  const urls = new Set<string>();
  for (const raw of [url.href, ...links]) {
    const link = httpUrl(raw, url.href);
    if (!link || link.origin !== url.origin) continue;
    const path = link.pathname;
    if (path.split('/').filter(Boolean).length > maxDepth) continue;
    if ((include && !include(path)) || exclude?.(path)) continue;
    urls.add(link.href);
    if (urls.size === limit) break;
  }
  if (!urls.size) throw new CrawlError('No matching pages. Widen the path filters or --max-depth.');
  return [...urls];
}

export async function fetchPages(options: Options, apiKey: string) {
  const client = new Firecrawl({ apiKey, maxRetries: 1, timeoutMs: options.timeoutMs });
  const seed = options.url.href;
  const map = await request(() => client.map(seed, { includeSubdomains: false }));
  const urls = select(
    map.links.map((link) => link.url),
    options,
  );
  const idempotencyKey = randomUUID();
  const { id } = await request(() =>
    client.startBatchScrape(urls, {
      idempotencyKey,
      options: {
        // Cleaned HTML can omit the document head and lang attribute.
        formats: ['markdown', 'html', 'links', 'rawHtml'],
        onlyMainContent: false,
        maxAge: 0,
      },
    }),
  );
  if (typeof id !== 'string' || !id.trim()) invalidResponse('batch ID');

  for (;;) {
    const job = await request(() => client.getBatchScrapeStatus(id));
    if (job.status === 'scraping') {
      await delay(2000);
      continue;
    }
    if (job.status !== 'completed') {
      throw new CrawlError(
        'Firecrawl batch did not complete. Check Firecrawl and retry with a smaller --limit.',
      );
    }
    // A batch may be out of order or omit failed targets. Preserve discovery order and gaps.
    if (!Array.isArray(job.data)) invalidResponse('batch data');
    const byUrl = new Map<string, Page>();
    for (const doc of job.data) {
      const meta = doc?.metadata;
      const source = httpUrl(meta?.sourceURL ?? meta?.url, seed);
      if (!source) invalidResponse('document URL');
      const status = meta?.statusCode;
      if (
        status !== undefined &&
        status !== 0 &&
        (!Number.isInteger(status) || status < 100 || status > 599)
      ) {
        invalidResponse('document status');
      }
      const page = toPage(source.href, doc, options.requiredLink);
      const prior = byUrl.get(source.href);
      if (prior && !isDeepStrictEqual(prior, page)) {
        throw new CrawlError('Firecrawl returned conflicting results for a URL. Retry the audit.');
      }
      byUrl.set(source.href, page);
    }
    return urls.map((url) => byUrl.get(url) ?? toPage(url));
  }
}
