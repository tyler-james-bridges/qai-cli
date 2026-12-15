import { stripVTControlCharacters } from 'node:util';
import { changes, exitCode } from './report';
import type { CrawlResult, FailOn } from './types';

// Output may also be read by an Actions runner or piped into a log file.
function safe(text: string) {
  return stripVTControlCharacters(text)
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replaceAll('##[', '%23%23[');
}

function location(url: string) {
  if (!URL.canParse(url)) return { host: 'redacted preview', path: url };
  const { host, pathname, search } = new URL(url);
  return { host, path: pathname + search };
}

export function terminal(result: CrawlResult, failOn: FailOn, files: string[], color: boolean) {
  const { pages, errors, warnings, durationMs, comparison } = result;
  const format = (style: string, text: string) => (color ? `\x1b[${style}m${text}\x1b[0m` : text);
  const blocked = exitCode(result, failOn) === 1;
  const gaps = comparison?.coverage?.gaps ?? [];
  const verdict = blocked
    ? 'BLOCKED'
    : failOn === 'never'
      ? 'REPORT ONLY'
      : gaps.length
        ? 'PARTIAL'
        : 'PASSED';
  const tone = blocked ? '1;31' : failOn === 'never' ? '1;36' : gaps.length ? '1;33' : '1;32';
  const lines = [
    `${format(tone, verdict)}  ${format('1', 'qai crawl')}  ${safe(location(pages[0]?.url ?? '').host)}`,
    `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} · ${errors} ${errors === 1 ? 'error' : 'errors'} · ${warnings} ${warnings === 1 ? 'warning' : 'warnings'} · ${durationMs} ms`,
  ];
  if (comparison) lines.push(changes(comparison));
  if (gaps.length) {
    lines.push('', 'Coverage gaps · check the map, filters and crawl limit');
    for (const gap of gaps.slice(0, 3)) lines.push(`  ${safe(gap.path)} · ${gap.reason}`);
    if (gaps.length > 3) lines.push(`  ${gaps.length - 3} more in report`);
  }
  const issues = comparison?.added ?? result.findings;
  const groups = new Map<string, { message: string; paths: Set<string>; error: boolean }>();
  for (const f of issues) {
    const key = `${f.severity}:${f.check}:${f.message}`;
    const group = groups.get(key) ?? {
      message: `${format(f.severity === 'error' ? '31' : '33', f.severity)}  ${safe(f.message)}`,
      paths: new Set<string>(),
      error: f.severity === 'error',
    };
    group.paths.add(location(f.url).path);
    groups.set(key, group);
  }
  const ordered = Array.from(groups.values()).sort(
    (a, b) => Number(b.error) - Number(a.error) || b.paths.size - a.paths.size,
  );
  for (const { message, paths } of ordered.slice(0, 3)) {
    const extra = paths.size > 4 ? ` +${paths.size - 4} more` : '';
    lines.push('', message, `  ${safe([...paths].slice(0, 4).join('  '))}${extra}`);
  }
  if (ordered.length > 3) lines.push(`  ${ordered.length - 3} more groups in report`);
  lines.push('', `Reports  ${safe(files.join('  '))}`);
  return lines.join('\n') + '\n';
}
