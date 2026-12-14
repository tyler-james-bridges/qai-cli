const MIN_TEXT_CHARS = 40;

function finding(url, severity, message) {
  return { check: 'missing-content', severity, url, message };
}

function missingContent(pages) {
  const findings = [];
  const titles = new Map();

  for (const page of pages) {
    const title = (page.title || '').trim();
    if (!title) {
      findings.push(finding(page.url, 'error', 'Missing title.'));
    } else {
      const key = title.toLowerCase().replace(/\s+/g, ' ');
      const group = titles.get(key) || { label: title, urls: [] };
      group.urls.push(page.url);
      titles.set(key, group);
    }
    if (!(page.description || '').trim()) {
      findings.push(finding(page.url, 'warn', 'Missing meta description.'));
    }
    const headings = page.h1s || [];
    if (headings.length === 0) {
      findings.push(finding(page.url, 'error', 'Missing h1.'));
    } else if (headings.length > 1) {
      findings.push(
        finding(page.url, 'warn', `Duplicate h1 (${headings.length} on this page).`),
      );
    }
    const length = (page.text || '').trim().length;
    if (length < MIN_TEXT_CHARS) {
      findings.push(
        finding(
          page.url,
          'error',
          `Near-empty body (${length} characters; minimum ${MIN_TEXT_CHARS}).`,
        ),
      );
    }
  }

  for (const group of titles.values()) {
    if (group.urls.length < 2) continue;
    for (const url of group.urls) {
      findings.push(
        finding(
          url,
          'warn',
          `Duplicate title "${group.label}" is used on ${group.urls.length} pages.`,
        ),
      );
    }
  }

  return findings;
}

module.exports = missingContent;
module.exports.MIN_TEXT_CHARS = MIN_TEXT_CHARS;
