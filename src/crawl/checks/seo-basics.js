function seoBasics(pages) {
  const findings = [];
  for (const page of pages) {
    if (/noindex/i.test(page.robots || '')) {
      findings.push({
        check: 'seo-basics',
        severity: 'warn',
        url: page.url,
        message: `Unexpected noindex (${page.robots}).`,
      });
    }
    if (!(page.canonical || '').trim()) {
      findings.push({
        check: 'seo-basics',
        severity: 'warn',
        url: page.url,
        message: 'Missing canonical.',
      });
    }
    if (!(page.lang || '').trim()) {
      findings.push({
        check: 'seo-basics',
        severity: 'warn',
        url: page.url,
        message: 'Missing lang.',
      });
    }
  }
  return findings;
}

module.exports = seoBasics;
