import { createHmac, randomBytes } from 'node:crypto';
import { CrawlError } from './options';
import type { CrawlResult, Page } from './types';

export interface UrlProof {
  nonce: string;
  tags: string[];
  seal: string;
}

export function comparisonKey(value: string | undefined, apiKey: string) {
  if (!value) return;
  if (!/^[a-f0-9]{64}$/i.test(value) || value.toLowerCase() === apiKey.toLowerCase()) {
    throw new CrawlError('Use a separate random 32-byte hex QAI_COMPARISON_KEY or unset it.');
  }
  return Buffer.from(value, 'hex');
}

function sign(key: Buffer, ...parts: unknown[]) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['qai-url-v1', ...parts]))
    .digest('hex');
}

export function route(url: string, source: string) {
  const parsed = new URL(url);
  return parsed.origin === new URL(source).origin ? parsed.pathname + parsed.search : parsed.href;
}

// The display name is only a lookup key. If distinct URLs collapse to one label,
// neither is safe to match, including when the failing link moved within the group.
export function maskedRoutes(pages: Page[], clean: (s: string) => string) {
  const routes = new Map<string, string | null>();
  for (const page of pages) {
    for (const url of [page.url, ...page.links]) {
      const visible = clean(url);
      if (!visible.includes('[REDACTED]')) continue;
      const name = route(visible, page.url);
      const value = route(url, page.url);
      const prior = routes.get(name);
      routes.set(name, prior === undefined || prior === value ? value : null);
    }
  }
  return routes;
}

export function urlProof(
  key: Buffer,
  routes: ReturnType<typeof maskedRoutes>,
  report: CrawlResult,
): UrlProof {
  const nonce = randomBytes(16).toString('hex');
  const tags: string[] = [];
  for (const [name, value] of routes) {
    if (value !== null) tags.push(sign(key, 'route', nonce, name, value));
  }
  return { nonce, tags, seal: sign(key, 'set', nonce, tags, report.pages, report.findings) };
}

export function readProof(key: Buffer, data: Record<string, unknown>): UrlProof | undefined {
  const proof = data.urlProof;
  if (
    !proof ||
    typeof proof !== 'object' ||
    !('nonce' in proof) ||
    !('tags' in proof) ||
    !('seal' in proof)
  )
    return;
  const { nonce, tags, seal } = proof;
  if (
    typeof nonce !== 'string' ||
    !/^[a-f0-9]{32}$/.test(nonce) ||
    !Array.isArray(tags) ||
    !tags.every((t) => typeof t === 'string' && /^[a-f0-9]{64}$/.test(t)) ||
    seal !== sign(key, 'set', nonce, tags, data.pages, data.findings)
  )
    return;
  return { nonce, tags, seal };
}

export function verifyRoutes(
  key: Buffer,
  routes: ReturnType<typeof maskedRoutes>,
  proof: UrlProof,
) {
  const { nonce, tags } = proof;
  const known = new Set(tags);
  const matches = new Set<string>();
  for (const [name, value] of routes) {
    if (value !== null && known.has(sign(key, 'route', nonce, name, value))) matches.add(name);
  }
  return matches;
}
