import { Check, findingsFor } from '../types';

export const httpStatus: Check = (page) => {
  const { add, findings } = findingsFor(page, 'http-status');
  if (page.status === null) add('error', 'Page fetch failed.');
  else if (page.status < 200 || page.status >= 300) add('error', `HTTP ${page.status}.`);
  if (page.redirects !== undefined && page.redirects > 2) {
    add('warn', `${page.redirects} redirects (maximum 2).`);
  }
  return findings;
};
