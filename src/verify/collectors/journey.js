const { isPlainObject } = require('../utils');
const { makeEvidence, requireRecordedEvidence, validateFixtureMetadata } = require('./common');

function httpStatus(value) {
  return Number.isInteger(value) && value >= 100 && value <= 599;
}

function assess(row, check) {
  if (row.error || row.accessible === false || !httpStatus(row.sourceStatus)) {
    return ['review', 'Incomplete browser observation'];
  }
  if (row.sourceStatus !== 200) return ['fail', `Source returned HTTP ${row.sourceStatus}`];
  if (row.linkCount === 0) return ['fail', `No ${check.link} link`];
  if (row.linkCount !== 1) return ['review', 'No unique link observation'];
  if (row.linkVisible === false) return ['fail', `Hidden ${check.link} link`];
  if (typeof row.finalUrl !== 'string' || !URL.canParse(row.finalUrl) || !httpStatus(row.status)) {
    return ['review', 'Incomplete navigation evidence'];
  }
  if (row.status !== 200) return ['fail', `Destination returned HTTP ${row.status}`];
  if (row.finalUrl !== check.destination) return ['fail', `Landed on ${row.finalUrl}`];
  if (!Array.isArray(row.visibleLines) || !row.visibleLines.every((s) => typeof s === 'string')) {
    return ['review', 'Visible text was not recorded'];
  }
  const missing = check.requiredLines.filter((line) => !row.visibleLines.includes(line));
  if (row.paint !== undefined) {
    if (!Array.isArray(row.paint)) return ['review', 'Invalid text paint evidence'];
    const uncertain = new Set();
    for (const line of check.requiredLines) {
      const measurements = row.paint.filter((item) => item?.line === line);
      if (!measurements.length && missing.includes(line)) continue;
      const [measurement] = measurements;
      if (measurements.length === 1 && measurement.status === 'fail') {
        return ['fail', `Missing visible text: ${line}. ${measurement.reason}`];
      }
      if (measurements.length !== 1 || measurement.status !== 'pass' ||
          !Number.isInteger(measurement.pixels) || measurement.pixels < 1) uncertain.add(line);
    }
    if (uncertain.size && missing.every((line) => uncertain.has(line))) {
      return ['review', `Cannot confirm painted text: ${[...uncertain].join(', ')}`];
    }
  }
  return missing.length ? ['fail', `Missing visible text: ${missing.join(', ')}`] : ['pass'];
}

module.exports = function collectJourney(check, context) {
  const loaded = requireRecordedEvidence(check, context.contractDir, check.type);
  const metadata = validateFixtureMetadata(check, loaded, check.type, context.now);
  if (metadata.status === 'needs_human_review') return metadata;
  const { payload, observedAt, freshUntil } = metadata;
  const details = {
    source: 'recorded browser',
    locator: loaded.absolutePath,
    artifactDigest: loaded.digest,
    observedAt,
    freshUntil,
    subject: { revision: payload.revision, link: payload.link, viewport: payload.viewport,
      snapshotSHA256: payload.snapshotSHA256 },
    expected: {
      sources: check.sources.length,
      link: check.link,
      destination: check.destination,
      requiredLines: check.requiredLines,
      viewport: check.viewport,
    },
    humanAction: 'Record the missing or ambiguous journeys on the target revision and retry.',
  };
  if (check.viewport && (payload.viewport?.width !== check.viewport.width ||
    payload.viewport?.height !== check.viewport.height)) {
    return makeEvidence(check, check.type, {
      ...details, status: 'needs_human_review',
      reason: 'Browser recording does not match the required viewport.',
    });
  }
  if (
    payload.error || payload.accessible === false || payload.link !== check.link ||
    payload.revision !== context.contract.revision || !Array.isArray(payload.journeys)
  ) {
    return makeEvidence(check, check.type, {
      ...details,
      status: 'needs_human_review',
      reason: 'No usable browser recording for this revision and link.',
    });
  }

  // Only the reviewed contract defines coverage. Repeated rows never replace missing sources.
  const rows = new Map(check.sources.map((source) => [source, []]));
  const failures = [];
  const gaps = [];
  for (const row of payload.journeys) {
    if (isPlainObject(row) && rows.has(row.source)) rows.get(row.source).push(row);
    else gaps.push('Unexpected or invalid source');
  }
  let passed = 0;
  for (const [source, entries] of rows) {
    if (entries.length !== 1) {
      gaps.push(`${source}: ${entries.length} observations`);
      continue;
    }
    const [result, reason] = assess(entries[0], check);
    if (result === 'pass') passed++;
    else if (result === 'fail') failures.push(`${source}: ${reason}`);
    else gaps.push(`${source}: ${reason}`);
  }
  const status = failures.length ? 'fail' : gaps.length ? 'needs_human_review' : 'pass';
  return makeEvidence(check, check.type, {
    ...details,
    status,
    observed: { passed, failed: failures.length, gaps: gaps.length },
    reason: failures[0] || gaps[0] || `All ${passed} journeys reached the required content.`,
    facts: { failures, gaps },
    limitations: gaps.length ? [gaps[0]] : [],
  });
};
