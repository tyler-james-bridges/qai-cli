const { isPlainObject } = require('../utils');
const { requireRecordedEvidence, makeEvidence, validateFixtureMetadata } = require('./common');

const fields = ['product', 'price', 'delivery'];

// An agent supplies pointers only. Resolve every value from the reviewed catalog.
function bindOffer(offers, pick, target) {
  const unknown = { status: 'needs_human_review', reason: 'Missing or ambiguous citations.' };
  if (!Array.isArray(offers) || !isPlainObject(pick) || Object.keys(pick).length !== 3) {
    return unknown;
  }
  const owners = {};
  const values = {};
  const lines = new Set();
  const ids = new Set();
  for (const offer of offers) {
    if (!isPlainObject(offer?.lines) || ids.has(offer.product)) return unknown;
    ids.add(offer.product);
    for (const key of fields) {
      const line = offer.lines[key];
      if (!Number.isSafeInteger(line) || line < 1 || lines.has(line) ||
        typeof offer[key] !== 'string' || !offer[key].trim()) return unknown;
      lines.add(line);
      if (pick[key] === line) {
        owners[key] = offer.product;
        values[key] = offer[key];
      }
    }
  }
  if (fields.some((key) => !owners[key])) return unknown;
  const expected = target ?? owners.product;
  const mismatches = fields.filter((key) => owners[key] !== expected);
  const status = mismatches.length ? 'fail' : 'pass';
  const reason = mismatches.length
    ? mismatches.map((key) => `${key} at L${pick[key]} belongs to ${owners[key]}.`).join(' ')
    : `All three citations belong to ${expected}.`;
  return { status, values, owners, mismatches, reason };
}

function collectOffer(check, context) {
  const loaded = requireRecordedEvidence(check, context.contractDir, check.type);
  if (loaded.status) return loaded;
  if (check.catalogSHA256 !== loaded.digest) {
    return makeEvidence(check, check.type, {
      status: 'needs_human_review', reason: 'Catalog differs from the reviewed snapshot.',
      humanAction: 'Restore the reviewed catalog or review the new snapshot first.',
      artifactDigest: loaded.digest,
    });
  }
  const meta = validateFixtureMetadata(check, loaded, check.type, context.now);
  if (meta.status) return meta;
  let pick;
  try {
    pick = JSON.parse(context.claim);
  } catch {
    pick = null;
  }
  const result = bindOffer(meta.payload.offers, pick, check.product);
  return makeEvidence(check, check.type, {
    source: meta.payload.source, locator: loaded.absolutePath, artifactDigest: loaded.digest,
    observedAt: meta.observedAt, freshUntil: meta.freshUntil,
    subject: { product: check.product, url: meta.payload.url },
    expected: check.product, observed: result.values, status: result.status,
    reason: result.reason,
    facts: { lines: pick, owners: result.owners, mismatches: result.mismatches },
    limitations: ['Only establishes citation ownership in this snapshot.'],
    humanAction: 'Supply one product, price and delivery line from the reviewed snapshot.',
  });
}

module.exports = { bindOffer, collectOffer };
