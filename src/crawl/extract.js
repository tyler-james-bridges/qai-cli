const { normalizeUrl } = require('./urls');

function decode(value) {
  return String(value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function attr(tag, name) {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    'i',
  );
  const match = tag.match(pattern);
  if (!match) return '';
  return decode(match[1] || match[2] || match[3] || '').trim();
}

function stripTags(value) {
  return decode(
    String(value)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function visibleText(markdown, html) {
  const source = markdown && String(markdown).trim() ? String(markdown) : String(html || '');
  return source
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function metaContent(html, key) {
  const tags = String(html).match(/<meta\b[^>]*>/gi) || [];
  const wanted = key.toLowerCase();
  for (const tag of tags) {
    const name = (attr(tag, 'name') || attr(tag, 'property')).toLowerCase();
    if (name === wanted) return attr(tag, 'content');
  }
  return '';
}

function linkHref(html, rel) {
  const tags = String(html).match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const value = attr(tag, 'rel').toLowerCase().split(/\s+/);
    if (value.includes(rel)) return attr(tag, 'href');
  }
  return '';
}

function extractHrefs(html) {
  const hrefs = [];
  const re = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  let match = re.exec(html);
  while (match) {
    hrefs.push(decode(match[1] ?? match[2] ?? match[3] ?? '').trim());
    match = re.exec(html);
  }
  return hrefs;
}

function h1Texts(html) {
  const headings = [];
  const re = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
  let match = re.exec(html);
  while (match) {
    const text = stripTags(match[1]);
    if (text) headings.push(text);
    match = re.exec(html);
  }
  return headings;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function extractSignals(html, markdown, metadata = {}) {
  const source = String(html || '');
  const titleTag = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTag = source.match(/<html\b[^>]*>/i);
  const title = firstNonEmpty(metadata.title, titleTag ? stripTags(titleTag[1]) : '');
  const description = firstNonEmpty(
    metadata.description,
    metadata.ogDescription,
    metaContent(source, 'description'),
    metaContent(source, 'og:description'),
  );
  let h1s = h1Texts(source);
  if (h1s.length === 0 && markdown) {
    h1s = String(markdown)
      .split('\n')
      .map((line) => line.match(/^#\s+(.+)$/))
      .filter(Boolean)
      .map((match) => match[1].trim())
      .filter(Boolean);
  }
  const lang = firstNonEmpty(
    metadata.language,
    htmlTag ? attr(htmlTag[0], 'lang') : '',
  );
  const robots = [metadata.robots, metaContent(source, 'robots')].filter((part) => part && String(part).trim()).join(', ');
  const canonical = firstNonEmpty(metadata.canonical, linkHref(source, 'canonical'));
  return {
    title,
    description,
    h1s,
    lang,
    robots,
    canonical,
    text: visibleText(markdown, source),
  };
}

function isSkippableHref(href) {
  return /^(?:#|mailto:|tel:|javascript:|data:)/i.test(href);
}

function collectLinks({ html, docLinks, pageUrl, seedUrl }) {
  const hrefs = [...(docLinks || []), ...extractHrefs(html || '')];
  const seedHost = new URL(seedUrl).hostname;
  const pageKey = normalizeUrl(pageUrl);
  const seen = new Set();
  const links = [];
  for (const href of hrefs) {
    if (!href || isSkippableHref(href)) continue;
    let resolved;
    try {
      resolved = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (!['http:', 'https:'].includes(resolved.protocol)) continue;
    resolved.hash = '';
    let normalized;
    try {
      normalized = normalizeUrl(resolved.toString());
    } catch {
      continue;
    }
    if (normalized === pageKey || seen.has(normalized)) continue;
    seen.add(normalized);
    links.push({
      url: normalized,
      internal: resolved.hostname === seedHost,
    });
  }
  return links;
}

module.exports = {
  collectLinks,
  extractHrefs,
  extractSignals,
  visibleText,
};
