function httpStatus(pages) {
  const findings = [];
  for (const page of pages) {
    if (page.status == null || page.status < 200 || page.status >= 300) {
      const detail = page.status == null ? 'no HTTP status' : `HTTP ${page.status}`;
      findings.push({
        check: 'http-status',
        severity: 'error',
        url: page.url,
        message: `Page returned ${detail}.`,
      });
    }
    if ((page.redirectCount || 0) > 2) {
      findings.push({
        check: 'http-status',
        severity: 'warn',
        url: page.url,
        message: `Redirect chain has ${page.redirectCount} hops, which is longer than 2.`,
      });
    }
  }
  return findings;
}

module.exports = httpStatus;
