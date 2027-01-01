import type { Document } from '@mendable/firecrawl-js';
import { Parser } from 'htmlparser2';
import { httpUrl } from './options';
import type { Page } from './types';

const ignoredSubtrees = new Set(['svg', 'template', 'noscript', 'iframe']);
const canonicalRel = /(?:^|[ \t\n\f\r])canonical(?:$|[ \t\n\f\r])/i;

function numeric(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function toPage(url: string, document?: Document, requiredLink?: URL): Page {
  const meta = document?.metadata ?? {};
  const finalUrl = httpUrl(meta.url, url)?.href ?? url;
  const html = document?.rawHtml ?? document?.html;
  let linkBase: string | undefined;
  const anchors: string[] = [];
  let ignoredDepth = 0;
  let h1Count = 0;
  let title = '';
  let inTitle = false;
  let lang = document?.rawHtml == null ? text(meta.language) : '';
  let hasCanonical = false;
  let description = '';
  let robots = text(meta.robots);
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (ignoredDepth || ignoredSubtrees.has(tag)) {
        ignoredDepth++;
        return;
      }
      if (tag === 'html') lang = attrs.lang?.trim() ?? lang;
      // Only the first base with an href applies. Resolve it against the final document URL.
      if (tag === 'base' && attrs.href !== undefined && linkBase === undefined) {
        linkBase = httpUrl(attrs.href, finalUrl)?.href ?? finalUrl;
      }
      if (tag === 'title') inTitle = true;
      if (requiredLink && tag === 'a' && attrs.href?.trim()) anchors.push(attrs.href);
      if (tag === 'h1') h1Count++;
      if (tag === 'link' && attrs.href?.trim() && canonicalRel.test(attrs.rel ?? '')) {
        hasCanonical = true;
      }
      if (tag === 'meta') {
        if (attrs.name?.toLowerCase() === 'description') description = text(attrs.content);
        if (attrs.name?.toLowerCase() === 'robots') robots += ` ${text(attrs.content)}`;
      }
    },
    ontext(value) {
      if (inTitle) title += value;
    },
    onclosetag(tag) {
      if (ignoredDepth) {
        ignoredDepth--;
        return;
      }
      if (tag === 'title') inTitle = false;
    },
  });
  parser.end(html ?? '');

  const links = new Set<string>();
  for (const raw of document?.links ?? []) {
    const link = httpUrl(raw, linkBase ?? finalUrl);
    if (link) links.add(link.href);
  }
  const status = numeric(meta.statusCode);
  return {
    url,
    finalUrl,
    status: status && !(meta.error && status < 400) ? status : null,
    links: [...links],
    linksAvailable: Array.isArray(document?.links),
    ...(requiredLink && html?.trim()
      ? {
          requiredAnchor: anchors.some(
            (href) => httpUrl(href, linkBase ?? finalUrl)?.href === requiredLink.href,
          ),
        }
      : {}),
    title: title.trim() || text(meta.title),
    description: description || text(meta.description),
    markdownLength: text(document?.markdown).length,
    h1Count,
    hasLang: !!lang,
    hasCanonical,
    noindex: /\b(noindex|none)\b/i.test(robots),
    htmlBytes: html === undefined ? undefined : Buffer.byteLength(html),
    responseMs: numeric(meta.responseTimeMs ?? meta.responseTime ?? meta.durationMs),
    redirects:
      numeric(meta.redirectCount) ??
      (Array.isArray(meta.redirects) ? meta.redirects.length : undefined),
  };
}
