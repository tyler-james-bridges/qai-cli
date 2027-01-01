import { lookup } from 'node:dns/promises';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import ipaddr from 'ipaddr.js';
import type { Page, Status } from './types';

async function head(url: URL, seed: URL): Promise<Status> {
  try {
    // Pin the checked address to the connection. Never follow a page's redirect into CI's network.
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const { address, family } = await lookup(host);
    const range = ipaddr.process(address).range();
    const localFixture = url.origin === seed.origin && ipaddr.isValid(host) && range === 'loopback';
    if (range !== 'unicast' && !localFixture) return null;
    const request = url.protocol === 'https:' ? https : http;
    return await new Promise<Status>((resolve, reject) => {
      const req = request(
        url,
        {
          method: 'HEAD',
          agent: false,
          family,
          lookup: (_name, _options, done) => done(null, address, family),
          signal: AbortSignal.timeout(10000),
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? null);
        },
      );
      req.on('error', reject);
      req.end();
    });
  } catch {
    return null;
  }
}

export async function linkStatuses(
  pages: Page[],
  seed: URL,
  checkExternal: boolean,
  requiredLink?: URL,
) {
  const statuses = new Map<string, Status>();
  for (const page of pages) statuses.set(page.finalUrl, page.status);
  for (const page of pages) statuses.set(page.url, page.status);
  // A scraped page can have followed redirects. Require a direct observation,
  // and only issue a HEAD if this exact URL actually occurs in the link list.
  if (requiredLink) statuses.delete(requiredLink.href);
  const pending = new Set<string>();
  for (const page of pages) {
    for (const link of page.links) {
      if (statuses.has(link) || (!checkExternal && new URL(link).origin !== seed.origin)) continue;
      pending.add(link);
    }
  }
  const queue = pending.values();
  async function worker() {
    for (const link of queue) statuses.set(link, await head(new URL(link), seed));
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return statuses;
}
