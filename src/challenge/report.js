const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');

function mount(data) {
  const doc = globalThis.document;
  const $ = (id) => doc.getElementById(id);
  const put = (id, value) => { $(id).textContent = value; };
  put('label', data.label);
  put('date', data.observedAt.slice(0, 16).replace('T', ' ') + ' UTC');
  put('title', data.repair ? 'The test passed with text missing.'
    : data.original === 'pass' ? 'The test caught every injected fault.' : 'Review this run.');
  put('target', data.target ? `Expected “${data.target}”` : 'No unique target');
  put('why', data.reason);
  if (!data.trials.length) return;
  $('evidence').hidden = false;
  const control = data.trials[0];
  $('baseline').src = control.crop;
  $('baseline').alt = 'Original browser capture';
  const faults = data.trials.filter((t) => !t.expected);
  if (data.missed) {
    const n = faults.length;
    const caught = faults.filter((t) => t.strengthened === false).length;
    put('why', `Original check: ${n - data.missed.length}/${n} faults caught. ` +
      `With QAI: ${caught}/${n} caught.`);
  }
  function show(t) {
    $('changed').src = t.crop;
    $('changed').alt = `${t.name} browser capture`;
    put('name', t.expected ? 'Control' : 'Injected fault');
    const cause = {
      partial: 'Only the start of the label fits. Its full text is still in the page.',
      clip: 'The label is clipped out of view but keeps its layout box.',
      opacity: 'The label is transparent but still takes up space.',
      mask: 'A CSS mask hides the characters without changing the text.',
      restore: 'The original view is back. Both checks should accept it.',
      control: 'Check the original view before injecting any faults.',
    };
    put('description', t.active ? cause[t.id] : 'Unstable capture. Review the evidence.');
    for (const key of ['original', 'strengthened']) {
      const value = t[key];
      const state = !t.active || value === null ? 'review' : value !== t.expected ? 'miss' : 'hit';
      $(key).dataset.state = state;
      put(key, state === 'review' ? 'Review' : t.expected ? value ? 'Passed' : 'False alarm'
        : value ? 'Missed' : 'Caught');
    }
    put('signal', t.paint.reason);
    put('css', Object.entries(t.styles).map(([k, v]) => `${k}: ${v}`).join('; ') || 'No change');
    put('hash', t.imageSHA256);
    for (const btn of $('pick').children) {
      btn.setAttribute('aria-pressed', String(btn.dataset.id === t.id));
    }
  }
  const choices = data.trials.length === 1 ? data.trials : data.trials.slice(1);
  for (const row of choices) {
    const button = doc.createElement('button');
    button.textContent = ({ partial: 'Truncate', clip: 'Clip', opacity: 'Fade', mask: 'Mask',
      restore: 'Restore' })[row.id] || row.name;
    button.dataset.id = row.id;
    button.title = row.name;
    button.onclick = () => show(row);
    $('pick').append(button);
  }
  show(choices.find((t) => data.missed?.includes(t.id)) || choices[0]);
  if (data.repair) {
    $('repair').hidden = false;
    put('code', data.repair.assertion);
  }
}

function render(report, captures) {
  const trials = report.trials.map((t) => ({ ...t,
    crop: 'data:image/png;base64,' + captures.get(t.id).toString('base64') }));
  const safe = JSON.stringify({ ...report, trials }).replaceAll('<', '\\u003c');
  const script = `(${mount.toString()})(${safe});`;
  const hash = createHash('sha256').update(script).digest('base64');
  const css = readFileSync(join(__dirname, 'report.css'), 'utf8');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:;
  style-src 'unsafe-inline'; base-uri 'none'; script-src 'sha256-${hash}'">
<title>QAI · Check the test</title><style>${css}</style><main>
<header><b>QAI</b><span>Check the test</span><small id="date"></small></header>
<h1 id="title"></h1><p id="why"></p>
<section id="evidence" hidden>
  <div class="bar"><b id="target"></b><span>Browser captures</span></div>
  <div class="sheet"><figure><figcaption>Original</figcaption><img id="baseline"></figure>
    <figure><figcaption id="name"></figcaption><img id="changed"></figure></div>
  <nav id="pick" aria-label="Recorded challenges"></nav>
  <div aria-live="polite" aria-atomic="true"><p id="description"></p>
  <div class="check"><span id="label"></span><b id="original"></b></div>
  <div class="check">Same check + QAI<b id="strengthened"></b></div>
  <p id="signal"></p></div>
  <details><summary>Inspect the evidence</summary>
    <p>Browser screenshots cropped to the same area. QAI muted only the text, then restored it.
    A changed pixel is evidence of paint, not a guarantee of readability.</p>
    <p>Applied style</p><code id="css"></code>
    <p>Target screenshot SHA-256</p><code id="hash"></code>
    <div id="repair" hidden><p>Keep your assertion. Add this check on the same locator.</p>
      <pre><code>const { assertPainted } = require('qai-cli/challenge');
<span id="code"></span></code></pre></div>
  </details>
</section></main><script>${script}</script></html>`;
}
module.exports = { render };
