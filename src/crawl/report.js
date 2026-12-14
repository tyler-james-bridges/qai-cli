const fs = require('fs');
const path = require('path');
const { redactText } = require('./redact');

const CHECK_ORDER = [
  'broken-links',
  'http-status',
  'missing-content',
  'performance',
  'seo-basics',
];

function exitCodeFor(findings, failOn) {
  const errors = findings.filter((finding) => finding.severity === 'error').length;
  const warnings = findings.filter((finding) => finding.severity === 'warn').length;
  if (failOn === 'never') return { exitCode: 0, errors, warnings };
  if (failOn === 'warn') {
    return { exitCode: errors + warnings > 0 ? 1 : 0, errors, warnings };
  }
  return { exitCode: errors > 0 ? 1 : 0, errors, warnings };
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function summaryLine(report) {
  const pages = report.pages.length === 1 ? '1 page' : `${report.pages.length} pages`;
  const errors = report.errors === 1 ? '1 error' : `${report.errors} errors`;
  const warnings = report.warnings === 1 ? '1 warning' : `${report.warnings} warnings`;
  return `${report.url} - ${pages}, ${errors}, ${warnings}, ${formatDuration(report.durationMs)}`;
}

function cell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function jsonPathFor(reportPath) {
  if (reportPath.endsWith('.md')) return `${reportPath.slice(0, -3)}.json`;
  return `${reportPath}.json`;
}

function renderMarkdown(report) {
  const lines = [
    '# qai crawl',
    '',
    summaryLine(report),
    '',
    '## Failing pages',
    '',
  ];
  const failing = report.pages
    .map((page) => {
      const pageFindings = report.findings.filter((finding) => finding.url === page.url);
      return {
        url: page.url,
        errors: pageFindings.filter((finding) => finding.severity === 'error').length,
        warnings: pageFindings.filter((finding) => finding.severity === 'warn').length,
      };
    })
    .filter((page) => page.errors + page.warnings > 0)
    .sort((left, right) => right.errors - left.errors || right.warnings - left.warnings);

  if (failing.length === 0) {
    lines.push('No failing pages.', '');
  } else {
    lines.push('| Page | Errors | Warnings |', '| --- | ---: | ---: |');
    for (const page of failing) {
      lines.push(`| ${cell(page.url)} | ${page.errors} | ${page.warnings} |`);
    }
    lines.push('');
  }

  for (const check of CHECK_ORDER) {
    lines.push(`## ${check}`, '');
    const group = report.findings.filter((finding) => finding.check === check);
    if (group.length === 0) {
      lines.push('No findings.', '');
      continue;
    }
    for (const finding of group) {
      lines.push(`- **${finding.severity}** \`${finding.url}\` - ${finding.message}`);
    }
    lines.push('');
  }

  if (report.exitCode === 0) {
    lines.push(`No findings at or above fail-on (${report.failOn}). Audit passed.`);
  } else {
    lines.push(
      `Findings meet fail-on (${report.failOn}), so this audit exits ${report.exitCode}. ` +
        'Fix those findings or pass --fail-on warn or --fail-on never.',
    );
  }
  lines.push('');
  return lines.join('\n');
}

function writeOutputs(report, markdown, secrets) {
  const cleanMarkdown = redactText(markdown, secrets);
  const cleanJson = redactText(`${JSON.stringify(report, null, 2)}\n`, secrets);
  fs.mkdirSync(path.dirname(path.resolve(report.reportPath)), { recursive: true });
  fs.writeFileSync(report.reportPath, cleanMarkdown);
  fs.writeFileSync(report.jsonPath, cleanJson);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${cleanMarkdown}`);
  }
  return { markdown: cleanMarkdown, json: cleanJson };
}

module.exports = {
  CHECK_ORDER,
  exitCodeFor,
  jsonPathFor,
  renderMarkdown,
  summaryLine,
  writeOutputs,
};
