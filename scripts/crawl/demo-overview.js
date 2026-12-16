// Demo-only: labels and file names come from the three fixed local runs in demo.js.
function overview(runs) {
  const [production, preview, repair] = runs;
  const rows = runs.map(
    ({ name, label, guide, destination, code, affected, digest }) => `
    <tr class="${code ? 'blocked' : 'passed'}">
      <th scope="row"><a href="${label}.html">${name} <span aria-hidden="true">›</span></a></th>
      <td>HTTP ${guide}<small>HTML <code>${digest.slice(0, 10)}</code></small></td>
      <td><strong>HTTP ${destination}</strong><small>${affected} affected guides</small></td>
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
  header, footer { color: #51585b; font-size: 14px }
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
  a:focus-visible, summary:focus-visible { outline: 3px solid #2367c5; outline-offset: 4px }
  .passed strong { color: #086746 }
  .blocked { background: #fff0eb }
  .blocked strong, .blocked a { color: #a92c14 }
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
  <h1>The guide still loads.<br>Its pricing link broke.</h1>
  <p><code>/guide/1</code> returned 200 every time. The same <code>Pricing</code> link led to a
  ${preview.destination} on the preview. Restoring <code>/pricing</code> cleared the failure on all
  ${preview.affected} guides.</p>
  <table>
    <caption>HTML unchanged · open a run to inspect the evidence</caption>
    <thead><tr><th scope="col">Run</th><th scope="col">GET <code>/guide/1</code></th>
      <th scope="col">HEAD <code>/pricing</code></th><th scope="col">CLI result</th></tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table>
  <p>Open <b>Preview</b> and select a guide to see its path to the 404. In <b>Repair</b>,
  the Fixed tab shows the previous failure. The new HEAD returned ${repair.destination}.</p>
  <details><summary>How do we know the guide didn't change?</summary>
    <p>The demo hashes the HTML returned by a GET of <code>/guide/1</code> on each run.
    All three SHA-256 values match: <code>${production.digest}</code>.</p>
    <p>This measures the guide's HTML, not a Git diff. QAI checked the shared link once per run.</p>
  </details>
</main>
<footer>Offline snapshots · keep these files together.
  Replay with <code>npm run demo:crawl</code>.</footer>
</html>\n`;
}

module.exports = { overview };
