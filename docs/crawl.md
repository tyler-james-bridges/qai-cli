# qai crawl

`qai crawl <url>` audits a site or preview URL with the Firecrawl API and writes a markdown report plus JSON. It exits non-zero when findings meet `--fail-on`, so CI can go red.

Auth is `FIRECRAWL_API_KEY` only. The command never prints the key or writes it into the report. `fc-…` tokens and `Bearer` values are redacted if they show up in page text.

## Quick start

```bash
export FIRECRAWL_API_KEY
qai crawl https://example.com
qai crawl https://example.com --limit 10 --fail-on warn --report qai-crawl-report.md
```

The markdown report defaults to `qai-crawl-report.md`. JSON is written beside it (`qai-crawl-report.json`). `--json` also prints that JSON to stdout.

When `GITHUB_STEP_SUMMARY` is set, the markdown report is appended there.

## Flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `--limit <n>` | `100` | Maximum pages to audit, including the seed when it matches the filters. |
| `--max-depth <n>` | unset | Extra path segments below the seed. `0` keeps only the seed path. |
| `--include <glob>` | none | Repeatable. A page must match one include glob. |
| `--exclude <glob>` | none | Repeatable. Exclude wins over include. |
| `--fail-on error\|warn\|never` | `error` | Lowest severity that exits 1. |
| `--report <path>` | `qai-crawl-report.md` | Markdown report path. |
| `--json` | off | Print the JSON report to stdout as well as the file. |
| `--budget-ms <n>` | `3000` | Crawl-time response budget. Not a Lighthouse budget. |
| `--check-external` | off | Also HEAD links on other hostnames. |

Globs match the URL pathname. `*` is one path segment. `**` crosses segments. `**/about` matches `/about` and `/docs/about`.

`FIRECRAWL_API_URL` overrides the API base URL. The hosted default is `https://api.firecrawl.dev`. Use it for a self-hosted Firecrawl or a test double. It is not a credential.

## What it calls

The command uses `@mendable/firecrawl-js` (v2):

1. `map` discovers URLs (`sitemap: include`, same limit).
2. qai filters that list with the globs, depth, and host, then `batchScrape`s those URLs for markdown, HTML, and links.
3. If map returns no URLs, qai falls back to `crawl` with the same limit and `maxDiscoveryDepth`, then applies the same filters.

Firecrawl `includePaths` / `excludePaths` are regexes. qai does not send them. Include and exclude stay globs in this CLI.

After the documents come back, qai requests each page (GET, redirects followed manually) and HEAD-checks links with a concurrency of 8. A HEAD that returns 405 or 501 is retried with GET. Internal means the same hostname as the seed. External links are skipped unless `--check-external` is set.

## Exit codes

| Code | When |
| --- | --- |
| 0 | No findings at or above `--fail-on`. |
| 1 | At least one finding at or above `--fail-on`. |
| 2 | Tool error: missing key, bad URL, filters that match nothing, or Firecrawl is down. The message says what to do next. |

`--fail-on never` still exits 2 when the tool itself fails.

## Checks

Each check is a pure function. Severities below are what CI sees with the default `--fail-on error`: warnings are reported and do not fail the run.

### broken-links

Internal links that return 4xx, 5xx, or fail the request are **errors**. External links are checked only with `--check-external`, and a broken external link is a **warning** so a flaky third party does not fail the build.

### http-status

The page itself is **error** when the final status is missing or not 2xx. A redirect chain longer than 2 hops is a **warning**. Two hops is allowed. qai counts the hops itself.

### missing-content

| Finding | Severity |
| --- | --- |
| Near-empty body (under 40 characters of text) | error |
| Missing title | error |
| Missing h1 | error |
| More than one h1 | warning |
| Missing meta description | warning |
| Same title on more than one page (case-insensitive) | warning |

### performance

These are crawl-time signals, not Lighthouse scores. The response time is how long qai's own request took. Page weight is the `Content-Length` header when present, otherwise the HTML byte length Firecrawl returned.

| Finding | Severity |
| --- | --- |
| Response time over `--budget-ms` and at most 2x | warning |
| Response time over 2x `--budget-ms` | error |
| Page weight over 1,000,000 bytes | warning |
| Page weight over 2,000,000 bytes | error |

Unknown timing or weight is skipped.

### seo-basics

| Finding | Severity |
| --- | --- |
| `noindex` in robots or `x-robots-tag` | warning |
| Missing canonical | warning |
| Missing `lang` | warning |

`noindex` is a warning because some utility pages set it on purpose. It does not fail the default `--fail-on error`.

## Report

The markdown report starts with one summary line: pages, errors, warnings, and duration. Then a table of failing pages, then findings grouped by check. Pages with no findings are omitted from the table. A check with no findings says so.

## GitHub Action

The root action runs `qai crawl` when `firecrawl-api-key` is set. Without that input it still runs the existing scan action.

```yaml
- uses: tyler-james-bridges/qai-cli@v3
  with:
    url: ${{ env.PREVIEW_URL }}
    firecrawl-api-key: ${{ secrets.FIRECRAWL_API_KEY }}
    limit: '100'
    fail-on: error
```

Optional inputs: `limit`, `fail-on`, `include`, `exclude` (comma-separated globs), `comment` (`true` posts or updates a sticky pull request comment marked `<!-- qai-crawl-report -->`), and `firecrawl-api-url`.

Outputs: `report-path`, `errors`, `warnings`. The markdown and JSON reports are uploaded as the `qai-crawl-report-*` artifact.

`comment: true` needs `pull-requests: write` on the workflow token. The comment step edits the previous qai comment on that pull request. It does not fail the audit if GitHub rejects the comment.

Other flags (`--max-depth`, `--budget-ms`, `--check-external`) are CLI-only.

## Limits

- Discovery follows Firecrawl's map, capped by `--limit`. qai does not click through a browser.
- Same-page links and non-http links are not probed.
- A server that rejects HEAD with a status other than 405 or 501 can look broken even when GET would succeed.
- Redirect chains are measured from qai's request, not from Firecrawl metadata.
- The action schema leaves `firecrawl-api-key` optional so existing scan workflows keep working. Crawl mode requires the key and exits 2 without it.
