# What broke on the pages I didn't touch?

Removing `/pricing` can break the Pricing link on every guide while the guides themselves still return 200. Here's how to see the failure on a page whose HTML never changed.

## Reproduce the failure without a key

Use Node 20.19+ and npm 10+. From the checkout containing this demo, run:

```sh
npm ci
npm run demo:crawl
```

Open the printed `file:` URL for `index.html`. The preview and Fix A should both block. The demo exits `0` when all four snapshots and the control match expectations.

1. Compare **Production** and **Preview**. The demo fetches `/guide/1` from two local servers. Both return 200 and the same HTML hash. Expand the disclosure to see the full SHA-256. This comparison is a fixture check, not an inference about source control.
2. Select **Preview** (`before.html`). The line from `/guide/1` ends at `/pricing` with HTTP 404. Select another guide and choose **Copy evidence** to see the same failure from a different source. QAI probed the destination once for all 100 guides.
3. Open **Compare preview and fixes**. Choose a guide and switch to **Fix A**. All 100 guides still load. None links to Pricing. No request went to `/pricing`. Open `control.html` to see the ordinary comparison accept that deletion.
4. Switch to **Fix B**. The same guide still links to Pricing. One HEAD request returned 200. Check `probes.json` for the recorded statuses and the two different hashes of `/guide/1`.

![Local demo: the source diagram connects 100 guides to the same pricing route returning HTTP 404.](crawl-preview.png)

The [demo](../scripts/crawl/demo.js) uses a local HTTP adapter for Firecrawl v2. It makes real loopback requests for the guide and pricing route. The servers stop after the run. Keep the HTML files together and open them in a browser. Each run also saves Markdown and JSON alongside the HTML.

## Check a real deployment

Set `FIRECRAWL_API_KEY` through your environment or secret manager. Set `PRODUCTION_URL` and `PREVIEW_URL` to public URLs for the same project. These commands use Firecrawl credits.

```sh
node src/index.js crawl "$PRODUCTION_URL" --limit 5 --fail-on never \
  --json main.json --report main.md

node src/index.js crawl "$PREVIEW_URL" --limit 5 --baseline main.json \
  --require-coverage --html review.html
```

QAI calls [Map](https://docs.firecrawl.dev/features/map) for discovery and [Batch Scrape](https://docs.firecrawl.dev/features/batch-scrape) for the selected pages. It compares paths and queries across the two hosts. It reuses fetched statuses and sends HEAD requests for other internal links. `--limit` caps scraped pages, not HEAD requests.

Read the verdict before the counts:

- **New failure:** inspect the source and destination together. Check that the URL a browser opens matches the one in the report.
- **Existing issue:** the baseline already contained this finding. It stays visible without blocking the preview by itself.
- **Coverage gap:** inspect the sitemap, filters and page cap. A page missing from the map is different from a page returning 404. Strict coverage blocks a missing page even when the error count is zero.

Five pages are a sample. Use the same filters for both runs. For critical pages, check that the trusted baseline contains those routes in the first place. In CI, store that JSON outside the PR author's control. See the [Action setup](../README.md#github-action-for-previews) and [coverage rules](crawl.md#require-the-same-pages-on-every-deploy).

## Hosted example: Firecrawl's own documentation

On December 15, 2026, [this GitHub Actions run](https://github.com/tyler-james-bridges/qai-cli/actions/runs/49661921180/job/152962561705) used hosted Firecrawl to audit the [Map](https://docs.firecrawl.dev/features/map), [Crawl](https://docs.firecrawl.dev/features/crawl), [Scrape](https://docs.firecrawl.dev/features/scrape), [Search](https://docs.firecrawl.dev/features/search) and [Batch Scrape](https://docs.firecrawl.dev/features/batch-scrape) pages. All five returned HTTP 200 with nonempty Markdown. The recorded summary was:

```text
Pages crawled: 5 | Errors: 0 | Warnings: 0 | Duration: 24138 ms
```

The run was report-only. The workflow separately checked the scope and required at least two distinct successful pages with content. This was one crawl of selected routes, not a comparison or a claim about the entire site.

```sh
node src/index.js crawl https://docs.firecrawl.dev/ \
  --include '/features/{map,scrape,crawl,batch-scrape,search}' \
  --limit 5 --fail-on never --html qai-crawl.html
```

To repeat it from GitHub, run [QAI crawl self-test](../.github/workflows/qai-crawl-self-test.yml) manually with `docs_audit` enabled and a repository secret named `FIRECRAWL_API_KEY`. Download `live-smoke` to inspect the three reports. Ordinary PR runs use local fixtures.
