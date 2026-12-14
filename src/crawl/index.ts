import { appendFile, writeFile } from 'node:fs/promises';
import { fetchPages } from './firecrawl';
import { linkStatuses } from './links';
import { CrawlError, parseOptions } from './options';
import { audit, exitCode, json, markdown, summary } from './report';

const {
  redactString,
}: { redactString: (s: string) => string } = require('../../src/verify/redact');

export async function runCrawl(args: string[]) {
  const start = Date.now();
  let deadline;
  try {
    const options = parseOptions(args);
    const key = process.env.FIRECRAWL_API_KEY?.trim();
    if (!key) throw new CrawlError('Set FIRECRAWL_API_KEY in the environment and retry.');
    // The SDK only supports per-request timeouts. Bound the entire CLI, including polling.
    deadline = setTimeout(() => {
      console.error('qai crawl: timed out. Increase --timeout or reduce --limit.');
      process.exit(2);
    }, options.timeoutMs);

    const pages = await fetchPages(options, key);
    const statuses = await linkStatuses(pages, options.url, options.checkExternal);
    const { budgetMs, checkExternal } = options;
    const result = audit(pages, { statuses, budgetMs, checkExternal }, Date.now() - start);
    const clean = (value: string) => redactString(value.replaceAll(key, '[REDACTED]'));
    const report = clean(markdown(result));
    try {
      await writeFile(options.report, report);
      await writeFile(options.json, json(result, clean));
      if (process.env.GITHUB_STEP_SUMMARY)
        await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
    } catch {
      throw new CrawlError(
        'Cannot write report. Check --report, --json and step summary permissions.',
      );
    }
    process.stdout.write(summary(result) + '\n');
    process.exitCode = exitCode(result, options.failOn);
  } catch (error) {
    const message =
      error instanceof CrawlError
        ? error.message
        : 'Check the URL and flags with qai help, then retry.';
    console.error(`qai crawl: ${message}`);
    process.exitCode = 2;
  } finally {
    clearTimeout(deadline);
  }
}
