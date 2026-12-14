function brokenLinks(pages, options = {}) {
  const findings = [];
  for (const page of pages) {
    for (const link of page.links || []) {
      if (!link.internal && !options.checkExternal) continue;
      const broken = link.status == null || link.status >= 400;
      if (!broken) continue;
      const where = link.internal ? 'Internal' : 'External';
      const detail =
        link.status == null
          ? link.error || 'request failed'
          : `HTTP ${link.status}`;
      findings.push({
        check: 'broken-links',
        severity: link.internal ? 'error' : 'warn',
        url: page.url,
        message: `${where} link ${link.url} returned ${detail}.`,
      });
    }
  }
  return findings;
}

module.exports = brokenLinks;
