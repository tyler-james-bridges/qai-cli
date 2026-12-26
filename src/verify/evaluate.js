const { countStatuses } = require('./utils');

function aggregateStatus(items) {
  if (items.some((item) => item.status === 'fail')) return 'fail';
  if (items.some((item) => item.status === 'needs_human_review')) {
    return 'needs_human_review';
  }
  return 'pass';
}

function aggregateCriterionStatus(evidence) {
  const independent = evidence.filter((item) => item.collector !== 'claim.coverage');
  const claimCoverage = evidence.filter((item) => item.collector === 'claim.coverage');
  if (independent.some((item) => item.status === 'fail')) return 'fail';
  if (independent.length === 0) return 'needs_human_review';
  if (independent.some((item) => item.status === 'needs_human_review')) {
    return 'needs_human_review';
  }
  if (claimCoverage.some((item) => item.status === 'needs_human_review')) {
    return 'needs_human_review';
  }
  return 'pass';
}

// A shared Git revision can identify different working copies. Keep each observation
// intact, but don't combine passing browser checks without a common content hash.
function snapshotConflict(evidenceByCriterion) {
  const records = [...evidenceByCriterion.values()].flat()
    .filter((item) => item.collector === 'browser.journey' && item.status === 'pass');
  if (records.length < 2) return null;
  const hashes = records.map((item) => item.subject?.snapshotSHA256);
  if (hashes.some((hash) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) {
    return 'Missing or invalid snapshot hash across browser checks.';
  }
  if (new Set(hashes).size !== 1) return 'Browser checks passed on different site snapshots.';
  return null;
}

function evaluateCriteria(contract, evidenceByCriterion) {
  const conflict = snapshotConflict(evidenceByCriterion);
  return contract.criteria.map((criterion) => {
    const evidence = evidenceByCriterion.get(criterion.id) || [];
    let status = evidence.length === 0 ? 'needs_human_review' : aggregateCriterionStatus(evidence);
    const failing = evidence.filter((item) => item.status === 'fail');
    const unresolved = evidence.filter((item) => item.status === 'needs_human_review');
    let reason;
    let humanAction = null;

    if (status === 'pass' && conflict && evidence.some((e) => e.collector === 'browser.journey')) {
      status = 'needs_human_review';
      reason = conflict;
      humanAction = 'Record all browser checks against one unchanged site snapshot.';
    } else if (status === 'fail') {
      reason = failing.map((item) => item.reason).join(' ');
    } else if (status === 'needs_human_review') {
      reason =
        unresolved
          .filter(
            (item) =>
              item.collector !== 'claim.coverage' ||
              (item.observed?.missing?.length || 0) > 0 ||
              (item.facts?.contradicted?.length || 0) > 0,
          )
          .map((item) => item.reason)
          .join(' ') || 'No supported independent evidence was collected for this criterion.';
      humanAction =
        unresolved
          .filter(
            (item) =>
              item.collector !== 'claim.coverage' ||
              (item.observed?.missing?.length || 0) > 0 ||
              (item.facts?.contradicted?.length || 0) > 0,
          )
          .map((item) => item.humanAction)
          .filter(Boolean)
          .join(' ') || 'Collect independent evidence for this criterion.';
    } else {
      const independentCount = evidence.filter((item) => item.collector !== 'claim.coverage').length;
      reason = `All ${independentCount} declared independent checks passed.`;
      humanAction = null;
    }

    return {
      id: criterion.id,
      text: criterion.text,
      required: criterion.required,
      status,
      expected: evidence.map((item) => ({ check: item.id, value: item.expected })),
      observed: evidence.map((item) => ({ check: item.id, value: item.observed })),
      reason,
      humanAction,
      evidence,
    };
  });
}

function evaluate(contract, evidenceByCriterion) {
  const criteria = evaluateCriteria(contract, evidenceByCriterion);
  const verdict = aggregateStatus(criteria);
  const counts = countStatuses(criteria);
  const reasonCodes = criteria
    .filter((criterion) => criterion.status !== 'pass')
    .map((criterion) => `${criterion.status.toUpperCase()}:${criterion.id}`);

  return { verdict, counts, criteria, reasonCodes };
}

module.exports = {
  aggregateCriterionStatus,
  aggregateStatus,
  evaluate,
  evaluateCriteria,
};
