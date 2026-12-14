import { Check, findingsFor } from '../types';

export const brokenLinks: Check = (page, { statuses, checkExternal }) => {
  const { add, findings } = findingsFor(page, 'broken-links');
  const origin = new URL(page.url).origin;
  for (const link of page.links) {
    const external = new URL(link).origin !== origin;
    if (external && !checkExternal) continue;
    const status = statuses.get(link);
    if (status === null || (status !== undefined && status >= 400)) {
      const reason = status === null ? 'request failed' : `HTTP ${status}`;
      add(
        external ? 'warn' : 'error',
        `${external ? 'External' : 'Internal'} link ${link}: ${reason}.`,
      );
    }
  }
  return findings;
};
