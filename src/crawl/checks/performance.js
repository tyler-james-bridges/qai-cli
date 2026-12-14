const WEIGHT_WARN_BYTES = 1000000;
const WEIGHT_ERROR_BYTES = 2000000;
const NOTE = 'Crawl-time signal, not a Lighthouse score.';

function performance(pages, options = {}) {
  const budgetMs = options.budgetMs == null ? 3000 : options.budgetMs;
  const findings = [];
  for (const page of pages) {
    if (page.responseTimeMs != null) {
      if (page.responseTimeMs > budgetMs * 2) {
        findings.push({
          check: 'performance',
          severity: 'error',
          url: page.url,
          message: `Response ${page.responseTimeMs}ms is over 2x the ${budgetMs}ms budget. ${NOTE}`,
        });
      } else if (page.responseTimeMs > budgetMs) {
        findings.push({
          check: 'performance',
          severity: 'warn',
          url: page.url,
          message: `Response ${page.responseTimeMs}ms exceeds the ${budgetMs}ms budget. ${NOTE}`,
        });
      }
    }
    if (page.pageWeightBytes != null) {
      if (page.pageWeightBytes > WEIGHT_ERROR_BYTES) {
        findings.push({
          check: 'performance',
          severity: 'error',
          url: page.url,
          message:
            `Page weight ${page.pageWeightBytes} bytes is over ${WEIGHT_ERROR_BYTES}. ` + NOTE,
        });
      } else if (page.pageWeightBytes > WEIGHT_WARN_BYTES) {
        findings.push({
          check: 'performance',
          severity: 'warn',
          url: page.url,
          message:
            `Page weight ${page.pageWeightBytes} bytes is over ${WEIGHT_WARN_BYTES}. ` + NOTE,
        });
      }
    }
  }
  return findings;
}

module.exports = performance;
module.exports.WEIGHT_WARN_BYTES = WEIGHT_WARN_BYTES;
module.exports.WEIGHT_ERROR_BYTES = WEIGHT_ERROR_BYTES;
