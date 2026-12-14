const { passesGlobs } = require('./glob');

function normalizeUrl(value) {
  const url = new URL(value);
  url.hash = '';
  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  return url.toString();
}

function sameHost(left, right) {
  return new URL(left).hostname === new URL(right).hostname;
}

function pathDepth(seed, urlString) {
  const seedParts = new URL(seed).pathname.split('/').filter(Boolean);
  const pageParts = new URL(urlString).pathname.split('/').filter(Boolean);
  const prefixed = seedParts.every((part, index) => pageParts[index] === part);
  if (!prefixed) return pageParts.length;
  return pageParts.length - seedParts.length;
}

function isSelected(seed, candidate, options) {
  let normalized;
  try {
    normalized = normalizeUrl(candidate);
  } catch {
    return false;
  }
  if (!sameHost(normalized, seed)) return false;
  if (options.maxDepth != null && pathDepth(seed, normalized) > options.maxDepth) return false;
  return passesGlobs(normalized, options.include, options.exclude);
}

function selectUrls(seed, discovered, options) {
  const seen = new Set();
  const selected = [];
  const candidates = [seed, ...(discovered || [])];
  for (const candidate of candidates) {
    if (!isSelected(seed, candidate, options)) continue;
    const normalized = normalizeUrl(candidate);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    selected.push(normalized);
    if (selected.length >= options.limit) break;
  }
  return selected;
}

module.exports = {
  isSelected,
  normalizeUrl,
  pathDepth,
  sameHost,
  selectUrls,
};
