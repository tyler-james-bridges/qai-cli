# qai

Find what a PR broke on pages you didn't touch. QAI uses Firecrawl to compare a preview with a trusted deployment, group broken links by destination and flag pages the preview missed. `qai check` still works on a single URL without an API key.

[![npm version](https://img.shields.io/npm/v/qai-cli)](https://www.npmjs.com/package/qai-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Lint](https://github.com/tyler-james-bridges/qai-cli/actions/workflows/lint.yml/badge.svg)](https://github.com/tyler-james-bridges/qai-cli/actions/workflows/lint.yml)

[Review a preview with Firecrawl](docs/firecrawl-preview.md) · [See the five-page hosted run](https://github.com/tyler-james-bridges/qai-cli/actions/runs/49661921180/job/152962561705) · [Add the GitHub Action](#github-action-for-previews)

## Try the 100-page demo without a key

Start with Node 20+ and npm 10+. The demo runs the checkout's CLI against two local servers that stand in for production and a PR preview. It needs no API key, Firecrawl credits, global install or browser download.

```bash
git clone --branch main --single-branch https://github.com/tyler-james-bridges/qai-cli.git
cd qai-cli
npm ci
npm run demo:crawl
```

Open the `file:` URL printed at the end, or open `index.html` in the printed directory. Follow **Preview** and select `/guide/1`. The guide still returns 200 and its HTML matches production byte for byte. Its **Pricing** link now returns 404.

| Snapshot | What to check | CLI exit |
| --- | --- | --- |
| Production (`main.html`) | All 100 guides link to a working `/pricing` route | `0` |
| Preview (`before.html`) | One 404 on `/pricing` causes 100 new findings | `1` |
| Repair (`after.html`) | Restoring `/pricing` resolves all 100 findings | `0` |

**The blocked preview is intentional.** The demo command exits `0` only if all three audits match the expected results. The local Firecrawl v2 adapter supplies page data. QAI sends one real HEAD request to `/pricing` per audit. The servers stop when the demo finishes. Keep the HTML files together to review them offline, or run `npm run demo:crawl` again for a fresh directory.

![QAI groups 100 new findings under one shared destination, /pricing, with the source pages and HTTP 404 evidence.](docs/crawl-preview.png)

## Install

```bash
npm install -g qai-cli
```

The global install provides the published release. Use `node src/index.js` in place of `qai` for the crawl commands from the checkout above:

```bash
node src/index.js crawl --help
```

## What did this preview break?

Compare a pull request with the last good deploy. The check fails for new findings at your threshold. It keeps existing issues in the report so the team can address them separately.

```bash
# Save evidence from the trusted deploy. Set FIRECRAWL_API_KEY first.
node src/index.js crawl "$PRODUCTION_URL" --json main.json --report main.md --fail-on never

# Review only regressions on the preview.
node src/index.js crawl "$PREVIEW_URL" --baseline main.json --require-coverage --html review.html
```

Open `review.html` locally. A link shared across pages can cause many errors. Start with the destination and use its source pages to reproduce the problem. If the preview skips a page, QAI names it. `--require-coverage` blocks the check until every baseline page has an HTTP result.

[Try the keyless demo](#try-the-100-page-demo-without-a-key) or [add the check to a PR](#github-action-for-previews).

## Check a live URL

`qai check` GETs the URL. If you pass a site root, it also GETs `/api/health`. It records status, content-type, and a body snippet, then applies a built-in health contract.

```bash
qai check https://canary.0x402.sh
qai check https://canary.0x402.sh/api/health
qai check https://ack-onchain.dev/api/health
qai https://canary.0x402.sh/api/health
```

A bare URL is the same as `check`. JSON health with `status` matching `healthy` or `operational*` is a pass. HTML where JSON health was expected needs review. HTTP 5xx or an unreachable host fails.

`https://morsel.0x402.sh/api/health` currently returns HTML from a catch-all route, so `qai check` exits 2 (`NEEDS HUMAN REVIEW`). That is the intended result until that path serves JSON.

```bash
qai check https://example.com/api/health --json
qai check https://example.com/api/health --out report.txt
```

## Audit a site or PR preview

### Run a live audit

Set `FIRECRAWL_API_KEY` in your environment. Use a public URL that Firecrawl can reach. Start with a small limit to control credit use.

```bash
qai crawl https://example.com --limit 1
qai crawl https://preview.example.org --include '/docs/**' --exclude '/docs/drafts/**' --fail-on warn
```

Open `qai-crawl-report.md` for the failing pages and findings. `qai-crawl.json` includes the page evidence. Each run replaces both files. The command exits `0` below the threshold, `1` when findings meet it, and `2` for input, service or output failures. `--fail-on never` still exits `2` for tool errors.

| Flag | Default | Meaning |
| --- | --- | --- |
| `--limit <n>` | `100` | Maximum pages after filtering and deduplication |
| `--max-depth <n>` | `3` | Maximum path segments, starting at `0` for `/` |
| `--include <glob>` | All paths | Only scrape matching paths |
| `--exclude <glob>` | None | Skip matching paths, even if included |
| `--check-external` | Off | Also check external links with HEAD |
| `--fail-on <level>` | `error` | `error`, `warn` (includes errors), or `never` |
| `--report <path>` | `qai-crawl-report.md` | Markdown destination |
| `--json <path>` | `qai-crawl.json` | JSON destination |
| `--html <path>` | Off | Standalone interactive report |
| `--baseline <path>` | Off | Earlier JSON report. Apply `--fail-on` only to new findings |
| `--require-coverage` | Off | With `--baseline`, also fail for missed, unavailable or ambiguous pages |
| `--timeout <duration>` | `120s` | Total deadline in `ms`, `s` or `m` |
| `--budget-ms <n>` | `3000` | Response time budget per page |

| Check | Errors | Warnings |
| --- | --- | --- |
| `broken-links` | Failed internal links or HTTP 4xx/5xx | Broken external links when enabled |
| `http-status` | Failed page or non-2xx response | More than two redirects |
| `missing-content` | Fewer than 200 markdown characters or missing title | Missing description, missing or multiple h1s, duplicate titles |
| `performance` | Response over twice the budget | Response over budget or HTML over 2 MiB |
| `seo-basics` | None | `noindex` on a 200 page, missing canonical or missing `lang` |

Performance findings use crawl-time signals, not Lighthouse scores. The CLI skips unavailable timings and redirect counts. See [how discovery and link checks work](docs/crawl.md).

### GitHub Action for previews

Save `FIRECRAWL_API_KEY` as an Actions secret. Add this step after your preview deploys. The example pins the first merged crawl implementation. Replace the SHA with a newer reviewed commit when upgrading. Use `tyler-james-bridges/qai-cli@v3` only after a maintainer creates that ref.

```yaml
- uses: tyler-james-bridges/qai-cli@f5e625848efd5fa915ef6546a6ab2c7d30bd339e
  with:
    url: ${{ steps.preview.outputs.url }}
    firecrawl-api-key: ${{ secrets.FIRECRAWL_API_KEY }}
    fail-on: error
```

The action uploads HTML, Markdown and JSON and writes the step summary before applying the threshold. Optional inputs: `baseline`, `require-coverage`, `limit`, `include`, `exclude`, `fail-on` and `comment`. To gate only new findings, supply the workspace path to a trusted baseline JSON file. Add `require-coverage: true` to block incomplete comparisons. Set `comment: true` and grant `pull-requests: write` to update one comment on `pull_request`. The outputs `errors` and `warnings` count all current findings. `report-path` points to Markdown.

## Replay a verification contract

`qai verify` is the advanced path. It scores an agent's completion claim against a reviewed JSON contract and independently collected, read-only evidence. HTTP collectors in this path still use recorded fixtures (`check.evidence`). They do not fetch live URLs. Use `qai check` for a live GET.

```bash
qai verify .qai/task.json --claim completion.md
qai verify .qai/task.json --claim completion.md --json
```

Pass `--out <path>` to persist a report. By default neither command writes into the repository.

### Score a diff for merge risk

`qai risk` scores a local `git` diff (or a PR diff via `gh`) with TypeSafe System One. It asks several atomic questions in one `systemOne` call, then confidence-gates to `auto-ok` or `needs-eyes`. `qai check` stays keyless and never loads this path.

```bash
qai risk --base main
qai risk 42
qai risk --base main --json
```

Live judgments read `TYPESAFE_API_KEY` from the environment. If the key is missing, the command skips TypeSafe, prints `SKIPPED`, and exits `0` so CI without TypeSafe still works. Do not treat a skip as `auto-ok`. An empty diff is `auto-ok` without calling TypeSafe.

Defaults (conservative; change them in `src/risk.js`):

| Signal | `needs-eyes` when |
| --- | --- |
| Choice/Score confidence | below `0.60` |
| `exposes_secrets` noul | `≥ 0.70` yes, or `0.40–0.70` uncertain |
| blast radius, test gap, or rollback hardness | score `≥ 1.50` on a 0–2 rubric |
| `merge_posture` | choice is `needs_eyes` |

Exit `0` for `auto-ok` or skip, `2` for `needs-eyes`.

### Drive a page toward a goal

`qai flow` opens a URL in Playwright and asks Jev for one next action. The choice set is closed: named controls from that step's accessibility snapshot, plus `done`. A fill is offered only when a `--data` key matches the field's accessible name (`board` matches "Board name", not "List name"). Jev does not invent text. Submitting a form that still contains a textbox with no matching key fails the run and names that field, so an empty submit cannot end as `done`. After each action the command waits, up to a few seconds, until that snapshot changes and the network is idle, so a client-side route is not judged from the previous page.

```bash
qai flow http://127.0.0.1:3000 "Create a board, list, and card" \
  --data board=Trip --data list=Todo --data card=Pack
qai flow https://example.com "Open the pricing page" --max-steps 8 --json
```

Each step records the chosen action, Jev's latency, and token or cost fields when the response includes them. Jev currently returns `input_tokens` and `output_tokens` only, with no cost field. The command prints a summary with total wall time. `--json` prints that report as one JSON document.

Exit `0` when Jev chooses `done`. Exit `1` when a step fails or `--max-steps` is hit (default 15). If `TYPESAFE_API_KEY` is missing, the command prints `SKIPPED` and exits `0` without opening a browser.

Recorded pass, fail, and review shapes from canary, ACK, and Morsel live in `scripts/verify/fixtures/live-stack/`. Set `QAI_VERIFY_NOW` to an ISO-8601 timestamp when you replay recorded evidence against a pinned clock.

### Verdicts

- `PASS` (exit `0`) requires current, bound evidence. For `check`, that means JSON health with `status` matching `healthy` or `operational*`. For `verify`, every independent check must pass. A claim is traceability metadata, never sole proof.
- `FAIL` (exit `1`) is a contradiction. For `check`, that is HTTP 5xx, an unreachable host, or JSON `status` such as `degraded`.
- `NEEDS HUMAN REVIEW` (exit `2`) is missing, stale, inaccessible, or ambiguous evidence. HTML on a health path is review, not a pass.
- Verifier or input errors exit `3`.

`git.local` in `verify` requires the target full SHA and a clean worktree. `verify` disables repository filesystem-monitor execution while it inspects Git state.

## Optional AI commands

`scan`, `review`, and `generate` stay available and need a provider key. `qai risk` and `qai flow` need `TYPESAFE_API_KEY`. `check` and `verify` never import those providers, Playwright, or the TypeSafe SDK.

```bash
qai scan https://mysite.com
VIEWPORTS=desktop,mobile,tablet qai scan https://mysite.com
FOCUS=accessibility qai scan https://mysite.com

qai review 42
qai review --base main

qai generate https://mysite.com
qai generate src/billing.ts

qai risk --base main

qai flow http://127.0.0.1:3000 "Create a board, list, and card" \
  --data board=Trip --data list=Todo --data card=Pack
```

Set one env var for AI commands:

| Provider  | Env var             | Default model   |
| --------- | ------------------- | --------------- |
| Anthropic | `ANTHROPIC_API_KEY` | claude-sonnet-4 |
| OpenAI    | `OPENAI_API_KEY`    | gpt-4o          |
| Google    | `GEMINI_API_KEY`    | gemini-pro      |
| Ollama    | `OLLAMA_BASE_URL`   | llava           |

Ollama reads `OLLAMA_BASE_URL` (default `http://localhost:11434`) and `OLLAMA_MODEL` (default `llava`).

### Switching provider

Set `PROVIDER` or `QAI_PROVIDER` to `anthropic`, `openai`, `gemini`, `codex`, or `ollama`. `PROVIDER` wins when both are set. Pair it with that provider's key, or with a generic `API_KEY`. Without an explicit provider, qai uses the first key it finds in this order: Anthropic, OpenAI, Codex, Gemini.

```bash
PROVIDER=openai OPENAI_API_KEY=... qai review 42
QAI_PROVIDER=gemini GEMINI_API_KEY=... qai scan https://example.com
```

If the chosen or auto-detected provider fails with a billing, auth, or model-not-found error, qai tries the next provider that has a key. The log shows `Trying provider: …` and `Using provider: …` for the one that succeeded. When none of them work, CI keeps the soft-skip `skipped: provider unavailable`. The review job then runs `qai risk` on the PR diff and posts that report, labelled "AI review unavailable, change-risk fallback". If `qai risk` cannot run because `TYPESAFE_API_KEY` is missing, the comment says so. The fallback does not fail the job and is not an AI review finding. The same run comments on one open issue titled `QAI review: AI providers unavailable`, or opens it. That issue is not closed automatically.

In CI, set the repository variable `QAI_PROVIDER` to the same name. No workflow edit. The QAI Code Review and qa-test jobs read that variable and pass `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, and `GEMINI_API_KEY` when those secrets exist. Leave the variable empty to keep auto-detect. qa-test runs Claude Code when the provider is `anthropic` or unset, and `qai scan` for `openai`, `gemini`, `codex`, or `ollama`. If Claude Code fails with a billing, auth, or model error and another provider key is set, qa-test runs `qai scan` so that key is tried. A qa-test run that still produces no report is `skipped: provider unavailable`. Critical and high findings in a real report still fail the check.

[QAI Code Review](.github/workflows/qai-review.yml) builds the reviewer from the PR's trusted base commit with `npm ci` before checking out the proposed changes. The reusable workflow builds QAI from `main` outside the caller's checkout. Both use the same trusted install for the reviewer and its change-risk fallback. Set `QAI_PROVIDER` to select the first configured provider. Only the fallback receives `TYPESAFE_API_KEY`.

### Playwright helper

```typescript
import { test, expect } from '@playwright/test';
import { analyzeWithAI, attachScreenshots } from 'qai-cli';

test('homepage has no critical issues', async ({ page }, testInfo) => {
  await page.goto('/');

  const report = await analyzeWithAI(page, {
    viewports: ['desktop', 'mobile'],
    focus: 'all',
  });

  await attachScreenshots(testInfo, report);
  expect(report.criticalBugs).toHaveLength(0);
});
```

### AI scan action

Existing scan workflows should use the `scan` subdirectory and a provider key.

```yaml
- name: QAI Scan
  uses: tyler-james-bridges/qai-cli/scan@main
  with:
    url: ${{ env.PREVIEW_URL }}
    viewports: desktop,mobile
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

## Releasing

The maintainer should select an unused release version and ensure `package.json` and the lockfile match it before tagging. Do not reuse or move existing release tags.

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

Pushing a `v*` tag runs [publish.yml](.github/workflows/publish.yml): it checks that `package.json` matches the tag (leading `v` stripped), runs `npm test`, then `npm publish --access public`. Requires repo secret `NPM_TOKEN` (npm Automation token with publish rights for `qai-cli`).

## License

MIT
