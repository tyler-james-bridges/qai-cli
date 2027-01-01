# Intentional Bugs in Demo Site

This site contains intentional bugs for testing qai. `docs/smoke/` is a separate clean page and is not part of this list.

| Bug                                    | Category      | Severity | Location                 |
| -------------------------------------- | ------------- | -------- | ------------------------ |
| Broken "Resources" link                | Functional    | High     | index.html:15            |
| Missing alt text on hero image         | Accessibility | Medium   | index.html:23            |
| Hero image 404                         | Network       | Medium   | index.html:24            |
| Mobile nav doesn't work                | Functional    | High     | style.css:298, app.js:73 |
| Horizontal scroll on mobile            | Visual        | Medium   | style.css:129            |
| Missing focus styles                   | Accessibility | Medium   | style.css:248            |
| Form has no validation                 | Functional    | Medium   | app.js:30                |
| Email input wrong type                 | Accessibility | Low      | index.html:105           |
| Console error: undefined siteConfig    | JavaScript    | Medium   | app.js:7                 |
| Console error: undefined trackPurchase | JavaScript    | Medium   | app.js:61                |
| Console error: undefined analytics     | JavaScript    | Low      | app.js:91                |
| No required fields on form             | Functional    | Medium   | index.html:101-109       |
| Disabled button with no explanation    | UX            | Low      | index.html:90            |
| Scroll handler not throttled           | Performance   | Low      | app.js:79                |
| Generic form error message             | UX            | Low      | app.js:44                |

## Expected QA Findings

A thorough QA test should find:

- **3+** console errors
- **2+** accessibility issues
- **2+** mobile/responsive issues
- **1** broken link
- **1** 404 resource

## Testing This Site

```bash
# Via GitHub Actions
Go to Actions → qai → Run workflow
URL: https://tyler-james-bridges.github.io/qai-cli/

# Via Visual Regression
Go to Actions → Visual Regression Testing → Run workflow
URL: https://tyler-james-bridges.github.io/qai-cli/
```
