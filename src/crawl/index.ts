import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { compareBaseline, parseBaseline } from './baseline';
import { fetchPages } from './firecrawl';
import { html } from './html';
import { linkStatuses } from './links';
import { CrawlError, parseOptions } from './options';
import { reportRedactor } from './redact';
import { audit, changes, exitCode, json, markdown, summary } from './report';
import { terminal } from './terminal';
import { comparisonKey, maskedRoutes, urlProof, verifyRoutes } from './url-proof';
import type { CrawlResult } from './types';

async function loadBaseline(path: string, compareKey?: Buffer) {
  const raw = await readFile(path, 'utf8').catch(() => {
    throw new CrawlError('Cannot read --baseline. Check the path to your earlier qai-crawl.json.');
  });
  return parseBaseline(raw, compareKey);
}

export async function runCrawl(args: string[]) {
  const start = Date.now();
  let deadline;
  try {
    const options = parseOptions(args);
    const key = process.env.FIRECRAWL_API_KEY?.trim();
    if (!key) throw new CrawlError('Set FIRECRAWL_API_KEY in the environment and retry.');
    const privateKey = process.env.QAI_COMPARISON_KEY;
    const compareKey = comparisonKey(privateKey, key);
    const scrub = reportRedactor(key);
    const clean = (s: string, field?: string) =>
      scrub(privateKey ? s.replaceAll(privateKey, '[REDACTED]') : s, field);
    const { requiredLink } = options;
    if (requiredLink && clean(requiredLink.href) !== requiredLink.href) {
      throw new CrawlError('Use a public, unredacted path for --require-link.');
    }
    const baseline = options.baseline
      ? await loadBaseline(options.baseline, compareKey)
      : undefined;
    // The SDK only supports per-request timeouts. Bound the entire CLI, including polling.
    deadline = setTimeout(() => {
      console.error('qai crawl: timed out. Increase --timeout or reduce --limit.');
      process.exit(2);
    }, options.timeoutMs);

    const pages = await fetchPages(options, key);
    const statuses = await linkStatuses(pages, options.url, options.checkExternal, requiredLink);
    const { budgetMs, checkExternal } = options;
    const result = audit(pages, { statuses, budgetMs, checkExternal }, Date.now() - start);
    // Compare the same redacted representation that a previous run wrote to disk.
    const published: CrawlResult = JSON.parse(json(result, clean));
    const routes = compareKey && maskedRoutes(pages, clean);
    const proof = compareKey && routes?.size ? urlProof(compareKey, routes, published) : undefined;
    if (baseline) {
      const matches =
        compareKey &&
        routes &&
        baseline.urlProof &&
        verifyRoutes(compareKey, routes, baseline.urlProof);
      const head = requiredLink && statuses.get(requiredLink.href);
      const delta = compareBaseline(
        published,
        baseline,
        options.requireCoverage,
        matches,
        requiredLink && {
          target: requiredLink,
          head: head === undefined ? 'not requested' : head,
        },
      );
      // A baseline can come from another workflow. Treat even its resolved URLs as untrusted.
      delta.resolved = delta.resolved.map((f) => {
        const safe = { ...f, url: clean(f.url), message: clean(f.message) };
        if (safe.check === 'broken-links') safe.target = clean(safe.target);
        return safe;
      });
      published.comparison = delta;
      result.comparison = delta;
    }
    const report = markdown(result, clean, options.failOn);
    const files = [options.report, options.json];
    try {
      await writeFile(options.report, report);
      await writeFile(options.json, json({ ...published, urlProof: proof }));
      if (options.html) {
        const demo = process.env.QAI_CRAWL_DEMO_ORIGIN === options.url.origin;
        await writeFile(options.html, html(published, options.failOn, demo));
        files.push(options.html);
      }
      if (process.env.GITHUB_STEP_SUMMARY) {
        const body =
          Buffer.byteLength(report) > 1024 * 1024
            ? `# QAI crawl\n\n${options.failOn === 'never' ? '**Report only.**\n\n' : ''}${summary(result)}\n\n${result.comparison ? changes(result.comparison) + '\n\n' : ''}Full report exceeds the GitHub summary size limit. See the artifact.\n`
            : report;
        await appendFile(process.env.GITHUB_STEP_SUMMARY, body);
      }
    } catch {
      throw new CrawlError(
        'Cannot write report. Check --report, --html, --json and step summary permissions.',
      );
    }
    const color = !!process.stdout.isTTY && !process.env.NO_COLOR;
    process.stdout.write(
      terminal(
        published,
        options.failOn,
        files.map((s) => clean(s)),
        color,
      ),
    );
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
