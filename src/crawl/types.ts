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
  linksAvailable: boolean;
  requiredAnchor?: boolean;
  h1Count: number;
  hasLang: boolean;
  hasCanonical: boolean;
  noindex: boolean;
  htmlBytes?: number;
  responseMs?: number;
}

export type Finding = {
  url: string;
  severity: Severity;
  message: string;
} & (
  | { check: 'broken-links'; target: string }
  | { check: 'http-status' | 'missing-content' | 'performance' | 'seo-basics' }
);

export interface Context {
  budgetMs: number;
  checkExternal: boolean;
  statuses: ReadonlyMap<string, Status>;
  titles: ReadonlyMap<string, number>;
}

export type Check = (page: Page, ctx: Context) => Finding[];

export interface BaselineCoverage {
  total: number;
  checked: number;
  required: boolean;
  gaps: { path: string; count: number; reason: 'not crawled' | 'fetch failed' | 'ambiguous' }[];
}

export interface RequiredLink {
  path: string;
  head: Status | 'not requested';
  present: number;
  missing: string[];
  unverified: string[];
}

export interface Comparison {
  requiredLink?: RequiredLink;
  coverage: BaselineCoverage;
  added: Finding[];
  unchanged: number;
  resolved: Finding[];
  unverified: number;
}

export interface CrawlResult {
  pages: Page[];
  errors: number;
  warnings: number;
  durationMs: number;
  findings: Finding[];
  sharedBrokenLinks: { target: string; affectedPages: number }[];
  comparison?: Comparison;
}

export function findingsFor({ url }: Page, check: Exclude<Finding['check'], 'broken-links'>) {
  const findings: Finding[] = [];
  const add = (severity: Severity, message: string) =>
    findings.push({ url, check, severity, message });
  return { findings, add };
}
