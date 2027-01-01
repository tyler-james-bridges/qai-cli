# Audit a preview with `qai crawl`

Use the [quick start and flag reference](../README.md#audit-a-site-or-pr-preview) to run the command. In a checkout, run `npm ci` and substitute `node src/index.js` for `qai`.

## Choose pages

`qai crawl` calls Firecrawl v2 [map](https://docs.firecrawl.dev/features/map) and considers your URL first. It keeps URLs with the same scheme, hostname and port. It drops fragments and keeps query strings. It matches quoted globs against the path, applies exclusions, removes duplicates and stops at the limit.

Map returns a flat list and can miss pages on a new deployment. Depth counts nonempty path segments, not clicks. For example, `/docs/install` has depth two. A filter that removes every page exits `2`.

```bash
qai crawl https://preview.example.org --include '/docs/**' --max-depth 2 --limit 10
```

Firecrawl [batch scrape](https://docs.firecrawl.dev/features/batch-scrape) fetches those URLs with caching disabled. The CLI asks for markdown, links, HTML and raw HTML because cleaned HTML can omit the document head. It matches results by requested URL, even when they arrive out of order. A missing result counts as a failed page. Tool timeouts stop the CLI. Firecrawl may still finish a submitted batch and charge credits.

## Block only regressions

Use the same path filters and budget for both runs. Store the baseline somewhere the preview cannot modify. Expect each command to consume Firecrawl credits.

```bash
qai crawl "$PRODUCTION_URL" --json main.json --report main.md --fail-on never
qai crawl "$PREVIEW_URL" --baseline main.json --html review.html
```

The CLI reads the baseline before contacting Firecrawl. Use an earlier JSON audit, not a Markdown report. Each output path must be distinct from the baseline and the GitHub step summary.

Open `review.html` in a browser. Select a source page in the diagram to update the reproduction steps. Copy the steps into a ticket or switch to **Existing** to inspect older findings. The file works offline. Opening a source or destination link visits the actual site.

Comparison matches page paths and query strings across deployment origins. It distinguishes check reasons and link targets. A severity escalation is new. Total errors and warnings describe the whole preview. With a baseline, the threshold applies to `comparison.added` only. JSON also includes `comparison.unchanged` (count), `comparison.resolved` (prior findings) and `comparison.unverified` (count). A previously affected page missing from the preview or unavailable for retesting cannot prove a fix. Ambiguous duplicate redacted page identities cannot suppress a new error. A passing gate with unverified findings does not establish full coverage.

To confirm repairs, compare the next build to the failed run's JSON. To decide whether to merge, compare it again to the trusted production baseline. Keep the baseline up to date after successful deployments.

Masked URLs are for display, not identity. If a source or broken destination contains `[REDACTED]`, QAI cannot prove it matches an earlier URL. It counts the current finding as new and the prior one as unverified. A masked source also counts as a coverage gap, even when each run has only one such page. A recurring failure on a signed URL may therefore keep blocking. Use stable public paths when comparing deployments.

### Compare signed URLs on trusted runners

If the exact signed URL stays stable across builds, optionally set `QAI_COMPARISON_KEY` in both environments before generating the baseline and preview. Use a separate random 32-byte key encoded as 64 hex characters. Store it as a CI secret, scope it to the audit step and never reuse your Firecrawl key. It has no role in API authentication. Only use it with trusted workflows and baselines.

The JSON file includes a `urlProof` with a fresh nonce and keyed HMAC tags. These let a later run verify the same private route without putting the original value in the report. Keep the JSON artifact private. An exact route match uses the full path and query string for internal links and the full URL for external links. The proof is bound to the baseline pages and findings. It does not establish the origin or freshness of a report.

Changed signatures, missing or rotated keys, legacy reports, and distinct URLs that collapse to one masked value fall back to the conservative rule. Rebuild your trusted baseline after rotating the key. If a link list is missing, QAI cannot count an earlier broken link as repaired.

Changing the response budget does not prove a repair. If a previously slow page has no timing or still exceeds its original budget, the prior finding stays unverified even when the preview's higher budget permits the response.

### Require the same pages on every deploy

A preview can pass every check on the pages it discovers while missing a page like `/bag`. Add `--require-coverage` to a baseline comparison to fail that run with exit `1`, or set `require-coverage: true` in the action. Both require a baseline. `--fail-on never` still writes the evidence and exits `0` for an incomplete comparison.

### Keep a required link on every baseline page

Use a trusted baseline scoped to guides where the link belongs. Run the CLI from this checkout:

```sh
node src/index.js crawl "$PREVIEW_URL" --include '/guide/**' \
  --baseline guides.json --require-link /pricing --html review.html
```

The CLI checks each baseline page, even if the baseline had no errors. It requires a direct 200 on the source, an HTML anchor and a matching entry in Firecrawl's link list. Provide one same-origin path without a query or fragment. A fragment on an observed link is ignored. A different query or trailing slash does not match.

QAI sends one direct HEAD when it finds the target in the link list, even if Firecrawl already scraped it. Only HTTP 200 passes. `comparison.requiredLink` records the HEAD result, the number of sources with the link, missing paths and paths with insufficient or conflicting evidence. Missing links and unverified sources block the run unless you use `--fail-on never`. Leave the flag off when removing the link is intentional. Use a browser check for visibility, navigation and the actual plan prices.

Without the flag, QAI labels incomplete coverage `PARTIAL` when no new finding blocks the run. `comparison.coverage` records `checked`, `total`, `required` and `gaps`. Each gap names the redacted path and its reason: not crawled, fetch failed, or ambiguous after redaction. A new route cannot compensate for a missing one. An observed 404 counts as checked and is evaluated by the HTTP status check. A HEAD request to a destination does not count as a page audit.

Review filters, map results and `--limit` before rerunning. This option does not fetch extra URLs or guarantee that the original baseline found every page. A coverage failure can have zero page errors. Use the process exit code or action outcome as the gate.

## Interpret findings

When multiple pages link to the same broken destination, the report lists that destination first under **Shared broken links**. Start with the destination affecting the most pages. JSON exposes the same list as `sharedBrokenLinks`, with `target` and `affectedPages`. The full findings still count every affected source page.

`--fail-on never` ignores audit findings, including failed page fetches. It still exits `2` if Firecrawl returns an invalid batch ID, a document without a usable URL, or a malformed HTTP status. In that case, the CLI cannot produce a trustworthy report.

- Link checks reuse page results, including redirect destinations. For other links the runner makes up to eight concurrent HEAD requests, once per URL. Path filters restrict scrapes, not HEAD requests. HEAD does not follow redirects or send the Firecrawl key. Some servers reject HEAD even when GET works. The runner blocks nonpublic addresses except the exact loopback IP origin used for local fixtures.
- Response times and redirect counts depend on metadata. Total job duration includes discovery, polling and link checks. HTML weight counts UTF-8 bytes without images, scripts or other downloads.
- Previews often set `noindex` on purpose. Keep `--fail-on error` if that warning should not block a merge.
- JSON includes `pages`, `findings`, `errors`, `warnings` and `durationMs`. Reports mask the Firecrawl key and common sensitive query values such as `token`, `api_key` and `signature`. Two URLs that differ only by a hidden value still count as separate pages. Avoid credentials in URLs and review the report before sharing it publicly.

## Use a report in later steps

Give the action step `id: audit`. Read `${{ steps.audit.outputs.report-path }}` on the same runner. Use `if: always()` on a following step to inspect counts after an audit failure. Tool failures may produce no report. The CLI appends Markdown to `GITHUB_STEP_SUMMARY` when set. If the report exceeds 1 MiB, only a summary goes there.

The action uploads Markdown, JSON and HTML. To compare against production, download its trusted audit into the workspace before the step and set `baseline: evidence/main.json`. The action rejects paths outside the workspace. Do not trust a baseline supplied by the pull request itself.

Comments use the workflow's `GITHUB_TOKEN` and need `pull-requests: write`. Fork PRs typically lack secrets and write access. Run secret-backed audits only on trusted workflows. The comment groups findings and links to the artifact. An outdated run skips the comment when the PR head has moved.

## Reproduce the self-test

Run `npm run build` and `node --test scripts/crawl/*.test.js` offline after installing dependencies. The SDK talks to local HTTP fixtures. `example-map.json` and `example-batch.json` come from the [public smoke run](https://github.com/tyler-james-bridges/qai-cli/actions/runs/49414118786). The other responses exercise partial batches, filters and retries.

The [workflow](../.github/workflows/qai-crawl-self-test.yml) serves `/clean` and `/broken` on the runner. A local v2 adapter fetches the fixture HTML because hosted Firecrawl cannot reach localhost. The CLI checks the dead link with a real HEAD request. A third job verifies that strict coverage can block the preview with zero page errors. Dispatch with `demonstrate_failure` enabled to leave the broken job red. Manual runs can use the repository secret for a single public page or the [five-page documentation audit](firecrawl-preview.md#hosted-example-firecrawls-own-documentation).
