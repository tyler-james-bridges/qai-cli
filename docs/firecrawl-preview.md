# What broke on the pages I didn't touch?

A shared navigation change can break every guide without taking any of the guides offline. Checking one URL returns 200. Checking the link tells you where a reader gets stuck.

## Reproduce the failure without a key

From a checkout of this repository with Node 20.19+ and npm 10+, run:

```sh
npm ci
npm run demo:crawl
```

Open `before.html` in the directory printed at the end. Pick a source page, then select **Copy evidence**. The report ties 100 affected pages to one destination, `/pricing`. The runner issued one HEAD request for that destination. You can fix the shared route once instead of changing 100 guides.

![Local demo: the source diagram connects 100 guides to the same pricing route returning HTTP 404.](crawl-preview.png)

Open `after.html`. The repair counts as verified because the audit checked all 100 baseline pages again. A smaller map with fewer errors would not establish that the link was fixed. The [local demo](../scripts/crawl/demo.js) uses an HTTP adapter for Firecrawl v2 and a real loopback endpoint for the pricing link.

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
