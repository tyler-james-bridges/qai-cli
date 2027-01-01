// Demo-only: labels and file names come from the fixed local runs in demo.js.
function overview(runs) {
  const [production, , removed] = runs;
  const rows = runs.map(
    ({ name, label, guide, destination, code, affected, digest }) => `
    <tr class="${code ? 'blocked' : 'passed'}">
      <th scope="row"><a href="${label}.html">${name} <span aria-hidden="true">›</span></a></th>
      <td>HTTP ${guide}<small>HTML <code>${digest.slice(0, 10)}</code></small></td>
      <td>${destination === null ? '<strong>Not requested</strong><small>Link removed</small>' : `<strong>HTTP ${destination}</strong><small>${affected} affected guides</small>`}</td>
      <td><strong>${code ? 'Blocked' : 'Passed'}</strong><small>Exit ${code}</small></td>
    </tr>`,
  );

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<title>QAI · The unchanged guide</title>
<style>
  * { box-sizing: border-box }
  body { margin: auto; max-width: 1040px; padding: 0 5% 36px; color: #1c1e20;
    background: #fafaf8; font: 16px/1.5 system-ui, sans-serif }
  header { color: #51585b; font-size: 14px }
  header { display: flex; align-items: center; justify-content: space-between;
    padding: 18px 0; border-bottom: 1px solid #d9dad7 }
  header b { color: #1c1e20; font-size: 24px; letter-spacing: -.05em }
  h1 { font-size: clamp(30px, 4vw, 48px); line-height: 1.1; letter-spacing: -.04em;
    margin: 36px 0 16px; text-wrap: balance }
  p { max-width: 70ch }
  table { width: 100%; text-align: left; border-collapse: collapse;
    font-variant-numeric: tabular-nums }
  caption { text-align: left; margin: 18px 0 6px; font-weight: 600 }
  td, th { padding: 15px 10px; border-bottom: 1px solid #d9dad7 }
  thead { color: #50575b; font-size: 14px }
  tbody { background: white }
  small { display: block; color: #52575c }
  a { color: inherit; text-underline-offset: 4px }
  a:focus-visible, summary:focus-visible { outline: 3px solid #00887b; outline-offset: 4px }
  .passed strong { color: #006d63 }
  .blocked { background: #f0f1ff }
  .blocked strong, .blocked a { color: #5456c9 }
  .compare { display: inline-block; color: #102421; background: #00b8a6; text-decoration: none;
    border-radius: 8px; font-size: 15px; font-weight: 600; padding: 11px 16px; margin-top: 20px }
  details { margin: 20px 0; overflow-wrap: anywhere; font-size: 14px }
  summary { font-weight: 600; cursor: pointer }
  @media (max-width: 600px) {
    body { padding-inline: 12px; font-size: 15px }
    table, thead { font-size: 12px }
    td, th { padding: 12px 3px }
    small { font-size: 11px }
    small code { display: block; overflow-wrap: anywhere }
    th a { display: inline-block; padding: 12px 0 }
    th a span { display: none }
  }
</style>
<header><b>QAI</b> Local demo · Firecrawl v2 fixture</header>
<main>
  <h1>Two fixes. Zero crawl errors.<br>Which would you ship?</h1>
  <p>All 100 guides must keep their Pricing link. The destination must return HTTP 200.</p>
  <a class="compare" href="review.html">Compare preview and fixes</a>
  <table>
    <caption>Run evidence</caption>
    <thead><tr><th scope="col">Run</th><th scope="col">GET <code>/guide/1</code></th>
      <th scope="col">HEAD <code>/pricing</code></th><th scope="col">CLI result</th></tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table>
  <details><summary>Which runs changed the guide?</summary>
    <p>The demo hashes the HTML returned by a GET of <code>/guide/1</code> on each run.
    Production, Preview and Fix B match: <code>${production.digest}</code>.</p>
    <p>Fix A: <code>${removed.digest}</code>.</p>
    <p>Without <code>--require-link /pricing</code>, the <a href="control.html">same deletion</a>
    passes the ordinary crawl comparison.</p>
  </details>
</main>
</html>\n`;
}

module.exports = { overview };
