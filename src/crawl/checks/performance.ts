import { Check, findingsFor } from '../types';

export const performance: Check = (page, { budgetMs }) => {
  const { add, findings } = findingsFor(page, 'performance');
  const { responseMs, htmlBytes } = page;
  if (responseMs !== undefined && responseMs > budgetMs) {
    add(
      responseMs > budgetMs * 2 ? 'error' : 'warn',
      `Crawl-time response: ${responseMs} ms (budget ${budgetMs} ms).`,
    );
  }
  if (htmlBytes !== undefined && htmlBytes > 2 * 1024 * 1024) {
    add('warn', `Crawl-time HTML: ${htmlBytes} bytes (over 2 MiB).`);
  }
  return findings;
};
