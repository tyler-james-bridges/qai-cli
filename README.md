# qai

Check whether a change works and whether your tests would catch it breaking. QAI uses Firecrawl to compare deployments. It can also replay past bugs against a proposed test change before you merge it.

[![npm version](https://img.shields.io/npm/v/qai-cli)](https://www.npmjs.com/package/qai-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Lint](https://github.com/tyler-james-bridges/qai-cli/actions/workflows/lint.yml/badge.svg)](https://github.com/tyler-james-bridges/qai-cli/actions/workflows/lint.yml)

[Review a preview with Firecrawl](docs/firecrawl-preview.md) · [See the five-page hosted run](https://github.com/tyler-james-bridges/qai-cli/actions/runs/49661921180/job/152962561705) · [Add the GitHub Action](#github-action-for-previews)

## Would the tests still catch the bug?

Run `npm run guard` from this checkout after `npm ci` with Git history available. QAI runs the base and proposed tests against the same healthy code, two historical module versions and two injected checkout failures. A test can still count two links after a change sends customers to the wrong plan.

[Review the evidence and repair a miss](docs/guard.md). This source-only feature supports focused Node test files. It requires no API key.

## Would your test catch a broken screen?

QAI can challenge a Playwright assertion on a disposable Chromium page. It deliberately hides part or all of a label, runs the same check, restores the original view and saves the misses. A repair has to catch those faults on matching browser captures and still accept the healthy view.

This feature is in the local source checkout. [Use it with an existing Playwright test](docs/challenge.md). For a working example with Chrome, run `npm run demo:shopping -- --challenge --chrome` after `npm ci`. Open the `audit/index.html` path printed last. The price comes from a recorded Firecrawl capture. QAI injects faults into its own offline report.

## Run the Agent Gauntlet

```bash
npm run demo:gauntlet
```

Open the printed HTML file. Three local agents plan a 20-seat computer lab within $5,000 and five days. The main supplier sells out and a simulated order loses its confirmation. Toggle **Keyboards delayed** to see why the next plan costs $80 too much. Try **Receipt lookup unavailable** with the delay off. Inspect the event where QAI stops, then save that trace.

The [Gauntlet guide](docs/gauntlet.md) covers external sourcing adapters, the 48 local cases, replay and checkpoint recovery. The catalog and order ledger are simulated. The default run needs no accounts.

## Try the 100-page demo without a key

Start with Node 20.19+ and npm 10+. The demo runs the checkout's CLI against two local servers that stand in for production and a PR preview. It needs no API key, Firecrawl credits, global install or browser download.

```bash
npm ci
npm run demo:crawl
```

From this checkout, open the printed `review.html` URL. Select a guide, then switch between **Preview**, **Fix A**, and **Fix B**. Both attempts clear every crawl error. Which one keeps the Pricing link?

| Snapshot | What to check | CLI exit |
| --- | --- | --- |
| Production (`main.html`) | All 100 guides link to a working `/pricing` route | `0` |
| Preview (`before.html`) | One 404 on `/pricing` causes 100 new findings | `1` |
| Fix A (`removed.html`) | Deleting Pricing leaves 100 guides without the required link | `1` |
| Fix B (`after.html`) | All 100 guides keep the link and `/pricing` returns 200 | `0` |

The demo exits `0` only after checking all four snapshots and a control. Open `control.html` to see the same deletion pass without `--require-link /pricing`. A local Firecrawl v2 adapter supplies the pages. QAI sends one HEAD request when it finds the link and none when it's absent. The servers stop after the run.

![QAI groups 100 new findings under one shared destination, /pricing, with the source pages and HTTP 404 evidence.](docs/crawl-preview.png)

## Can readers still see the prices?

Removing every Pricing link clears the 404s. So does redirecting readers to the homepage or serving an empty page. The false-fix challenge checks the same sample completion claim against those three changes and a real repair on a local site.

From this checkout after `npm ci`, run with an installed copy of Chrome:

```bash
npm run demo:assurance -- --chrome
```

For Playwright's Chromium, run `npm run install:browsers` once, then `npm run demo:assurance`. The challenge needs no API key.

Open the printed `index.html`. Compare **Redirect** with **Repair**. Both clicks end on an HTTP 200 page. In **Redirect**, `/pricing` returns 302 and sends readers to the homepage. Only **Repair** shows both prices. The screenshot shows the first guide's result. Expand **Inspect evidence** for the requirements and the log of all 100 guides.

Select **Partial** to replay **Repair** with the result for guide 100 withheld. QAI asks for a human review. The command exits `0` after checking all five verdicts and their offline views. Keep the report directory together so the evidence links work. After an hour the browser marks the repair evidence as expired. Run the challenge again for a fresh recording.

## The deal that never existed

Can an agent cite the correct $348 price for black headphones and still give you bad evidence? The pink pair cost exactly the same.

```bash
npm run demo:shopping
```

Open the printed `index.html` and switch between **Same price** and **Repair**. Watch the source for the price change from line 1161 to line 780. Try changing any of the three citations yourself.

This offline replay uses a reviewed excerpt of a Firecrawl Scrape of [Sony US](https://electronics.sony.com/audio/headphones/headband/p/wh1000xm6-b) on December 16, 2026. Claude deliberately mixed references. A separate OpenAI agent received the rejected claim, the verdict and the catalog, then fixed the citation. The replay uses saved agent outputs. It makes no API calls.

QAI enumerates one product, price and estimated delivery reference per listing, using the first occurrence for repeated prices. Nine listings give 729 combinations. Only nine cite the same listing throughout. Those nine establish citation ownership in the snapshot, not stock, arrival or permission to buy. `offer.binding` pins the reviewed catalog by SHA-256 and requires an exact product. The claim is JSON with three line numbers. Missing evidence requests review.

To reproduce the rejection from the printed directory, set `RUN` to its path and replay at capture time:

```bash
QAI_VERIFY_NOW=2026-12-16T18:44:56.062Z node src/index.js verify "$RUN/task.json" --claim "$RUN/twin.json"
```

Expect exit `1`. Substitute `repair.json` for `0` or `incomplete.json` for `2`. Without the pinned clock, the receipt expires after one hour.

## Install

```bash
npm install -g qai-cli
```

Versions before 4.1.0 only have `scan`, `review` and `generate`. Run `qai --version` to check yours. To run from this checkout instead, run `npm ci` and use `node src/index.js` in place of `qai`.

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
| `--require-link /pricing` | Off | Require an exact same-origin link on every baseline page and a direct HEAD 200. CLI only. |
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

Self-hosted runners need Actions Runner 2.327.1 or newer.

The action uploads HTML, Markdown and JSON and writes the step summary before applying the threshold. Optional inputs: `baseline`, `require-coverage`, `limit`, `include`, `exclude`, `fail-on` and `comment`. To gate only new findings, supply the workspace path to a trusted baseline JSON file. Add `require-coverage: true` to block incomplete comparisons. Set `comment: true` and grant `pull-requests: write` to update one comment on `pull_request`. The outputs `errors` and `warnings` count all current findings. `report-path` points to Markdown.

## Replay a verification contract

`qai verify` is the advanced path. It scores an agent's completion claim against a reviewed JSON contract and independently collected, read-only evidence. HTTP collectors in this path still use recorded fixtures (`check.evidence`). They do not fetch live URLs. Use `qai check` for a live GET.

```bash
qai verify .qai/task.json --claim completion.md
qai verify .qai/task.json --claim completion.md --json
```

Pass `--out <path>` to persist a report. By default neither command writes into the repository.

### Verify a recorded browser journey

For a static HTML site with inline styles, record and verify local files in one command:

```bash
node src/index.js journey task.json --site public --claim completion.md --out proof --chrome --jobs 3
```

Use only `browser.journey` checks, each with an explicit `viewport` such as `{"width":390,"height":844}`, a positive `maxAge`, and a distinct JSON filename. URLs must use one origin and explicit `.html` paths. The browser runs offline with site scripts disabled. QAI serves only declared documents from the snapshot and records a screenshot per completed observation. The contract revision describes the base. `snapshot.json` identifies the actual HTML bytes by hash. Keep the new output directory private. The check covers the requested screen sizes and text, not every visual or interaction issue.

`--jobs` limits concurrent journeys across the whole recording. The default is 3, the maximum is 8, and 1 runs serially. Each observation uses an isolated browser context. Output stays in contract order. `startMs` and `endMs` measure the worker interval relative to the recording start.

Run `npm run demo:parallel -- --chrome` to reproduce the phantom cart. Each item passes in a different version of a simulated shop. When multiple browser checks pass, `verify` requires matching `snapshotSHA256` values before accepting the combined result. Missing or conflicting hashes require review. Matching hashes identify the same declared static content. They do not authenticate the recorder or prove simultaneous availability at live stores.

The [false-fix challenge](#can-readers-still-see-the-prices) saves one `task.json`, `browser.json`, and `verdict.json` per case. Set `RUN` to the printed evidence directory and replay the repair within one hour:

```bash
node src/index.js verify "$RUN/restored/task.json" --claim "$RUN/claim.txt"
```

Use a `browser.journey` check to define the expected result **before** collecting evidence. For example, put this check inside a required criterion:

```json
{
  "type": "browser.journey",
  "sources": ["https://example.org/guide/1"],
  "link": "Pricing",
  "destination": "https://example.org/pricing",
  "requiredLines": ["Starter $9/month", "Team $29/month"],
  "evidence": "browser.json",
  "maxAge": "1h"
}
```

The recording contains `observedAt`, the target Git `revision`, the accessible `link` name, and a `journeys` array. Record one row per source with `source`, `sourceStatus`, and `linkCount`. After clicking the unique link, include `finalUrl`, `status`, and `visibleLines` from the rendered page. Both pages must return 200. The final URL and each required line must match exactly. An empty list of lines contradicts the claim. Missing text evidence, duplicate rows, or an expired recording require review.

`verify` reads these files offline. Keep the contract and recording under independent control. The verifier checks the recorded values but cannot authenticate who produced them. In this local example the revision identifies the checkout base, and the URL identifies each temporary site.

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

### Check a save before an agent reports success

From this checkout, a coding agent can use Playwright to submit a local form and check the saved data. This command needs no model key. Use a trusted, disposable app and a fresh test database. The command writes data. Shell history and process listings may show your arguments.

```sh
node src/index.js flow http://127.0.0.1:5000/create --submit Save \
  --data title="Draft 42" --data body="Keep this text" --verify-create /api/posts --json
```

Use a loopback URL and the exact accessible name of one native submit button. Give each text input or textarea a unique HTML name. Supply every submitted field once as a nonempty string. Hidden fields, extra values, and JavaScript requests fall outside this check. Omit the goal and `--max-steps`.

The read path must expose the full, immediately consistent collection on the same origin. QAI reads it without browser cookies. Each row needs a stable, unique `id` and string fields matching your inputs. QAI treats LF and CRLF as equivalent in this mode. Other whitespace must match. The check depends on this endpoint telling the truth.

Accept only exit `0` with `status: verified` and `verification.outcome: created`. Exactly one new row must match, and prior rows must stay unchanged. QAI records a same-origin 302 or 303 after the POST without following the redirect. It activates the button with Enter, so this check does not test mouse interaction or the destination page. For exit `1`, inspect the outcome. A `mismatch` lists changed field names in `verification.mismatchedFields`. Fix the app and retest on a fresh database. For exit `2`, inspect the stored state before any retry. A preexisting match stops the run before another POST. Exit `3` indicates a command or verifier error.

To try it with Flaskr, use Python 3.10+ and a fresh checkout of the [Flask tutorial app](https://github.com/pallets/flask/tree/2c1b30d0503cfb064f1cb252e6614a06915a362a/examples/tutorial). After `npm ci`, run these commands from the QAI repository.

```sh
npx playwright install chromium --only-shell
lab=$(mktemp -d)
git clone --quiet --depth 1 --branch 3.1.2 https://github.com/pallets/flask.git "$lab/flask"
python3 -m venv "$lab/venv"
"$lab/venv/bin/python" -m pip install Flask==3.1.2
"$lab/venv/bin/python" examples/verify-flaskr.py "$lab/flask/examples/tutorial"
```

The example signs in a test user and exposes a read route only on its temporary local server. It checks SQLite independently after each submission. Expect one save, a blocked repeat, a dropped write, and a duplicate. The example injects the last two failures with SQLite triggers.

### Drive a page toward a goal

`qai flow` opens a URL in Playwright and asks Jev for one action at a time. Jev chooses a named control from the accessibility snapshot or reports `done`. A fill uses a fixed `--data` value whose key matches the field's accessible name (`board` matches "Board name", not "List name").

Before clicking a native submit button, QAI checks the current values of enabled, accessible textboxes, search boxes, and combo boxes belonging to that form. Missing or ambiguous keys stop the run. The most specific matching key wins, and fields without an accessible name are not checked. A mismatched value blocks the click. After a fill, QAI accepts a value the page only reformatted, such as `(555) 123-4567` for `5551234567`. Jev can fill the field once more or stop. After a correction, Jev must choose the submit action again. QAI rechecks the values before the click. Each choice counts toward `--max-steps`.

An observed HTTP 4xx or 5xx on a main-frame navigation POST stops the run without a retry. This check does not cover background API calls. `done` records the agent's judgment.

To verify a single create in an isolated test app, supply a trusted read endpoint:

```sh
node src/index.js flow http://127.0.0.1:3000/new "Save a card" \
  --data card=Pack --verify-create /api/cards --json
```

The endpoint must return the full collection as a JSON array with unique, stable `id` values, for example `[{"id":1,"card":"Pack"}]`. QAI reads it without browser cookies before opening the app and again after closing the browser. Use a small (under 1 MiB), immediately consistent collection. Each `--data` key must match a form field name and a string property on the record. Use a unique test value.

This mode supports one native, URL-encoded, same-tab POST to the same origin. Playwright intercepts the submission and sends it once. QAI exits `0` with `verified` only if one new record matches and the previous records are unchanged. A missing or duplicate result fails (`1`). A preexisting match stops the run before submission. Unavailable evidence, a lost response, or conflicting changes require review (`2`). Inspect the stored state before retrying. The check depends on the accuracy of the read endpoint.

```bash
qai flow http://127.0.0.1:3000 "Create a board, list, and card" \
  --data board=Trip --data list=Todo --data card=Pack
qai flow https://example.com "Open the pricing page" --max-steps 8 --json
```

Each step records the chosen action, Jev's latency, and token or cost fields when the response includes them. Jev currently returns `input_tokens` and `output_tokens` only, with no cost field. The command prints a summary with total wall time. `--json` prints that report as one JSON document.

Exit `0` when Jev chooses `done`. Exit `1` when a step fails or `--max-steps` is hit (default 15). Without `TYPESAFE_API_KEY`, goal mode skips the browser and exits `0` for an ordinary flow or `2` for `--verify-create`.

Recorded pass, fail, and review shapes from canary, ACK, and Morsel live in `scripts/verify/fixtures/live-stack/`. Set `QAI_VERIFY_NOW` to an ISO-8601 timestamp when you replay recorded evidence against a pinned clock.

### Verdicts

- `PASS` (exit `0`) requires current, bound evidence. For `check`, that means JSON health with `status` matching `healthy` or `operational*`. For `verify`, every independent check must pass. A claim is traceability metadata, never sole proof.
- `FAIL` (exit `1`) is a contradiction. For `check`, that is HTTP 5xx, an unreachable host, or JSON `status` such as `degraded`.
- `NEEDS HUMAN REVIEW` (exit `2`) is missing, stale, inaccessible, or ambiguous evidence. HTML on a health path is review, not a pass.
- Verifier or input errors exit `3`.

`git.local` in `verify` requires the target full SHA and a clean worktree. `verify` disables repository filesystem-monitor execution while it inspects Git state.

## Optional AI commands

`scan`, `review`, and `generate` need a provider key. `qai risk` and goal-driven `qai flow` need `TYPESAFE_API_KEY`. Local `qai flow --submit` runs without it. `check` and `verify` never import those providers, Playwright, or the TypeSafe SDK.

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

| Provider  | Env var             | Default model     | Change the model with |
| --------- | ------------------- | ----------------- | --------------------- |
| Anthropic | `ANTHROPIC_API_KEY` | claude-sonnet-5-6 | `QAI_ANTHROPIC_MODEL` |
| OpenAI    | `OPENAI_API_KEY`    | gpt-6.2-sol       | `QAI_OPENAI_MODEL`    |
| Codex     | `CODEX_API_KEY`     | gpt-6.2-sol       | `QAI_CODEX_MODEL`     |
| Google    | `GEMINI_API_KEY`    | gemini-3.8-flash  | `QAI_GEMINI_MODEL`    |
| Ollama    | `OLLAMA_BASE_URL`   | llava             | `OLLAMA_MODEL`        |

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

Pushing a `v*` tag runs [publish.yml](.github/workflows/publish.yml): it checks that `package.json` matches the tag (leading `v` stripped), runs `npm test`, then `npm publish --access public`. No npm token is stored: npm's settings for `qai-cli` list this repository and `publish.yml` as a [trusted publisher](https://docs.npmjs.com/trusted-publishers). To publish an existing tag, run the workflow by hand and enter the tag.

## License

MIT
