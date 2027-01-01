import { brokenLinks } from './checks/broken-links';
import { httpStatus } from './checks/http-status';
import { missingContent, titleKey } from './checks/missing-content';
import { performance } from './checks/performance';
import { seoBasics } from './checks/seo-basics';
import type { Comparison, Context, CrawlResult, FailOn, Page, RequiredLink } from './types';
import type { UrlProof } from './url-proof';

const checks = [brokenLinks, httpStatus, missingContent, performance, seoBasics];

export function audit(
  pages: Page[],
  options: Omit<Context, 'titles'>,
  durationMs: number,
): CrawlResult {
  const titles = new Map<string, number>();
  for (const page of pages) {
    const key = titleKey(page.title);
    titles.set(key, (titles.get(key) ?? 0) + 1);
  }
  const ctx = { ...options, titles };
  const findings = checks.flatMap((check) =>
    pages.flatMap((page) => (page.status === null && check !== httpStatus ? [] : check(page, ctx))),
  );
  const errors = findings.filter((f) => f.severity === 'error').length;
  const sources = new Map<string, Set<string>>();
  for (const finding of findings) {
    if (finding.check !== 'broken-links') continue;
    const urls = sources.get(finding.target) ?? new Set<string>();
    urls.add(finding.url);
    sources.set(finding.target, urls);
  }
  const sharedBrokenLinks = [...sources]
    .filter(([, urls]) => urls.size > 1)
    .map(([target, urls]) => ({ target, affectedPages: urls.size }))
    .sort((a, b) => b.affectedPages - a.affectedPages);
  return {
    pages,
    findings,
    sharedBrokenLinks,
    durationMs,
    errors,
    warnings: findings.length - errors,
  };
}

export function linkMet(link: RequiredLink) {
  return link.head === 200 && !link.missing.length && !link.unverified.length;
}

export function linkSummary(link: RequiredLink) {
  const { path, head, present, missing, unverified } = link;
  const status = typeof head === 'number' ? `HTTP ${head}` : (head ?? 'failed');
  return `Required link ${path}: ${present} present · ${missing.length} missing · ${unverified.length} unverified · HEAD ${status}`;
}

export function exitCode(result: CrawlResult, failOn: FailOn) {
  if (failOn === 'never') return 0;
  const link = result.comparison?.requiredLink;
  if (link && !linkMet(link)) return 1;
  const coverage = result.comparison?.coverage;
  if (coverage?.required && coverage.gaps.length) return 1;
  const candidates = result.comparison?.added ?? result.findings;
  return candidates.some((f) => f.severity === 'error' || failOn === 'warn') ? 1 : 0;
}

export function json(
  result: CrawlResult & { urlProof?: UrlProof },
  clean: (value: string, field: string) => string = (value) => value,
) {
  return (
    JSON.stringify(
      result,
      (field, value) => (typeof value === 'string' ? clean(value, field) : value),
      2,
    ) + '\n'
  );
}

export function changes({
  added,
  unchanged,
  resolved,
  unverified,
  coverage,
  requiredLink,
}: Comparison) {
  const findings = `${added.length} new · ${unchanged} existing · ${resolved.length} resolved · ${unverified} unverified`;
  const summary = coverage
    ? `${findings} · ${coverage.checked} of ${coverage.total} baseline ${coverage.total === 1 ? 'page' : 'pages'} checked`
    : findings;
  return requiredLink ? `${summary} · ${linkSummary(requiredLink)}` : summary;
}

export function summary({ pages, errors, warnings, durationMs }: CrawlResult) {
  return `Pages crawled: ${pages.length} | Errors: ${errors} | Warnings: ${warnings} | Duration: ${durationMs} ms`;
}

export function markdown(
  result: CrawlResult,
  clean = (value: string) => value,
  failOn: FailOn = 'error',
) {
  // Count original URLs, then redact each value before wrapping it in Markdown.
  const code = (value: string) => '`' + clean(value).replace(/[`|\r\n]/g, encodeURIComponent) + '`';
  const lines = ['# QAI crawl', '', summary(result), ''];
  if (failOn === 'never')
    lines.push('**Report only.** Findings and coverage gaps do not block this run.', '');
  if (result.comparison) {
    const { added, unverified, coverage, requiredLink } = result.comparison;
    lines.push(`**Since baseline** · ${changes(result.comparison)}`, '');
    if (requiredLink && !linkMet(requiredLink)) {
      lines.push(
        '## Required link check failed',
        '',
        'Every baseline page must link to the target and HEAD must return 200.',
        '',
      );
      for (const path of requiredLink.missing) lines.push(`- Missing on ${code(path)}`);
      for (const path of requiredLink.unverified) lines.push(`- Unverified on ${code(path)}`);
      lines.push('');
    }
    if (coverage?.gaps.length) {
      lines.push('## Coverage gaps', '');
      if (coverage.required && failOn !== 'never')
        lines.push('Full baseline coverage required.', '');
      lines.push('Check the map, filters and crawl limit, then rerun.', '');
      for (const { path, reason, count } of coverage.gaps) {
        lines.push(`- ${code(path)} · ${reason}${count > 1 ? ` (${count} baseline pages)` : ''}`);
      }
      lines.push('');
    }
    if (unverified)
      lines.push('Some prior findings could not be retested. Check page coverage.', '');
    if (added.length) {
      lines.push('## New findings', '');
      for (const f of added.slice(0, 5)) {
        lines.push(`- **${f.severity}** ${code(f.url)} ${code(f.message)}`);
      }
      if (added.length > 5) lines.push(`- ${added.length - 5} more in the full findings below.`);
      lines.push('');
    }
  }
  if (!result.findings.length)
    return (
      lines.join('\n') +
      (result.comparison?.requiredLink ? '\nNo crawl findings.\n' : '\nNo findings.\n')
    );

  if (result.sharedBrokenLinks.length) {
    lines.push('## Shared broken links', '', '| Destination | Affected pages |', '| --- | ---: |');
    for (const { target, affectedPages } of result.sharedBrokenLinks) {
      lines.push(`| ${code(target)} | ${affectedPages} |`);
    }
    lines.push('');
  }

  const counts = new Map<string, { error: number; warn: number }>();
  for (const { url, severity } of result.findings) {
    const count = counts.get(url) ?? { error: 0, warn: 0 };
    count[severity]++;
    counts.set(url, count);
  }
  lines.push('## Failing pages', '', '| URL | Errors | Warnings |', '| --- | ---: | ---: |');
  for (const [url, count] of counts) {
    lines.push(`| ${code(url)} | ${count.error} | ${count.warn} |`);
  }
  lines.push('', '## Findings');
  let group;
  for (const { check, url, severity, message } of result.findings) {
    if (group !== check) lines.push('', `### ${check}`, '');
    group = check;
    const text = check === 'broken-links' ? code(message) : clean(message);
    lines.push(`- **${severity}** ${code(url)} ${text}`);
  }
  return lines.join('\n') + '\n';
}
