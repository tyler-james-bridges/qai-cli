const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// The challenge checks the measurements before generating these five views.
const views = {
  redirect: ['Redirect', 'wrong turns', 'On every guide, clicking Pricing opened the homepage.'],
  removed: ['No link', 'missing links', 'All 100 guides still load. The Pricing link is gone.'],
  empty: ['Blank', 'failed clicks', 'All 100 guides led to the same blank pricing page.'],
  restored: ['Repair', 'working links', 'Every guide led to Starter at $9 and Team at $29 a month.'],
  partial: ['Partial', 'missing result', 'Same recording as Repair. We withheld the result for guide 100.'],
};

// Keep the original verdict in the evidence. Never give an expired pass as current advice.
const expiryScript = `
const repair = document.querySelector('article.pass');
const deadline = Date.parse(repair.querySelector('.expiry').dateTime);
function checkAge() {
  const remaining = deadline - Date.now();
  if (remaining >= 0) {
    setTimeout(checkAge, remaining + 1);
    return;
  }
  repair.classList.add('expired');
  repair.querySelector('strong').textContent = 'EXPIRED';
  const choice = document.querySelector('input[value=restored]');
  choice.setAttribute('aria-label', 'Repair: evidence expired');
  choice.nextElementSibling.textContent = '?';
}
checkAge();`;
const scriptHash = createHash('sha256').update(expiryScript).digest('base64');

function text(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function capture({ id, sample, passed }, png) {
  if (!sample) {
    return `<figure><figcaption>Missing evidence <code>/guide/100</code></figcaption>
      <div class="missing"><div class="matrix" aria-hidden="true">
      ${'<i></i>'.repeat(passed)}<i>?</i></div><p>Guide 100<br><b>No recording supplied</b></p>
      </div></figure>`;
  }
  const path = sample.finalUrl
    ? [...sample.redirects, { url: sample.finalUrl, status: sample.status }]
      .map((hop) => `${new URL(hop.url).pathname} ${hop.status}`).join(' › ')
    : 'No Pricing link';
  const alt = sample.visibleLines?.join(', ') ?? 'Guide without a Pricing link';
  return `<figure><figcaption><span>Guide 1 only</span><b>${text(path)}</b>
    </figcaption><img width="640" height="360" src="data:image/png;base64,${png}"
    alt="Browser capture: ${text(alt || 'Blank pricing page')}">
    ${id === 'empty' ? '<small>Chrome captured an empty page.</small>' : ''}</figure>`;
}

function panel(row, png) {
  const { id, title, label, exitCode, passed, failed, gaps, linkErrors, observedAt } = row;
  const [, outcome, explanation] = views[id];
  const number = failed || gaps || passed;
  const recorded = observedAt.slice(0, 19).replace('T', ' ');
  const sameDay = row.freshUntil.slice(0, 10) === observedAt.slice(0, 10);
  const until = row.freshUntil.slice(sameDay ? 11 : 0, 19).replace('T', ' ');
  const observed = sampleText(row);
  const strip = '<i></i>'.repeat(passed) + '<i class="bad"></i>'.repeat(failed + gaps);
  return `<article class="${id} ${['pass', 'fail', 'review'][exitCode]}" aria-label="${text(title)}">
    <div class="decision">
      <h2>${linkErrors} crawl errors.<br><em>${number} ${outcome}.</em></h2>
      <p>${explanation}</p>
      <div class="score"><strong role="status">${text(label)}</strong>
        <span>${passed}/100 verified</span></div>
      <div class="strip" aria-hidden="true">${strip}</div>
      <div class="timing">Recorded ${text(recorded)} UTC · Expires
        <time class="expiry" datetime="${text(row.freshUntil)}">${text(until)} UTC</time></div>
      <div class="renew">Run <code>npm run demo:assurance</code> for fresh evidence.</div>
    </div>
    ${capture(row, png)}
    <details><summary>Inspect evidence</summary>
      <dl><dt>Required</dt>
      <dd>Each Pricing link opens /pricing with Starter $9/month and Team $29/month.</dd>
      <dt>${row.sample ? 'Guide 1' : 'Guide 100'}</dt><dd>${text(observed)}</dd></dl>
      <p>Recorded verdict: ${text(label)}.
      ${passed} verified, ${failed} failed, ${gaps} missing.
      ${id === 'partial' ? 'This replay uses the same crawl as Repair.' : 'The image shows guide 1 only.'}</p>
      <a href="${id}/task.json">Requirements</a><a href="${id}/browser.json">Browser log</a>
      <a href="${id}/verdict.json">Verdict</a>
      <a href="${id === 'partial' ? 'restored' : id}.html">Crawl report</a>
    </details></article>`;
}

function sampleText({ sample }) {
  if (!sample) return 'No observation. The other 99 guides cannot establish this result.';
  if (!sample.linkCount) return 'No link named Pricing.';
  const lines = sample.visibleLines.join(' · ') || 'No visible text';
  return `${new URL(sample.finalUrl).pathname} · HTTP ${sample.status} · ${lines}`;
}

function overview(claim, rows, captures) {
  const styles = readFileSync(join(__dirname, 'false-fix.css'), 'utf8');
  const cases = Object.keys(views).map((id) => rows.find((row) => row.id === id));
  const choices = cases.map(({ id, title, label }, index) => `
    <label><input type="radio" name="attempt" value="${id}" ${index ? '' : 'checked'}
      aria-label="${views[id][0]}: ${text(title)}, ${text(label)}">
      <span aria-hidden="true">${{ FAIL: '×', PASS: '✓', 'NEEDS HUMAN REVIEW': '?' }[label]}</span>
      ${views[id][0]}</label>`);
  const rules = cases.map(({ id }) =>
    `main:has([value=${id}]:checked) .${id}{display:grid}`);
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none';
  script-src 'sha256-${scriptHash}'">
<title>QAI · Pricing review</title><style>${styles}${rules.join('\n')}</style>
<header><h1 class="brand"><b>QAI</b>Pricing review</h1><span>Local demo</span></header>
<main><div class="claim"><span>Sample claim</span>“${text(claim)}”</div>
<div class="choices" role="radiogroup" aria-label="Compare attempts">${choices.join('')}</div>
${cases.map((row) => panel(row, captures.get(row.id))).join('')}
</main><footer><a href="before.html">Original 404</a><a href="results.json">All results</a>
<span>Offline snapshot</span></footer><script>${expiryScript}</script></html>`;
}

module.exports = { overview };
