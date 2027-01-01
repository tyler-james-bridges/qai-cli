const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// The controls select precomputed QAI decisions. No scoring rules live in the UI.
function mount({ catalog, examples, cases }) {
  const doc = globalThis.document;
  const $ = (id) => doc.getElementById(id);
  const { offers } = catalog;
  const fields = ['product', 'price', 'delivery'];
  const name = (item) => ({
    'WH-1000XM6/B': 'XM6 · Black', 'WH1000XM6/P': 'XM6 · Sand Pink',
    'WHCH520/B': 'CH520 · Black', 'MDREX14AP/B': 'EX14AP · Black',
  }[item.product] || item.product);
  for (const key of fields) {
    for (const item of offers) {
      const option = doc.createElement('option');
      option.value = item.lines[key];
      option.textContent = `${name(item)} · ${item[key]} · L${option.value}`;
      $(key).append(option);
    }
    $(key).addEventListener('change', () => show());
  }
  function show(id) {
    if (id) {
      for (const key of fields) $(key).value = examples[id].pick[key];
    }
    const result = cases.find(({ pick }) => fields.every((k) => pick[k] === +$(k).value));
    const [product, price, delivery] = fields.map((k) => offers[$(k).selectedIndex]);
    const mode = result.status === 'pass' ? 'pass' : result.amountsMatch ? 'twin' : 'fail';
    const ownerCount = new Set([product, price, delivery]).size;
    $('stage').dataset.mode = mode;
    $('title').textContent = name(product);
    $('headphones').style.display = product.product.includes('1000XM6') ? '' : 'none';
    $('headphones').classList.toggle('pink', product.product.endsWith('/P'));
    $('amount').textContent = price.price;
    $('when').textContent = 'Est. ' + delivery.delivery;
    $('decision').textContent = mode === 'pass' ? 'Verified · One product'
      : mode === 'twin' ? 'Rejected · Right numbers, wrong source' : 'Rejected · Mixed products';
    $('explain').textContent = id === 'twin'
      ? 'The price is right. The citation is for Sand Pink.'
      : id === 'repair' ? 'The agent changed one citation. The price stayed the same.'
        : id === 'splice' ? 'The $9.99 belongs to earbuds. The date belongs to a different pair.'
          : `Three citations from ${ownerCount} product${ownerCount === 1 ? '' : 's'}.`;
    for (const key of fields) {
      const source = offers[$(key).selectedIndex];
      const row = $(key + '-row');
      row.querySelector('b').textContent = source[key];
      row.querySelector('code').textContent = 'L' + source.lines[key];
      row.querySelector('small').textContent = name(source);
      row.querySelector('i').textContent = source === product ? '✓' : '×';
      row.classList.toggle('wrong', source !== product);
    }
    for (const button of doc.querySelectorAll('[data-pick]')) {
      button.setAttribute('aria-pressed', button.dataset.pick === id ? 'true' : 'false');
    }
    $('position').textContent = `Case ${cases.indexOf(result) + 1} of ${cases.length}` +
      ` · ${result.amountsMatch ? 'Values match' : 'Values differ'} · ${result.status}`;
    for (const cell of $('matrix').children) {
      cell.classList.toggle('selected', +cell.dataset.index === cases.indexOf(result));
    }
  }
  for (const button of doc.querySelectorAll('[data-pick]')) {
    button.addEventListener('click', () => show(button.dataset.pick));
  }
  for (const [index, result] of cases.entries()) {
    const cell = doc.createElement('i');
    cell.dataset.index = index;
    cell.className = result.status === 'pass' ? 'pass' : result.amountsMatch ? 'twin' : 'fail';
    $('matrix').append(cell);
  }
  show('splice');
}

function render(data) {
  const { cases, matched, passed } = data;
  const script = `(${mount.toString()})(${JSON.stringify(data).replaceAll('<', '\\u003c')});`;
  const hash = createHash('sha256').update(script).digest('base64');
  const style = readFileSync(join(__dirname, 'shopping.css'), 'utf8');
  const rows = ['product', 'price', 'delivery'].map((key) => `
    <div id="${key}-row" class="row"><i></i><code></code><b></b><small></small></div>`);
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';base-uri 'none';
  style-src 'unsafe-inline';script-src 'sha256-${hash}'">
<title>QAI · The deal that never existed</title><style>${style}</style>
<header><b>QAI</b>Agent stress test<span>Firecrawl Scrape</span></header>
<main id="stage"><nav aria-label="Claude red-team proposals">
<button data-pick="splice">Mixed deal</button><button data-pick="twin">Same price</button>
<button data-pick="repair">Repair</button></nav>
<section aria-live="polite"><div class="offer"><div><span id="title"></span>
<h1 id="amount"></h1><div id="when"></div></div>
<svg id="headphones" viewBox="0 0 152 134" width="144" aria-hidden="true">
<path d="M19 90V65a57 57 0 0 1 114 0v25" fill="none" stroke="#1b2126" stroke-width="12"/>
<path d="M13 68Q15 9 72 3" fill="none" stroke="#596067" stroke-width="2"/>
<g transform="rotate(-16 30 96)"><rect x="5" y="72" width="38" height="54" rx="19" fill="#32393e"/>
<rect x="26" y="64" width="26" height="66" rx="13" fill="#171b20"/></g>
<g transform="rotate(16 122 96)">
<rect x="109" y="72" width="38" height="54" rx="19" fill="#32393e"/>
<rect x="100" y="64" width="26" height="66" rx="13" fill="#171b20"/></g></svg></div>
<div class="summary"><b id="decision"></b><p id="explain"></p></div>
<div class="key">Claim<span>Source on Sony’s page</span></div>${rows.join('')}
</section>
<div class="foot">Claude challenge · OpenAI repair<br>Sony US snapshot · Dec 16, 2026</div>
<details><summary>Explore ${cases.length} combinations</summary>
<div class="legend">
  <div><b>${cases.length - matched}</b>Wrong values</div>
  <div><b>${matched - passed}</b>Right values<br>Wrong source</div>
  <div><b>${passed}</b>Fully sourced</div>
</div>
<label>Product<select id="product"></select></label>
<label>Price<select id="price"></select></label>
<label>Delivery<select id="delivery"></select></label>
<p id="position"></p><div id="matrix" aria-hidden="true"></div>
<p>Each square is one test. Select a product, price and delivery source to see its verdict.</p>
<a href="matrix.json">All results</a> · <a href="catalog.json">Source lines</a></details>
<details><summary>Inspect the run</summary>
<p>Claude deliberately mixed citations on one <a href="${data.catalog.url}">Sony US</a> page.
Firecrawl supplied the page. A fresh OpenAI agent received the rejected claim, QAI’s verdict and
the catalog. Its correction matched the reference repair. No checkout or delivery guarantee.</p>
<p><a href="splice-verdict.json">Mixed</a> · <a href="twin-verdict.json">Same price</a> ·
<a href="repair-verdict.json">Repair</a> ·
<a href="incomplete-verdict.json">Missing evidence</a></p>
</details></main><script>${script}</script></html>`;
}

module.exports = { render };
