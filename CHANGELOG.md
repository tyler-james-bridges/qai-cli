# Changelog

## 4.1.0

First npm release since 3.3.0. It includes everything under 4.0.0 and 3.4.0 below, which were never published to npm. Read the 4.0.0 breaking changes before upgrading.

### AI models

- Replace the default models, which were retired or about to be: `claude-sonnet-5-6` for Anthropic, `gpt-6.2-sol` for OpenAI and Codex, and `gemini-3.8-flash` for Google.
- Set `QAI_ANTHROPIC_MODEL`, `QAI_OPENAI_MODEL`, `QAI_CODEX_MODEL` or `QAI_GEMINI_MODEL` to use a different model.

### Added

- `qai guard` runs your tests against known and injected bugs, and fails if a bug goes unnoticed.
- `qai-cli/challenge` checks whether a Playwright test notices when a label disappears.
- `qai journey` checks local HTML in an offline browser and saves the evidence.
- `qai gauntlet` simulates a multi-agent purchase with injected failures, replay and resume.
- `qai crawl --require-link <path>` requires a link on every baseline page.
- `qai flow --submit <button>` verifies a local form save without a model key.

### Changed

- `analyzeWithAI` uses the provider you name, without falling back to another one. It previously ignored `provider` unless `apiKey` was also set.
- `qai generate` writes Jest tests for source files unless you pass `--framework`. URLs still get Playwright tests.
- `qai review --json` and `qai generate --json` print only JSON on stdout. Progress goes to stderr.

### Fixed

- `qai crawl --baseline` accepts reports containing HTTP status codes from 600 to 999.
- The npm package no longer includes tests and demo scripts.

## 4.0.0 (not published to npm)

### Breaking changes

- Require Node 20.19 or newer. On older Node 20 releases, `qai crawl` fails to load.
- `qai scan` and `qai review` exit 1 when a model reply is cut off or is not JSON, instead of reporting zero bugs. `analyzeWithAI` now rejects in that case.
- `qai scan` rejects unsupported report formats. `sarif` was listed but never produced a report, so it is no longer listed.
- In the scan action, `fail_on_bugs` now works in every report format, so a job can fail where it previously passed.
- `qai generate` exits non-zero when no page loads or a model reply is unusable.
- `qai verify` fails some contracts that passed by mistake, including a mismatched live revision with `equalsRevision: false`.
- `qai risk` ignores global git config. If you rely on a global `safe.directory` setting, it now returns an error.

### Security

- `qai review` runs `git`, `gh` and `grep` without a shell, so file names, PR numbers and base refs cannot run as commands.
- `qai generate` cannot write files outside `--out`.
- `qai verify` redacts secrets inside JSON text.
- Update dependencies with high-severity advisories in `axios` and `domutils`.

### Fixes and performance

- Playwright 1.58.2 hangs while installing Chromium on Node 26. If your project pins it, update to 1.66.1.
- `qai scan` gives the model console and network errors from page load, and the accessibility tree.
- The scan action now sets its `report`, `screenshots`, `bugs_found` and `critical_bugs` outputs.
- `qai scan` waits at most 10 seconds for the network to settle, so pages that keep a request open no longer time out.
- `qai check` requests the site and `/api/health` at the same time.
- `qai generate` crawls each document once instead of once per in-page link.

## 3.4.0 (not published to npm)

- Compare previews with a prior audit using `--baseline`. Review new findings in the terminal, the PR comment, or an offline `--html` report.
- Identify baseline pages the preview missed and optionally require full coverage in CI with `--require-coverage`.
- Add `qai crawl` for Firecrawl v2 site audits, markdown and JSON reports, and configurable CI failure thresholds.
- Publish audit reports as GitHub Actions artifacts and step summaries. Optionally update a single PR comment.
- Move the previous AI scan action to `tyler-james-bridges/qai-cli/scan`. The root action now requires `url` and `firecrawl-api-key`.
- Add `qai flow <url> <goal>`. Playwright snapshots the page; Jev picks one action from that closed set; only `--data` values are typed. Each step logs the action, Jev latency, and token or cost fields when the API returns them, plus total wall time.
- After an action, wait until the accessibility snapshot changes and the network is idle, so a client-side navigation is not judged from the previous page.
- Offer a fill only when the `--data` key matches the field name, so one value is not typed into every textbox.
- Fail a submit that would pass a textbox with no matching `--data` key, instead of finishing `done` on an empty field.
