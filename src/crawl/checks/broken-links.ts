import type { Check, Finding } from '../types';

export const brokenLinks: Check = (page, { statuses, checkExternal }) => {
  const findings: Finding[] = [];
  const origin = new URL(page.url).origin;
  for (const link of page.links) {
    const external = new URL(link).origin !== origin;
    if (external && !checkExternal) continue;
    const status = statuses.get(link);
    if (status === null || (status !== undefined && status >= 400)) {
      const reason = status === null ? 'request failed' : `HTTP ${status}`;
      findings.push({
        check: 'broken-links',
        url: page.url,
        target: link,
        severity: external ? 'warn' : 'error',
        message: `${external ? 'External' : 'Internal'} link ${link}: ${reason}.`,
      });
    }
  }
  return findings;
};
