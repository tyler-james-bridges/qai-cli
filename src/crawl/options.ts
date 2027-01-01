import { statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import picomatch from 'picomatch';
import type { FailOn } from './types';

// Only messages constructed here and at known failure sites are safe to print.
export class CrawlError extends Error {}

// A symlink or a different spelling of the same directory must not overwrite the baseline.
function fileIdentity(file: string) {
  const path = resolve(file);
  const info = statSync(path, { throwIfNoEntry: false });
  if (info) return `${info.dev}:${info.ino}`;
  const parent = statSync(dirname(path), { throwIfNoEntry: false });
  return parent ? `${parent.dev}:${parent.ino}/${basename(path)}` : path;
}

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

function glob(name: 'include' | 'exclude', pattern: string | undefined) {
  if (!pattern) return;
  try {
    return picomatch(pattern.startsWith('/') ? pattern : `/${pattern}`, { dot: true });
  } catch {
    throw new CrawlError(`Invalid --${name} path glob. Try --${name} '/docs/**'.`);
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
      html: string,
      baseline: string,
      'require-coverage': { type: 'boolean' },
      'require-link': { type: 'string', multiple: true },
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
  const { html, baseline } = values;
  const requireCoverage = values['require-coverage'] ?? false;
  if (requireCoverage && !baseline) {
    throw new CrawlError('Use --require-coverage with --baseline <path>.');
  }
  const paths = values['require-link'] ?? [];
  const [requiredPath] = paths;
  if (
    requiredPath !== undefined &&
    (!baseline ||
      paths.length !== 1 ||
      !/^\/(?!\/)[a-zA-Z0-9._~/-]*$/.test(requiredPath) ||
      new URL(requiredPath, url).pathname !== requiredPath)
  ) {
    throw new CrawlError(
      'Use --require-link /pricing once with --baseline <path>. Use a plain same-origin path.',
    );
  }
  const files = [report, json, html, baseline, process.env.GITHUB_STEP_SUMMARY || undefined].filter(
    (file) => file !== undefined,
  );
  if (files.includes('') || new Set(files.map(fileIdentity)).size !== files.length) {
    throw new CrawlError(
      'Choose distinct paths for the baseline, reports and GitHub step summary.',
    );
  }
  return {
    url,
    limit: integer('limit', values.limit ?? '100'),
    maxDepth: integer('max-depth', values['max-depth'] ?? '3', 0),
    include: glob('include', values.include),
    exclude: glob('exclude', values.exclude),
    failOn: failOn as FailOn,
    report,
    json,
    html,
    baseline,
    requireCoverage,
    requiredLink: requiredPath ? new URL(requiredPath, url) : undefined,
    timeoutMs: timeout(values.timeout ?? '120s'),
    budgetMs: integer('budget-ms', values['budget-ms'] ?? '3000'),
    checkExternal: values['check-external'] ?? false,
  };
}

export type Options = ReturnType<typeof parseOptions>;
