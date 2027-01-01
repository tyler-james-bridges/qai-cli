const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { prepare, requireInput, readBlob } = require('./inputs');
const { runSuite } = require('./runner');
const { EXIT_CODES } = require('../verify');
const { redact } = require('../verify/redact');
const { sha256 } = require('../verify/utils');

function compare(previous, current) {
  const changes = { lost: [], gained: [], incomplete: [] };
  for (const entry of current.results) {
    const prior = previous.results.find((row) => row.id === entry.id);
    if (prior?.status === 'caught' && entry.status === 'missed') changes.lost.push(entry.id);
    if (prior?.status === 'missed' && entry.status === 'caught') changes.gained.push(entry.id);
    if (entry.status === 'review' || prior?.status === 'review') changes.incomplete.push(entry.id);
  }
  return changes;
}

function brief(report) {
  const { suite, current, fingerprint, verdict } = report;
  return {
    verdict, fingerprint, edit: suite,
    instruction: 'Change only the test. Exercise the public behavior and assert the exact outcome.',
    gate: 'Keep the clean suite green and catch each fault twice on the same frozen inputs.',
    stop: 'If the control breaks or the evidence changes, stop and request review.',
    issues: current.results.filter((r) => r.status !== 'caught').map((r) =>
      ({ id: r.id, behavior: r.behavior, status: r.status, reason: r.reason })),
    controlError: current.error || report.previous.error || null,
  };
}

function summary(report) {
  const { previous, current, verdict, changes } = report;
  const text = (s) => String(s).replace(/[\p{Cc}\p{Cf}`|]/gu, ' ')
    .replace(/[<>&*_[\]\\]/g, (ch) => `&#${ch.charCodeAt(0)};`).slice(0, 320);
  const outcome = (r) => r.error ? r.error : `${r.tests.length} passed twice`;
  const heading = { pass: 'All checked failures caught', fail: 'A broken change passed',
    needs_human_review: 'Evidence incomplete' };
  const rows = [
    `## QAI · ${heading[verdict]}`, '',
    `Healthy code: ${text(outcome(previous))} on the base. ` +
      `${text(outcome(current))} on the candidate.`,
    '', `Test file: \`${report.suite}\``,
  ];
  if (changes.lost.length) rows.push('', `**Lost protection:** ${changes.lost.join(', ')}`);
  if (changes.gained.length) rows.push('', `**New protection:** ${changes.gained.join(', ')}`);
  if (current.results.length) rows.push('',
    `| Failure | Base ${report.base.slice(0, 8)} | Candidate | Evidence |`,
    '| --- | --- | --- | --- |');
  for (const item of current.results) {
    const base = previous.results.find((r) => r.id === item.id);
    const test = item.assertions.find((a) => a.name === item.witness) || item.assertions[0];
    const ref = item.kind === 'history' ? `Git ${item.revision.slice(0, 8)}` : 'Injected';
    const detail = item.status === 'caught' ? `Assertion at line ${test.line}` : text(item.reason);
    rows.push(`| ${text(item.behavior)} (${ref}) | ${base?.status || 'unknown'} | ` +
      `**${item.status}** | ${detail} |`);
  }
  rows.push('', `Frozen inputs: \`${report.fingerprint}\``);
  return rows.join('\n') + '\n';
}

async function guard({ config = 'qai.guard.json', base, candidate, against } = {}) {
  const input = prepare(fs.readFileSync(config, 'utf8'));
  const { reference, suite, source, fingerprint, files, target } = input;
  const baseline = base ?? reference;
  const testBytes = readBlob(baseline, suite);
  if (candidate) input.testBytes = readBlob(candidate, suite);
  let recheck;
  if (against) {
    const prior = JSON.parse(fs.readFileSync(against, 'utf8'));
    const matches = prior.version === 1 && prior.fingerprint === fingerprint &&
      prior.base === baseline && prior.previous?.suiteHash === sha256(testBytes);
    requireInput(matches, 'Replay inputs changed. Restore the cases, runner, lockfile and reference.');
    const earlier = prior.current?.results;
    const pinned = Array.isArray(earlier) && earlier.length === input.cases.length &&
      input.cases.every((entry, i) => earlier[i]?.id === entry.id &&
        earlier[i].moduleHash === sha256(entry.bytes));
    requireInput(pinned, 'Cannot match earlier challenge results.');
    recheck = prior.current;
  }
  const [previous, current] = await Promise.all([
    runSuite({ ...input, testBytes }), runSuite(input),
  ]);
  const changes = compare(previous, current);
  const incomplete = current.error || previous.error || changes.incomplete.length;
  const verdict = incomplete ? 'needs_human_review'
    : current.results.some((r) => r.status === 'missed') ? 'fail' : 'pass';
  return redact({ version: 1, reference, suite, source, base: baseline, candidate, fingerprint,
    cleanModuleHash: sha256(files.get(target)), node: process.version, verdict,
    previous, current, changes,
    recheck: recheck && { from: recheck.suiteHash, ...compare(recheck, current) } });
}

async function runGuard(args) {
  const string = { type: 'string' };
  const { values } = parseArgs({ args, options: {
    config: string, base: string, candidate: string, out: string, against: string,
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log(`qai guard [--config qai.guard.json] [--base <full SHA>] [--json]
  --out <new-dir>        Save review.md, report.json and a test-only repair brief
  --against <report>     Require the previous run's frozen inputs before a recheck
  --base <full SHA>      Compare with this test revision (default: reference)
  --candidate <full SHA> Read the proposed test from Git instead of the working tree
Runs trusted Node tests in temporary directories. Requires local Git history.
0 caught all, 1 missed a fault, 2 inconclusive, 3 bad input or infrastructure.`);
    return;
  }
  const report = await guard(values);
  if (values.out) {
    fs.mkdirSync(values.out, { mode: 0o700 });
    const save = (file, content) => fs.writeFileSync(path.join(values.out, file), content,
      { flag: 'wx' });
    save('review.md', summary(report));
    save('report.json', JSON.stringify(report, null, 2) + '\n');
    save('repair.json', JSON.stringify(brief(report), null, 2) + '\n');
  }
  process.stdout.write(values.json ? JSON.stringify(report) + '\n' : summary(report));
  process.exitCode = EXIT_CODES[report.verdict];
}

module.exports = { guard, runGuard, compare };
