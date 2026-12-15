import { createHash } from 'node:crypto';
import { controls } from './html/controls';
import { styles } from './html/styles';
import { httpUrl } from './options';
import { exitCode } from './report';
import type { CrawlResult, FailOn, Finding } from './types';

const checks = {
  'broken-links': 'Broken link',
  'http-status': 'HTTP status',
  'missing-content': 'Page content',
  performance: 'Performance',
  'seo-basics': 'SEO',
};

const icons = {
  arrow: 'M5 15 15 5M6 5h9v9',
  copy: 'M7 7h10v10H7zM13 4V3H3v10h1',
  down: 'm5 8 5 5 5-5',
  page: 'M4 2h8l4 4v12H4zM11 2v5h5M7 11h6M7 14h4',
  error: 'M5 5l10 10M5 15 15 5',
  warn: 'M10 5v6M10 14v.5',
  pass: 'm4 10 4 4 8-8',
  info: 'M10 9v6M10 5v.5',
};

function icon(name: keyof typeof icons) {
  return `<svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function count(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function displayUrl(raw: string, origin?: string) {
  const url = httpUrl(raw);
  return escape(url && url.origin === origin ? url.pathname + url.search : raw);
}

interface ReportView {
  origin?: string;
  demo: boolean;
}

const replay = 'Replay with <code>npm run demo:crawl</code> from the qai-cli checkout.';

function link(view: ReportView, raw: string, label: string, fallback = label) {
  if (view.demo) return fallback;
  const url = httpUrl(raw);
  if (!url || raw.includes('[REDACTED]')) return fallback;
  return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer" title="${escape(raw)}">${label}${icon('arrow')}</a>`;
}

function issue(f: Finding) {
  return [f.check, f.severity, f.message, f.check === 'broken-links' && f.target];
}

// Added findings may have been round-tripped through JSON. Redaction can also
// make different URLs identical, so subtract one occurrence at a time.
function existing(findings: Finding[], added: Finding[]) {
  const key = (f: Finding) => JSON.stringify([f.url, ...issue(f)]);
  const pending = new Map<string, number>();
  for (const f of added) pending.set(key(f), (pending.get(key(f)) ?? 0) + 1);
  return findings.filter((f) => {
    const id = key(f);
    const n = pending.get(id);
    if (!n) return true;
    pending.set(id, n - 1);
    return false;
  });
}

interface Group {
  finding: Finding;
  sources: { url: string; title?: string }[];
}

function group(findings: Finding[], titles?: Map<string, string>) {
  const groups = new Map<string, Group>();
  for (const f of findings) {
    const key = JSON.stringify(issue(f));
    const entry = groups.get(key) ?? { finding: f, sources: [] };
    entry.sources.push({ url: f.url, title: titles?.get(f.url) });
    groups.set(key, entry);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.finding.severity === 'error') - Number(a.finding.severity === 'error') ||
      b.sources.length - a.sources.length,
  );
}

function sections({ findings, comparison }: CrawlResult) {
  if (!comparison)
    return [{ id: 'current', name: 'Current', items: findings, empty: 'No pages were checked.' }];
  const { added, resolved } = comparison;
  return [
    { id: 'new', name: 'New', items: added, empty: 'No new findings since the baseline.' },
    {
      id: 'existing',
      name: 'Existing',
      items: existing(findings, added),
      empty: 'No findings carried over from the baseline.',
    },
    {
      id: 'fixed',
      name: 'Fixed',
      items: resolved,
      empty: 'No baseline findings were confirmed fixed.',
    },
  ];
}

function headline(result: CrawlResult, groups: Group[]) {
  const items = result.comparison?.added ?? result.findings;
  if (!items.length && result.comparison?.coverage?.gaps.length) return 'Incomplete page coverage';
  if (!items.length) return result.comparison ? 'No new findings' : 'No findings in this crawl';
  const findings = count(items.length, result.comparison ? 'new finding' : 'finding');
  if (
    items.some(
      (f) =>
        f.url.includes('[REDACTED]') ||
        (f.check === 'broken-links' && f.target.includes('[REDACTED]')),
    )
  )
    return findings;
  const pages = new Set(items.map((f) => f.url)).size;
  const subject = groups.every(({ finding }) => finding.check === 'broken-links')
    ? count(groups.length, 'broken link')
    : findings;
  return `${subject} ${pages === 1 ? 'on' : 'across'} ${count(pages, 'page')}`;
}

const batchSize = 5;

function branchMap(sources: Group['sources'], view: ReportView) {
  const { origin, demo } = view;
  const height = sources.length * 64;
  const paths = sources.map((_, i) => {
    const y = i * 64 + 32;
    return `<path d="M0 ${y} C86 ${y} 74 ${height / 2} 160 ${height / 2}" vector-effect="non-scaling-stroke"/>`;
  });
  return `<div class="batch">
    <div class="sources">${sources
      .map(
        ({ url: source, title }, i) => `<div class="source">
      <button data-source="${demo ? displayUrl(source, origin) : escape(source)}" aria-pressed="${!i}" title="${escape(source)}">
        ${icon('page')}<span>${displayUrl(source, origin)}</span>${title ? `<small>${escape(title)}</small>` : ''}
      </button>
      ${link(view, source, `<span class="sr">Open ${displayUrl(source, origin)}</span>`, '')}
    </div>`,
      )
      .join('')}</div>
    <svg class="branches" aria-hidden="true" viewBox="0 0 160 ${height}" preserveAspectRatio="none">${paths.join('')}</svg>
  </div>`;
}

function detail({ finding, sources }: Group, open: boolean, fixed: boolean, view: ReportView) {
  const { origin, demo } = view;
  const { severity, message, url } = finding;
  const target = finding.check === 'broken-links' ? finding.target : undefined;
  const status = target && message.match(/: (HTTP \d{3}|request failed)\.$/)?.[1];
  const tone = fixed ? 'pass' : severity === 'error' ? 'error' : 'warn';
  const label = { pass: 'Fixed', error: 'Error', warn: 'Warning' }[tone];
  const title = target ? displayUrl(target, origin) : escape(message);
  const hasMap = !!target || sources.length > 1;
  const previous = fixed ? 'Baseline ' : '';
  const reproduce = target && !fixed && !demo;
  const steps = demo
    ? [
        `${fixed ? 'Baseline source' : 'Source'} <span class="selected">${displayUrl(url, origin)}</span>`,
        target && `Destination <span>${title}</span>`,
        `${fixed ? 'Previously observed' : 'Observed'} · <span>${status || escape(message)}</span>`,
        `Demo snapshot · ${replay}`,
      ]
    : [
        `${fixed ? 'Baseline page' : target ? 'Open' : 'Page'} <span class="selected">${hasMap ? escape(url) : link(view, url, escape(url))}</span>`,
        target && !fixed && `Follow the link to <span>${escape(target)}</span>`,
        `${fixed ? 'Previously observed' : 'Observed'} · <span>${status && !fixed ? status : escape(message)}</span>`,
      ];
  const check = checks[finding.check];
  const summary = `<summary>
    <span class="severity"><b class="signal">${icon(tone)}</b>${label}</span>
    <span class="subject">${title}</span>
    <span class="check">${check}${sources.length > 1 ? ` · ${count(sources.length, 'page')}` : ''}</span>${icon('down')}
  </summary>`;
  const evidence = `<div class="evidence">
    <div><h3>${fixed ? 'Baseline evidence' : reproduce ? 'Reproduce' : 'Evidence'}</h3>
      <div class="steps" aria-live="polite">${steps.filter(Boolean).join('\n')}</div>
    </div>
    <button class="copy interactive" data-copy>${icon('copy')}<span aria-live="polite">${reproduce ? 'Copy steps' : 'Copy evidence'}</span></button>
  </div>`;
  const batches = [];
  for (let i = 0; hasMap && i < sources.length; i += batchSize) {
    batches.push(branchMap(sources.slice(i, i + batchSize), view));
  }
  const pager =
    batches.length > 1
      ? `<div class="pager interactive">
    <button data-move="-1" aria-label="Previous sources" disabled>←</button>
    <span aria-live="polite">1 / ${batches.length}</span>
    <button data-move="1" aria-label="Next sources">→</button>
  </div>`
      : '';
  const diagram = hasMap
    ? `<div class="map">
      <div class="labels"><span>${previous}Source pages <b>${sources.length}</b></span><span>${previous}${target ? 'Destination' : 'Finding'}</span></div>
      <div class="diagram">
        <div class="pages">${batches.join('')}</div>
        <div class="node">
          <div class="result"><b class="signal">${icon(tone)}</b>${fixed ? 'Previously · ' : ''}${status || check}</div>
          <strong>${target ? link(view, target, title) : title}</strong>
        </div>
      </div>
      ${pager}
    </div>`
    : '';
  return `<details class="${tone}"${open ? ' open' : ''}>${summary}${diagram}${evidence}</details>`;
}

function coverage(pages: CrawlResult['pages'], view: ReportView) {
  return `<details open><summary>Pages checked ${icon('down')}</summary><ul class="coverage">
    ${pages.map(({ url, status }) => `<li><b>${status ? `HTTP ${status}` : 'Fetch failed'}</b>${link(view, url, displayUrl(url, view.origin))}</li>`).join('')}
  </ul></details>`;
}

function coverageNotice({ comparison }: CrawlResult) {
  const coverage = comparison?.coverage;
  if (!coverage) return '';
  const { checked, total, gaps } = coverage;
  const label = `${checked} of ${total} baseline ${total === 1 ? 'page' : 'pages'} checked`;
  if (!gaps.length) return `<p class="coverage-ok">${label}</p>`;
  const rows = gaps.map(
    ({ path, reason, count }) =>
      `<li><code>${escape(path)}</code><span>${reason}${count > 1 ? ` (${count} pages)` : ''}</span></li>`,
  );
  return `<aside class="notice gaps">
    <strong>${label}</strong>
    <ul>${rows.join('')}</ul>
    Check discovery, path filters and the crawl limit before comparing again.
  </aside>`;
}

const hash = (text: string) => createHash('sha256').update(text).digest('base64');

export function html(result: CrawlResult, failOn: FailOn, demo = false): string {
  const { comparison, pages, errors, warnings, durationMs } = result;
  const origin = pages[0] && httpUrl(pages[0].url)?.origin;
  const view = { origin, demo };
  const blocked = exitCode(result, failOn);
  const partial = comparison?.coverage?.gaps.length;
  const verdict = blocked
    ? 'Blocked'
    : failOn === 'never'
      ? 'Report only'
      : partial
        ? 'Partial'
        : 'Passed';
  const state = blocked ? 'error' : failOn === 'never' ? 'info' : partial ? 'warn' : 'pass';
  const policy =
    failOn === 'never'
      ? 'Findings do not block this run'
      : `Fail on ${comparison ? 'new ' : ''}errors${failOn === 'warn' ? ' or warnings' : ''}${comparison?.coverage?.required ? ' · Full coverage required' : ''}`;
  const titles = new Map<string, string>();
  for (const { url, title } of pages) titles.set(url, titles.has(url) ? '' : title);
  const views = sections(result).map((view) => ({
    ...view,
    groups: group(view.items, view.id === 'fixed' ? undefined : titles),
  }));
  let active = views[0]!.id;
  if (comparison && !comparison.added.length) {
    if (comparison.resolved.length) active = 'fixed';
    else if (comparison.unchanged) active = 'existing';
  }
  const heading = headline(result, views[0]!.groups);
  const name = comparison ? 'Regression review' : 'Crawl report';
  const panels = views.map(({ name, id, empty, groups }) => {
    const details = groups.map((item, i) => detail(item, !i, id === 'fixed', view)).join('');
    const clean =
      (id === 'new' || id === 'current') &&
      !result.findings.length &&
      !comparison?.resolved.length &&
      pages.length;
    return `<section id="${id}" aria-label="${name} findings">
      ${comparison ? `<h2>${name} findings</h2>` : ''}
      ${details || (clean ? coverage(pages, view) : `<p class="empty">${empty}</p>`)}
    </section>`;
  });
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash(controls)}'; style-src 'sha256-${hash(styles)}'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>QAI · ${name} · ${heading}</title>
<style>${styles}</style></head>
<body><header>
  <div class="brand"><b>QAI</b>${name}</div>
  <div class="meta">${origin ? `<span>${escape(new URL(origin).host)}</span>` : ''}${count(pages.length, 'page')} · ${durationMs} ms</div>
</header>
<main>
  <div class="verdict ${state}"><b class="signal">${icon(state)}</b><strong>${verdict}</strong><span>${policy}</span></div>
  <h1>${heading}</h1>${demo ? `<p class="notice"><strong>Demo snapshot.</strong> The local server has stopped. ${replay}</p>` : ''}
  ${coverageNotice(result)}
  ${comparison?.unverified ? `<p class="notice">${count(comparison.unverified, 'unverified baseline finding')}. Check crawl coverage before treating ${comparison.unverified === 1 ? 'it' : 'them'} as fixed.</p>` : ''}
  <div class="bar">
    ${
      comparison
        ? `<div class="filters interactive" role="group" aria-label="Filter findings">
      ${views.map(({ name, id, items }) => `<button data-filter="${id}" aria-controls="${id}" aria-pressed="${id === active}">${name} <b>${items.length}</b></button>`).join('')}
    </div>`
        : '<strong>Findings</strong>'
    }
    <span>Current crawl <b>${count(errors, 'error')}</b> · <b>${count(warnings, 'warning')}</b></span>
  </div>
  ${panels.join('')}
</main>
<script>${controls}</script></body></html>\n`;
}
