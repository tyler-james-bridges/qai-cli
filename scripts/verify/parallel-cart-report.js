// Offline demo only. Prices come from the three fixed local storefronts.
function cartReport({ parts, quotes, proposal, mixed, control }) {
  const sum = (row) => row.reduce((a, b) => a + b, 0);
  const rows = quotes.map((prices, i) => `<tr><th>Round ${i + 1}</th>${prices.map((price, j) =>
    `<td class="${price === proposal[j] ? 'picked' : ''}">$${price}</td>`).join('')}
    <td>$${sum(prices)}</td></tr>`);
  const verdict = (report) => {
    const hashes = report.criteria.map((c) => c.evidence[0].subject.snapshotSHA256);
    const verified = report.verdict === 'pass';
    const n = new Set(hashes).size;
    return `<section class="${verified ? 'pass' : 'review'}">
      <div><strong>$${sum(proposal)}</strong><b>${verified ? 'PASS' : 'NEEDS REVIEW'}</b></div>
      <p>${verified ? 'Control: all three prices appeared in one snapshot.' :
    'Each price passed. No single round offered this total.'}</p>
      <div class="hashes">${hashes.map((h, i) =>
    `<span>${parts[i]} <code>${h.slice(0, 7)}</code></span>`).join('')}</div>
      <small>${n === 1 ? '1 shared snapshot' : `${n} different snapshots`} · Local browser evidence</small>
    </section>`;
  };
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
  <title>QAI · The phantom cart</title><style>
  *{box-sizing:border-box}body{margin:auto;max-width:680px;color:var(--foreground,#191f21);
    font:15px/1.45 var(--font-sans,system-ui);font-variant-numeric:tabular-nums}
  header,div,nav{display:flex;align-items:center;justify-content:space-between;gap:8px}
  header{margin-bottom:14px}header b{font-size:22px;letter-spacing:-.055em;font-weight:820}
  table{border-collapse:collapse;text-align:right;width:100%;font-size:clamp(12px,3.2vw,15px)}
  th,td{padding:9px 4px;border-bottom:1px solid var(--border,#dadee0)}
  th:first-child{text-align:left}thead th{font-weight:500}tbody td:last-child{font-weight:650}
  .picked{background:var(--warning-surface,#fff0d4);font-weight:750}
  nav{margin:16px 0 8px;justify-content:start}label{cursor:pointer;display:flex;align-items:center;
    gap:4px;min-height:40px;padding:4px;font-size:14px}input{margin:0}
  section{padding:16px;border-radius:var(--radius,10px)}section b{font:600 13px monospace}
  .review{background:var(--warning-surface,#fff0d4)}.pass{background:var(--success-surface,#e2f3ed)}
  .pass,main:has(#same:checked) .review{display:none}main:has(#same:checked) .pass{display:block}
  strong{font-size:30px;letter-spacing:-.04em;line-height:1.1}p{margin:8px 0 14px}
  .hashes{justify-content:start;gap:6%;font-size:13px;margin-bottom:10px}
  code{display:block;font-size:12px}small{font-size:12px}footer{margin-top:10px;font-size:13px}
  </style><main><header><b>QAI</b><span>12 robotics kits · $400 budget</span></header>
  <table aria-label="Prices per class of 12, lowest quotes highlighted"><thead><tr>
  <th>Shop</th>${parts.map((part) => `<th>${part}</th>`).join('')}<th>Total</th></tr></thead>
  <tbody>${rows.join('')}</tbody></table>
  <nav aria-label="Evidence source">
  <label><input name="view" type="radio" checked>Mix lowest prices</label>
  <label><input id="same" name="view" type="radio">Same-time control</label></nav>
  ${verdict(mixed)}${verdict(control)}
  <footer>Local simulation. Codes identify the saved site version for each quote.</footer>
  </main></html>`;
}

module.exports = { cartReport };
