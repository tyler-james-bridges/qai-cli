# Changelog

## 3.4.0 (unreleased)

- Compare previews with a prior audit using `--baseline`. Review new findings in the terminal, the PR comment, or an offline `--html` report.
- Identify baseline pages the preview missed and optionally require full coverage in CI with `--require-coverage`.
- Add `qai crawl` for Firecrawl v2 site audits, markdown and JSON reports, and configurable CI failure thresholds.
- Publish audit reports as GitHub Actions artifacts and step summaries. Optionally update a single PR comment.
- Move the previous AI scan action to `tyler-james-bridges/qai-cli/scan`. The root action now requires `url` and `firecrawl-api-key`.
- Add `qai flow <url> <goal>`. Playwright snapshots the page; Jev picks one action from that closed set; only `--data` values are typed. Each step logs the action, Jev latency, and token or cost fields when the API returns them, plus total wall time.
- After an action, wait until the accessibility snapshot changes and the network is idle, so a client-side navigation is not judged from the previous page.
- Offer a fill only when the `--data` key matches the field name, so one value is not typed into every textbox.
- Fail a submit that would pass a textbox with no matching `--data` key, instead of finishing `done` on an empty field.
