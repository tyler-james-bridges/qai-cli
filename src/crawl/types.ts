export type Severity = 'error' | 'warn';
export type FailOn = Severity | 'never';
export type Status = number | null; // null means the fetch failed

export interface Page {
  url: string;
  finalUrl: string;
  status: Status;
  redirects?: number;
  title: string;
  description: string;
  markdownLength: number;
  links: string[];
  h1Count: number;
  hasLang: boolean;
  hasCanonical: boolean;
  noindex: boolean;
  htmlBytes?: number;
  responseMs?: number;
}

export interface Finding {
  url: string;
  check: 'broken-links' | 'http-status' | 'missing-content' | 'performance' | 'seo-basics';
  severity: Severity;
  message: string;
}

export interface Context {
  budgetMs: number;
  checkExternal: boolean;
  statuses: ReadonlyMap<string, Status>;
  titles: ReadonlyMap<string, number>;
}

export type Check = (page: Page, ctx: Context) => Finding[];

export interface CrawlResult {
  pages: Page[];
  errors: number;
  warnings: number;
  durationMs: number;
  findings: Finding[];
}

export function findingsFor({ url }: Page, check: Finding['check']) {
  const findings: Finding[] = [];
  const add = (severity: Severity, message: string) =>
    findings.push({ url, check, severity, message });
  return { findings, add };
}
