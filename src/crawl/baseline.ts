import { CrawlError, httpUrl } from './options';
import { reportRedactor } from './redact';
import { readProof, route, type UrlProof } from './url-proof';
import type {
  BaselineCoverage,
  Comparison,
  CrawlResult,
  Finding,
  Page,
  RequiredLink,
} from './types';

export interface Baseline {
  urlProof?: UrlProof;
  pageCounts: Map<string, number>;
  findings: Finding[];
}

function invalid(): never {
  throw new CrawlError('Invalid baseline. Use a qai-crawl.json report from a previous qai crawl.');
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function urlOf(value: unknown) {
  if (typeof value !== 'string' || /[\s\p{Cc}]/u.test(value)) invalid();
  return httpUrl(value) ?? invalid();
}

function path(url: URL) {
  return url.pathname + url.search;
}

// Older reports have messages but no reason IDs. Only accept messages the checks emit.
const responseTime = /^Crawl-time response: \d+(?:\.\d+)? ms \(budget (\d+) ms\)\.$/;
const messages = {
  'http-status': [/^Page fetch failed\.$/, /^HTTP [1-9]\d\d\.$/, /^\d+ redirects \(maximum 2\)\.$/],
  'missing-content': [
    /^Short body: \d+ markdown characters \(minimum 200\)\.$/,
    /^Missing title\.$/,
    /^Duplicate title across pages\.$/,
    /^Missing meta description\.$/,
    /^Missing h1\.$/,
    /^Found \d+ h1 elements\. Use one\.$/,
  ],
  performance: [responseTime, /^Crawl-time HTML: \d+ bytes \(over 2 MiB\)\.$/],
  'seo-basics': [
    /^Robots directive prevents indexing\.$/,
    /^Missing canonical link\.$/,
    /^Missing html lang attribute\.$/,
  ],
};

function parseFinding(value: unknown, sources: Set<string>): Finding {
  if (!record(value)) invalid();
  const { check, severity, message } = value;
  const source = urlOf(value.url);
  const url = source.href;
  if (!sources.has(url) || typeof message !== 'string') invalid();
  if (severity !== 'warn' && severity !== 'error') invalid();
  if (check === 'broken-links') {
    const target = urlOf(value.target);
    const kind = target.origin === source.origin ? 'Internal' : 'External';
    const prefix = `${kind} link ${target.href}: `;
    if (!message.startsWith(prefix)) invalid();
    if (!/^(?:request failed|HTTP [4-9]\d\d)\.$/.test(message.slice(prefix.length))) invalid();
    return { check, severity, message, url, target: target.href };
  }
  if (
    check !== 'http-status' &&
    check !== 'missing-content' &&
    check !== 'performance' &&
    check !== 'seo-basics'
  ) {
    invalid();
  }
  if (!messages[check].some((pattern) => pattern.test(message))) invalid();
  return { check, severity, message, url };
}

export function parseBaseline(raw: string, compareKey?: Buffer): Baseline {
  let data: unknown;
  try {
    const clean = reportRedactor(process.env.FIRECRAWL_API_KEY?.trim() || '\0');
    data = JSON.parse(raw, (field, value) =>
      typeof value === 'string' ? clean(value, field) : value,
    );
  } catch {
    invalid();
  }
  if (!record(data) || !Array.isArray(data.findings)) invalid();
  if (!Array.isArray(data.pages) || !data.pages.length) invalid();
  const sources = new Set<string>();
  const pageCounts = new Map<string, number>();
  let origin: string | undefined;
  for (const page of data.pages) {
    if (!record(page)) invalid();
    const url = urlOf(page.url);
    const { status } = page;
    if (
      status != null &&
      (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 999)
    ) {
      invalid();
    }
    origin ??= url.origin;
    if (url.origin !== origin) invalid();
    sources.add(url.href);
    const key = path(url);
    pageCounts.set(key, (pageCounts.get(key) ?? 0) + 1);
  }
  const findings = data.findings.map((value: unknown) => parseFinding(value, sources));
  const errors = findings.filter((f) => f.severity === 'error').length;
  if (data.errors !== undefined && data.errors !== errors) invalid();
  if (data.warnings !== undefined && data.warnings !== findings.length - errors) invalid();
  return { pageCounts, findings, urlProof: compareKey && readProof(compareKey, data) };
}

function identity(finding: Finding) {
  const source = new URL(finding.url);
  const { check, message } = finding;
  if (check === 'broken-links') {
    const target = new URL(finding.target);
    const destination = target.origin === source.origin ? path(target) : target.href;
    const reason = message.slice(message.lastIndexOf(': '));
    return JSON.stringify([path(source), check, destination, reason]);
  }
  const reason = message.startsWith('HTTP ') ? message : message.replace(/\d+(?:\.\d+)?/g, '#');
  return JSON.stringify([path(source), check, reason]);
}

function retested(finding: Finding, page: Page, fullCoverage: boolean) {
  if (finding.check === 'broken-links' && page.linksAvailable === false) return false;
  if (finding.check === 'performance') {
    if (finding.message.startsWith('Crawl-time HTML:')) return page.htmlBytes !== undefined;
    // A looser preview budget can hide an old breach without fixing it.
    const budget = responseTime.exec(finding.message)?.[1];
    return (
      budget !== undefined && page.responseMs !== undefined && page.responseMs <= Number(budget)
    );
  }
  if (finding.message.endsWith(' redirects (maximum 2).')) return page.redirects !== undefined;
  if (finding.message === 'Duplicate title across pages.') return fullCoverage;
  if (
    finding.check === 'broken-links' &&
    new URL(finding.target).origin !== new URL(page.url).origin
  ) {
    // The report doesn't say whether a remaining external link was checked.
    return !page.links.includes(finding.target);
  }
  return true;
}

function linkEvidence(page: Page | undefined, target: string) {
  if (!page?.linksAvailable || page.status !== 200 || page.finalUrl !== page.url || page.redirects)
    return 'unverified';
  const listed = page.links.includes(target);
  if (page.requiredAnchor !== listed) return 'unverified';
  return listed ? 'present' : 'missing';
}

export function compareBaseline(
  current: CrawlResult,
  baseline: Baseline,
  requireCoverage = false,
  matchedRoutes?: ReadonlySet<string>,
  requirement?: { target: URL; head: RequiredLink['head'] },
): Comparison {
  // Hidden query values can collapse multiple different pages onto one identity.
  const pages = new Map<string, { count: number; page: Page }>();
  for (const page of current.pages) {
    const key = path(new URL(page.url));
    const count = (pages.get(key)?.count ?? 0) + 1;
    pages.set(key, { count, page });
  }
  // An HTTP error is an observation, but cannot prove an old content issue was fixed.
  const coverage: BaselineCoverage = { checked: 0, total: 0, required: requireCoverage, gaps: [] };
  const comparable = new Set<string>();
  const verified = new Map<string, Page>();
  for (const [path, count] of baseline.pageCounts) {
    coverage.total += count;
    const match = pages.get(path);
    if (!match) {
      coverage.gaps.push({ path, count, reason: 'not crawled' });
      continue;
    }
    // One masked URL per deployment is still not proof of the same identity.
    if (
      count !== 1 ||
      match.count !== 1 ||
      (path.includes('[REDACTED]') && !matchedRoutes?.has(path))
    ) {
      coverage.gaps.push({ path, count, reason: 'ambiguous' });
      continue;
    }
    comparable.add(path);
    if (match.page.status === null) coverage.gaps.push({ path, count, reason: 'fetch failed' });
    else {
      coverage.checked++;
      if (match.page.status >= 200 && match.page.status < 300) verified.set(path, match.page);
    }
  }
  const fullCoverage = verified.size === coverage.total;
  const requiredLink: RequiredLink | undefined = requirement && {
    path: requirement.target.pathname,
    head: requirement.head,
    present: 0,
    missing: [],
    unverified: [],
  };
  if (requirement && requiredLink) {
    for (const [source, count] of baseline.pageCounts) {
      const evidence = linkEvidence(verified.get(source), requirement.target.href);
      if (evidence === 'present') requiredLink.present++;
      else for (let i = 0; i < count; i++) requiredLink[evidence].push(source);
    }
  }
  let unverified = 0;
  const prior = new Map<string, { warn: Finding[]; error: Finding[] }>();
  for (const finding of baseline.findings) {
    const source = path(new URL(finding.url));
    if (!comparable.has(source)) {
      unverified++;
      continue;
    }
    if (finding.check === 'broken-links' && finding.target.includes('[REDACTED]')) {
      const dest = route(finding.target, finding.url);
      if (!matchedRoutes?.has(dest)) {
        // A complete list can establish removal. An omitted list cannot.
        const page = verified.get(source);
        if (
          !matchedRoutes ||
          !page?.linksAvailable ||
          page.links.some((link) => route(link, page.url) === dest || link === finding.target)
        ) {
          unverified++;
          continue;
        }
      }
    }
    const key = identity(finding);
    const matches = prior.get(key) ?? { warn: [], error: [] };
    matches[finding.severity].push(finding);
    prior.set(key, matches);
  }
  const unmatched = current.findings.filter((f) => !prior.get(identity(f))?.[f.severity].pop());
  const added = unmatched.filter((finding) => {
    const matches = prior.get(identity(finding));
    if (finding.severity === 'warn') return !matches?.error.pop();
    matches?.warn.pop();
    return true;
  });
  const resolved: Finding[] = [];
  for (const matches of prior.values()) {
    for (const finding of [...matches.warn, ...matches.error]) {
      const page = verified.get(path(new URL(finding.url)));
      if (
        requirement &&
        finding.check === 'broken-links' &&
        route(finding.target, finding.url) === requirement.target.pathname &&
        (requirement.head !== 200 || linkEvidence(page, requirement.target.href) !== 'present')
      ) {
        unverified++;
      } else if (page && retested(finding, page, fullCoverage)) resolved.push(finding);
      else unverified++;
    }
  }
  return {
    ...(requiredLink && { requiredLink }),
    added,
    unchanged: current.findings.length - added.length,
    resolved,
    unverified,
    coverage,
  };
}
