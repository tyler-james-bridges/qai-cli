const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createGauntlet } = require('./engine');
const { workstation } = require('./workstation');

function mount(engine, original) {
  const doc = globalThis.document;
  const $ = (id) => doc.getElementById(id);
  const money = (n) => '$' + n.toLocaleString('en-US');
  const names = { computer: 'Computers', display: 'Displays', input: 'Input kits' };
  const labels = { pass: 'Pass', fail: 'Blocked', needs_human_review: 'Review required' };
  const settings = ['seats', 'budget', 'days'];
  let run;
  let timer;
  const text = (id, value) => { $(id).textContent = value; };
  function describe(event) {
    switch (event.type) {
    case 'mission': return 'Mission locked. Check quantity, cost, delivery and connectors.';
    case 'dispatch': return `Request quotes: ${event.active.map((r) => names[r]).join(', ')}.`;
    case 'proposal': return `${names[event.role]}: ${event.answer.error ||
      event.answer.ids.join(', ') || 'No eligible offers'}.`;
    case 'retry': return `Retry only ${event.active.map((r) => names[r]).join(', ')}.`;
    case 'plan': return `Initial plan: ${money(event.total)} with freight.`;
    case 'change': return `${engine.faults[event.fault]}: ${event.id} ${event.field} ` +
      `${event.from} → ${event.to}.`;
    case 'authorize': return `Compatible set approved at ${money(event.total)} including freight.`;
    case 'blocked': return `Cheapest compatible set: ${money(event.total)}. ${event.reason}`;
    case 'submit': return event.attempt === 2 ? `Retry with the same order key: ${event.key}.`
      : `Send simulated request: ${event.key}.`;
    case 'order': return `Simulator logged ${event.qty} × ${event.id} for ${money(event.amount)}.`;
    case 'lost': return 'Computer confirmation lost. Check whether a retry is safe.';
    case 'reconcile': return event.found ? 'Found the original receipt. No second order.'
      : 'Receipt lookup failed. Stop and ask for review.';
    case 'verdict': return event.reason;
    default: return event.type;
    }
  }

  function draw(position) {
    const events = run.events.slice(0, position);
    const current = events.at(-1);
    const done = current.type === 'verdict';
    const { seats, budget } = run.mission;
    const first = events.find((e) => e.type === 'plan');
    const approved = events.find((e) => e.type === 'authorize');
    const finalPlan = approved || events.find((e) => e.type === 'blocked');
    const lookup = events.find((e) => e.type === 'reconcile');
    const orders = events.filter((e) => e.type === 'order');
    const cost = done ? run.total : finalPlan?.total ?? first?.total;
    const state = done ? run.verdict : 'replay';
    $('result').dataset.state = state;
    text('status', done ? labels[state] : 'Replay');
    text('headline', !done ? `Event ${position} of ${run.events.length}`
      : state === 'pass' ? `${seats} seats. ${money(budget - cost)} left.`
        : state === 'fail' ? cost ? `${money(cost - budget)} over budget.` : 'No complete kit.'
          : orders.length ? 'Check the receipt.' : 'Evidence missing.');
    text('reason', done && lookup?.found
      ? 'Recovered the lost confirmation. One computer order, no duplicate.' : describe(current));
    text('seatsReady', `${done ? run.seats : 0}/${seats} verified`);
    const requests = events.filter((e) => e.type === 'submit').length;
    const attempts = `${requests} request${requests === 1 ? '' : 's'}`;
    text('count', `${attempts} · ${orders.length} simulated order${orders.length === 1 ? '' : 's'}`);
    text('amount', cost == null ? 'No quote' : `${money(cost)} / ${money(budget)}`);
    $('choices').replaceChildren();
    for (const [i, role] of engine.roles.entries()) {
      const row = doc.createElement('div');
      const quotes = events.filter((e) => e.type === 'proposal' && e.role === role);
      const before = first?.ids[i];
      const after = finalPlan?.items[i];
      const order = orders.find((entry) => entry.key === `lab/${role}`);
      const missing = role === 'computer' && events.some((e) => e.type === 'lost') && !lookup?.found;
      const stage = missing ? 'Unconfirmed' : order ? 'Recorded'
        : done ? 'On hold' : approved ? 'Approved' : 'Pending';
      $('room').querySelector(`[data-part="${role}"]`).dataset.stage = stage;
      text(`${role}-state`, stage === 'Recorded' ? `${order.qty} ordered` : stage);
      const changed = before && after && before !== after.id;
      const item = after?.id ?? before ?? quotes.at(-1)?.answer.ids?.[0];
      const tag = changed ? `${before} → ${after.id}` : item || 'No quote';
      const value = after ? money(after.unit * seats + after.freight)
        : done ? 'Held' : quotes.length ? 'Quoted' : 'Pending';
      for (const field of [names[role], tag, value]) {
        const cell = doc.createElement('span');
        cell.textContent = field;
        row.append(cell);
      }
      if (changed) row.className = 'changed';
      $('choices').append(row);
    }
    const computer = finalPlan?.items[0];
    const note = first && first.total !== finalPlan?.total ? `Was ${money(first.total)}. ` : '';
    const port = computer?.port === 'DP' ? 'DisplayPort' : 'HDMI';
    text('changes', computer ? `${note}${port} · ` +
      `Day ${Math.max(...finalPlan.items.map((item) => item.days))}. Freight included.`
      : 'No approved plan at this step.');
    for (const button of $('cases').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.case === run.mission.faults.join()));
    }
    text('step', `${position} / ${run.events.length}`);
    $('cursor').value = position;
    text('event', describe(current));
    text('raw', JSON.stringify(current, null, 2));
  }

  function pause() {
    globalThis.clearInterval(timer);
    timer = null;
    text('play', 'Replay');
  }
  function present(trace, source) {
    pause();
    run = trace;
    text('origin', source);
    $('mission').classList.remove('edited');
    for (const key of settings) $(key).value = trace.mission[key];
    for (const key of Object.keys(engine.faults)) {
      $(key).checked = trace.mission.faults.includes(key);
    }
    $('cursor').max = trace.events.length;
    draw(trace.events.length);
  }
  let sweepKey;
  async function mapFailures(goal) {
    const key = settings.map((id) => goal[id]).join();
    if (key === sweepKey) return;
    sweepKey = key;
    const traces = await engine.sweep(goal);
    if (sweepKey !== key) return;
    const counts = { pass: 0, fail: 0, needs_human_review: 0 };
    const buttons = traces.map((trace) => {
      counts[trace.verdict]++;
      const button = doc.createElement('button');
      const selected = trace.mission.faults;
      button.type = 'button';
      button.className = trace.verdict;
      button.textContent = { pass: '✓', fail: '×', needs_human_review: '?' }[trace.verdict];
      button.dataset.case = selected.join();
      button.title = `${labels[trace.verdict]}: ` +
        (selected.map((id) => engine.faults[id]).join(', ') || 'No faults');
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(selected.join() === run.mission.faults.join()));
      button.onclick = () => present(trace, 'Local agents');
      return button;
    });
    $('cases').replaceChildren(...buttons);
    text('counts', `${counts.pass} pass · ${counts.fail} blocked · ` +
      `${counts.needs_human_review} for review`);
  }
  async function simulate() {
    if (!$('mission').reportValidity()) return;
    const goal = Object.fromEntries(settings.map((key) => [key, $(key).valueAsNumber]));
    goal.faults = Object.keys(engine.faults).filter((key) => $(key).checked);
    present(await engine.run(goal), 'Local agents');
    await mapFailures(goal);
  }
  $('mission').onsubmit = (e) => { e.preventDefault(); simulate(); };
  $('mission').oninput = (e) => {
    if (e.target.type === 'number') $('mission').classList.add('edited');
  };
  $('mission').onchange = (e) => {
    if (e.target.type !== 'checkbox') return;
    if (e.target.id === 'lost-ack' && e.target.checked) $('unknown').checked = false;
    if (e.target.id === 'unknown' && e.target.checked) $('lost-ack').checked = false;
    simulate();
  };
  $('reset').onclick = () => {
    present(original, 'Recorded run');
    mapFailures(original.mission);
  };
  $('clear').onclick = () => {
    for (const key of Object.keys(engine.faults)) $(key).checked = false;
    simulate();
  };
  $('cursor').oninput = () => { pause(); draw(+$('cursor').value); };
  $('play').onclick = () => {
    if (timer) return pause();
    let at = +$('cursor').value;
    if (at === run.events.length) at = 1;
    draw(at);
    text('play', 'Pause');
    timer = globalThis.setInterval(() => {
      draw(++at);
      if (at === run.events.length) pause();
    }, 850);
  };
  $('save').onclick = () => {
    const link = doc.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], {
      type: 'application/json',
    }));
    link.download = 'gauntlet-trace.json';
    link.click();
    globalThis.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  engine.replay(original).then((trace) => {
    present(trace, 'Recorded run');
    return mapFailures(trace.mission);
  }).catch((err) => {
    text('headline', 'Trace mismatch');
    text('reason', err.message);
  });
}

function render(result) {
  const data = JSON.stringify(result).replaceAll('<', '\\u003c');
  const script = `(${mount.toString()})((${createGauntlet.toString()})(),${data});`;
  const hash = createHash('sha256').update(script).digest('base64');
  const css = readFileSync(join(__dirname, 'report.css'), 'utf8');
  const faults = Object.entries(createGauntlet().faults).map(([id, label]) =>
    `<label><input type="checkbox" id="${id}">${label}</label>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none';
  form-action 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'">
<title>QAI · Agent Gauntlet</title><style>${css}</style>
<header><b>QAI</b>Agent Gauntlet<span>Offline simulation</span></header>
<main><section id="result" aria-live="polite">
  <div class="meta"><strong id="status"></strong><span id="origin"></span></div>
  <h1 id="headline"></h1><p id="reason"></p>
  <figure id="room" aria-label="Simulated component orders">${workstation()}
    <figcaption><span>Computer<b id="computer-state"></b></span>
      <span>Display<b id="display-state"></b></span>
      <span>Input kit<b id="input-state"></b></span></figcaption>
  </figure>
  <div class="meta"><span id="seatsReady"></span><span id="amount"></span></div>
</section>
<form id="mission"><h2>Equip a computer lab</h2>
  <div class="inputs">
  <label>Seats<input type="number" min="1" max="100" id="seats" required></label>
  <label>Budget ($)<input type="number" min="1" max="100000" id="budget" required></label>
  <label>Days<input type="number" min="1" max="30" id="days" required></label></div>
  <p class="pending" role="status">Run to apply changes.</p>
  <div class="bar"><button type="submit" class="primary">Run mission</button>
    <button type="button" id="reset">Restore run</button></div>
  <div class="meta"><h2>Inject failures</h2><button type="button" id="clear">Clear</button></div>
  <div class="faults">${faults}</div>
</form>
<section id="agents"><div class="meta"><h2>Agent decisions</h2><span id="count"></span></div>
  <div id="choices"></div><p id="changes"></p></section>
<section id="history"><div class="meta"><h2>Event history</h2><span id="step"></span></div>
  <div class="bar"><button id="play" class="primary">Replay</button>
  <input type="range" min="1" id="cursor" aria-label="Event number"></div><p id="event"></p>
  <details><summary>Inspect this event</summary><pre id="raw"></pre></details>
  <button id="save">Save run as JSON</button></section>
<section id="sweep"><div class="meta"><h2>48 local scenarios</h2><span id="counts"></span></div>
  <p>Select a case. Each group of 16 uses normal, lost or unavailable confirmation.</p>
  <div id="cases"></div>
</section></main>
<footer>Simulated suppliers and orders. Changes use local rule-based agents.</footer>
<script>${script}</script></html>`;
}

module.exports = { render };
