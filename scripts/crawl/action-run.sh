#!/usr/bin/env bash
# Run qai crawl for the composite action. The API key is read from the environment only.
set -euo pipefail

cd "${GITHUB_ACTION_PATH:-.}"

if [ -n "${INPUT_API_URL:-}" ]; then
  export FIRECRAWL_API_URL="$INPUT_API_URL"
fi

report="${GITHUB_WORKSPACE:-.}/qai-crawl-report.md"
json="${GITHUB_WORKSPACE:-.}/qai-crawl-report.json"
args=(
  node src/index.js crawl "$INPUT_URL"
  --limit "${INPUT_LIMIT:-100}"
  --fail-on "${INPUT_FAIL_ON:-error}"
  --report "$report"
)

append_globs() {
  local flag="$1"
  local raw="$2"
  local part trimmed
  IFS=',' read -r -a parts <<< "$raw"
  for part in "${parts[@]}"; do
    trimmed="${part#"${part%%[![:space:]]*}"}"
    trimmed="${trimmed%"${trimmed##*[![:space:]]}"}"
    if [ -n "$trimmed" ]; then
      args+=("$flag" "$trimmed")
    fi
  done
}

if [ -n "${INPUT_INCLUDE:-}" ]; then
  append_globs --include "$INPUT_INCLUDE"
fi
if [ -n "${INPUT_EXCLUDE:-}" ]; then
  append_globs --exclude "$INPUT_EXCLUDE"
fi

set +e
"${args[@]}"
code=$?
set -e

if [ -f "$json" ]; then
  node - "$json" <<'NODE'
const fs = require('fs');
const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const lines = [
  `report-path=${report.reportPath}`,
  `errors=${report.errors}`,
  `warnings=${report.warnings}`,
];
fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
NODE
else
  {
    echo 'report-path='
    echo 'errors='
    echo 'warnings='
  } >> "${GITHUB_OUTPUT}"
fi

if [ "${INPUT_COMMENT:-false}" = "true" ] && [ -f "$report" ]; then
  REPORT_PATH="$report" node src/crawl/pr-comment.js || true
fi

exit "$code"
