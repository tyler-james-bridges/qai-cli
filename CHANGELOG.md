# Changelog

## 3.5.0

- Add `qai crawl <url>`. Firecrawl maps the site, then batch-scrapes those URLs (or crawls when map returns nothing). Each page is audited, and the command writes a markdown report plus JSON. Exit 1 when findings meet `--fail-on` (default `error`). Exit 2 when the key is missing, the URL is bad, or Firecrawl fails.
- Run that audit from the root GitHub Action by passing `firecrawl-api-key`. Scan still runs when the key is omitted. The action uploads the report and can update a sticky pull request comment.

## Unreleased

- Add `qai flow <url> <goal>`. Playwright snapshots the page; Jev picks one action from that closed set; only `--data` values are typed. Each step logs the action, Jev latency, and token or cost fields when the API returns them, plus total wall time.
- After an action, wait until the accessibility snapshot changes and the network is idle, so a client-side navigation is not judged from the previous page.
- Offer a fill only when the `--data` key matches the field name, so one value is not typed into every textbox.
- Fail a submit that would pass a textbox with no matching `--data` key, instead of finishing `done` on an empty field.
