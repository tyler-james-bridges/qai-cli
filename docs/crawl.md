# Audit a preview with `qai crawl`

Use the [quick start and flag reference](../README.md#audit-a-site-or-pr-preview) to run the command. In a checkout, run `npm ci` and substitute `node src/index.js` for `qai`.

## Choose pages

`qai crawl` calls Firecrawl v2 [map](https://docs.firecrawl.dev/features/map) and considers your URL first. It keeps URLs with the same scheme, hostname and port. It drops fragments and keeps query strings. It matches quoted globs against the path, applies exclusions, removes duplicates and stops at the limit.

Map returns a flat list and can miss pages on a new deployment. Depth counts nonempty path segments, not clicks. For example, `/docs/install` has depth two. A filter that removes every page exits `2`.

```bash
qai crawl https://preview.example.org --include '/docs/**' --max-depth 2 --limit 10
```

Firecrawl [batch scrape](https://docs.firecrawl.dev/features/batch-scrape) fetches those URLs with caching disabled. The CLI asks for markdown, links, HTML and raw HTML because cleaned HTML can omit the document head. It matches results by requested URL, even when they arrive out of order. A missing result counts as a failed page. Tool timeouts stop the CLI. Firecrawl may still finish a submitted batch and charge credits.

## Interpret findings

When multiple pages link to the same broken destination, the report lists that destination first under **Shared broken links**. Start with the destination affecting the most pages. JSON exposes the same list as `sharedBrokenLinks`, with `target` and `affectedPages`. The full findings still count every affected source page.

`--fail-on never` ignores audit findings, including failed page fetches. It still exits `2` if Firecrawl returns an invalid batch ID, a document without a usable URL, or a malformed HTTP status. In that case, the CLI cannot produce a trustworthy report.

- Link checks reuse page results, including redirect destinations. For other links the runner makes up to eight concurrent HEAD requests, once per URL. Path filters restrict scrapes, not HEAD requests. HEAD does not follow redirects or send the Firecrawl key. Some servers reject HEAD even when GET works. The runner blocks nonpublic addresses except the exact loopback IP origin used for local fixtures.
- Response times and redirect counts depend on metadata. Total job duration includes discovery, polling and link checks. HTML weight counts UTF-8 bytes without images, scripts or other downloads.
- Previews often set `noindex` on purpose. Keep `--fail-on error` if that warning should not block a merge.
- JSON includes `pages`, `findings`, `errors`, `warnings` and `durationMs`. Reports mask the Firecrawl key and common sensitive query values such as `token`, `api_key` and `signature`. Two URLs that differ only by a hidden value still count as separate pages. Avoid credentials in URLs and review the report before sharing it publicly.

## Use a report in later steps

Give the action step `id: audit`. Read `${{ steps.audit.outputs.report-path }}` on the same runner. Use `if: always()` on a following step to inspect counts after an audit failure. Tool failures may produce no report. The CLI also appends markdown to `GITHUB_STEP_SUMMARY` when set.

Comments use the workflow's `GITHUB_TOKEN` and need `pull-requests: write`. Fork PRs typically lack secrets and write access. Run secret-backed audits only on trusted workflows. The action shortens long comments and keeps the full report in the artifact.

## Reproduce the self-test

Run `npm run build` and `node --test scripts/crawl/*.test.js` offline after installing dependencies. The SDK talks to local HTTP fixtures. `example-map.json` and `example-batch.json` come from the [public smoke run](https://github.com/tyler-james-bridges/qai-cli/actions/runs/49414118786). The other responses exercise partial batches, filters and retries.

The [workflow](../.github/workflows/qai-crawl-self-test.yml) serves `/clean` and `/broken` on the runner. A local v2 adapter fetches the fixture HTML because hosted Firecrawl cannot reach localhost. The CLI checks the dead link with a real HEAD request. Both jobs pass only when the action returns the expected outcome and counts. Dispatch with `demonstrate_failure` enabled to leave the broken job red. Manual runs also audit one public page when the Firecrawl secret is set.
