'use strict';

const fs = require('node:fs');
const path = require('node:path');

const marker = '<!-- qai-crawl-report -->';

if (require.main === module) {
  const { GITHUB_WORKSPACE, BASELINE } = process.env;
  try {
    const root = fs.realpathSync(GITHUB_WORKSPACE);
    if (path.isAbsolute(BASELINE)) throw new Error();
    const file = fs.realpathSync(path.resolve(root, BASELINE));
    const relative = path.relative(root, file);
    if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error();
    if (/[\r\n]/.test(file) || !fs.statSync(file).isFile()) throw new Error();
    process.stdout.write(file);
  } catch {
    console.error('Set baseline to a workspace-relative path to a previous qai-crawl.json.');
    process.exitCode = 2;
  }
}

function code(value, limit = 100) {
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}`|<>@\\]/gu, encodeURIComponent);
  return '`' + (text.length > limit ? text.slice(0, limit - 1) + '…' : text) + '`';
}

function link(label, url) {
  if (/^https:\/\/[\w.-]+(?::\d+)?\/[\w./~-]{1,512}$/.test(url)) return `[${label}](${url})`;
}

function address(value) {
  if (!URL.canParse(value)) return;
  const url = new URL(value);
  if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
}

function location(value, origin, limit) {
  const url = address(value);
  if (!url) return code('URL unavailable');
  return code(url.origin === origin ? url.pathname + url.search : url.href, limit);
}

function groupsFor(findings) {
  const groups = new Map();
  for (const { check, severity, message, target, url } of findings) {
    const reason = check === 'broken-links'
      ? message.match(/(HTTP \d{3}|request failed)\.?$/)?.[1] || 'Broken link'
      : message;
    const key = JSON.stringify([severity, check, target, reason]);
    if (!groups.has(key)) {
      groups.set(key, { severity, check, target, reason, sources: new Set(), count: 0, ambiguous: false });
    }
    const group = groups.get(key);
    group.count++;
    // Redaction can merge distinct source pages or distinct link destinations.
    if ((group.count > 1 && target?.includes('[REDACTED]')) ||
        (group.sources.has(url) && url.includes('[REDACTED]'))) {
      group.ambiguous = true;
    }
    group.sources.add(url);
  }
  return [...groups.values()].sort((a, b) =>
    a.severity === b.severity ? b.sources.size - a.sources.size : a.severity === 'error' ? -1 : 1,
  );
}

function evidence(group, origin) {
  const { target, reason } = group;
  return target ? `Broken link ${location(target, origin)} · ${code(reason)}` : code(reason);
}

function nextStep(group) {
  if (group.target) {
    if (group.ambiguous) return 'Check each affected page and destination, then rerun QAI.';
    return group.sources.size > 1
      ? 'Update the shared link or restore the route, then rerun QAI on the affected pages.'
      : 'Correct the link on the affected page or restore the destination, then rerun QAI.';
  }
  if (group.check === 'http-status') return 'Check the page response and redirects, then rerun QAI.';
  if (group.check === 'performance') return 'Check the page against its performance budget and rerun QAI.';
  return 'Correct the reported page content or metadata, then rerun QAI.';
}

function renderComment(report, { status, failOn = 'error', headSha, commitUrl, artifactUrl, runUrl }) {
  const sha = /^[a-f0-9]{7,64}$/i.test(headSha) && code(headSha.slice(0, 7));
  const footer = [
    sha && `PR head ${link(sha, commitUrl) || sha}`,
    link('Download reports', artifactUrl),
    link('Workflow run', runUrl),
  ].filter(Boolean).join(' · ');
  const lines = [marker];
  if (!report?.pages?.length || ![0, 1].includes(status)) {
    lines.push('## QAI · Audit incomplete', '',
      'No usable report was produced. Check the workflow logs and rerun QAI.');
  } else {
    const { comparison, findings, pages, errors, warnings } = report;
    const origin = address(pages[0].url)?.origin;
    const coverage = comparison?.coverage;
    const partial = coverage?.gaps.length;
    const title = status === 1 ? 'Site check failed' :
      failOn === 'never' ? 'Report only' : partial ? 'Partial coverage' : 'Site check passed';
    const scope = comparison ? 'new findings' : 'all findings';
    const threshold = failOn === 'never' ? 'Threshold disabled' :
      `Fail on ${failOn === 'warn' ? 'warnings or errors' : 'errors'} (${scope})`;
    lines.push(`## QAI · ${title}`, '', [
      origin && `Preview ${code(origin)}`,
      `${pages.length} page${pages.length === 1 ? '' : 's'}`,
      threshold,
    ].filter(Boolean).join(' · '), '');
    if (comparison) {
      const { added, unchanged, resolved, unverified } = comparison;
      lines.push(`Since baseline · **${added.length} new** · ${unchanged} existing` +
        ` · ${resolved.length} fixed` +
        (unverified ? ` · ${unverified} unverified` : ''));
    } else {
      lines.push(`**${errors} error${errors === 1 ? '' : 's'}** · ${warnings} warning` +
        (warnings === 1 ? '' : 's') + ' · No baseline');
    }

    const unavailable = pages.filter((page) => page.status === null).length;
    if (partial) {
      const policy = coverage.required && failOn !== 'never' ? ' · Full coverage required' : '';
      const noun = coverage.total === 1 ? 'page' : 'pages';
      lines.push('', `**${coverage.checked} of ${coverage.total} baseline ${noun} checked**${policy}`);
      for (const gap of coverage.gaps.slice(0, 3)) {
        lines.push(`- ${code(gap.path)} · ${gap.reason}`);
      }
      if (partial > 3) lines.push(`- ${partial - 3} more paths in the report`);
    } else if (coverage) {
      lines.push('', `All ${coverage.total} baseline ${coverage.total === 1 ? 'page' : 'pages'} checked.`);
    }
    if (unavailable) lines.push('', `QAI could not fetch ${unavailable} of ${pages.length} pages.`);
    const groups = groupsFor(comparison?.added ?? findings);
    if (groups.length) {
      lines.push('', `| Severity | ${comparison ? 'New finding' : 'Finding'} | Affected pages |`,
        '| --- | --- | --- |');
      for (const group of groups.slice(0, 4)) {
        const { severity, sources } = group;
        const paths = [...sources].slice(0, 3).map((url) => location(url, origin, 64));
        const count = group.ambiguous
          ? `**${group.count} findings** · Redacted URLs may differ · `
          : sources.size > 3 ? `**${sources.size}** including ` : '';
        const level = severity === 'error' ? 'Error' : 'Warning';
        lines.push(`| ${level} | ${evidence(group, origin)} | ${count}${paths.join(', ')} |`);
      }
      if (groups.length > 4) lines.push('', `Showing 4 of ${groups.length} grouped findings.`);
      lines.push('', `**Next step**  \n${nextStep(groups[0])}`);
    } else if (partial) {
      lines.push('', 'Check the map, filters and page limit before rerunning the comparison.');
    } else if (comparison?.unverified) {
      lines.push('', 'Rerun QAI with the same page coverage to verify the remaining findings.');
    } else if (comparison?.unchanged) {
      lines.push('', 'No new findings. Review the existing findings in the full report.');
    } else if (comparison) {
      lines.push('', 'No new findings on the pages checked.');
    } else {
      lines.push('', 'No findings. Save `qai-crawl.json` as the baseline for the next check.');
    }
  }
  if (footer) lines.push('', footer);
  return lines.join('\n');
}

async function publishComment(github, context, env) {
  const { repo, issue, payload, runId, serverUrl } = context;
  const base = `${serverUrl}/${repo.owner}/${repo.repo}`;
  const headSha = payload.pull_request.head.sha;
  let report;
  if (env.REPORT_JSON) {
    try {
      report = JSON.parse(fs.readFileSync(env.REPORT_JSON, 'utf8'));
    } catch {
      // A failed report write should replace a stale verdict on the PR.
      report = null;
    }
  }
  const body = renderComment(report, {
    status: env.AUDIT_STATUS === '0' ? 0 : env.AUDIT_STATUS === '1' ? 1 : undefined,
    failOn: env.FAIL_ON,
    headSha,
    commitUrl: `${base}/commit/${headSha}`,
    artifactUrl: env.ARTIFACT_URL,
    runUrl: `${base}/actions/runs/${runId}`,
  });
  const api = github.rest.issues;
  const params = { ...repo, issue_number: issue.number };
  const pages = github.paginate.iterator(api.listComments, { ...params, per_page: 100 });
  let prior;
  for await (const { data } of pages) {
    prior = data.find((comment) =>
      comment.user?.login === 'github-actions[bot]' && comment.body?.split('\n', 1)[0] === marker,
    );
    if (prior) break;
  }
  const current = await github.rest.pulls.get({ ...repo, pull_number: issue.number });
  if (current.data.head.sha !== headSha) return;
  if (prior) return api.updateComment({ ...repo, comment_id: prior.id, body });
  return api.createComment({ ...params, body });
}

module.exports = { renderComment, publishComment };
