import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import picomatch from 'picomatch';
import type { FailOn } from './types';

// Only messages constructed here and at known failure sites are safe to print.
export class CrawlError extends Error {}

export function httpUrl(input?: string, base?: string) {
  if (!input || !URL.canParse(input, base)) return;
  const url = new URL(input, base);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
  url.hash = '';
  return url;
}

function integer(name: string, value: string, min = 1) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min) {
    throw new CrawlError(`Set --${name} to an integer >= ${min}.`);
  }
  return n;
}

function timeout(value: string) {
  const [, amount, unit] = /^(\d+)(ms|s|m)$/.exec(value) ?? [];
  const ms = Number(amount) * (unit === 'm' ? 60000 : unit === 's' ? 1000 : 1);
  if (!(ms >= 1 && ms <= 2147483647)) throw new CrawlError('Use --timeout 120s, 2m or 5000ms.');
  return ms;
}

function glob(pattern: string | undefined) {
  if (!pattern) return;
  try {
    return picomatch(pattern.startsWith('/') ? pattern : `/${pattern}`, { dot: true });
  } catch {
    throw new CrawlError('Use a valid quoted path glob for --include or --exclude.');
  }
}

export function parseOptions(args: string[]) {
  const string = { type: 'string' } as const;
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      limit: string,
      'max-depth': string,
      include: string,
      exclude: string,
      'fail-on': string,
      report: string,
      json: string,
      timeout: string,
      'budget-ms': string,
      'check-external': { type: 'boolean' },
    },
  });
  const url = httpUrl(positionals[0]);
  if (positionals.length !== 1 || !url) {
    throw new CrawlError('Use qai crawl <http(s) URL> without embedded credentials.');
  }
  const failOn = values['fail-on'] ?? 'error';
  if (failOn !== 'error' && failOn !== 'warn' && failOn !== 'never') {
    throw new CrawlError('Set --fail-on to error, warn or never.');
  }
  const report = values.report ?? 'qai-crawl-report.md';
  const json = values.json ?? 'qai-crawl.json';
  if (!report || !json || resolve(report) === resolve(json)) {
    throw new CrawlError('Choose different file paths for --report and --json.');
  }
  return {
    url,
    limit: integer('limit', values.limit ?? '100'),
    maxDepth: integer('max-depth', values['max-depth'] ?? '3', 0),
    include: glob(values.include),
    exclude: glob(values.exclude),
    failOn: failOn as FailOn,
    report,
    json,
    timeoutMs: timeout(values.timeout ?? '120s'),
    budgetMs: integer('budget-ms', values['budget-ms'] ?? '3000'),
    checkExternal: values['check-external'] ?? false,
  };
}

export type Options = ReturnType<typeof parseOptions>;
