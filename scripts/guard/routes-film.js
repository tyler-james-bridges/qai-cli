const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const source = require('./firecrawl-links.json');

// The movie shows one specific example, then the complete experiment. Refuse
// a partial matrix or mismatched reports rather than telling a stale story.
function story(run) {
  const { count, exact, matrix } = run;
  assert.deepEqual(run.source, source);
  assert.equal(matrix.length, 24);
  assert.equal(new Set(matrix.map((r) => r.order.join())).size, 24);
  assert.equal(count.equivalentHash, exact.equivalentHash);
  for (const suite of [count, exact]) {
    assert.equal(suite.error, undefined);
    assert.equal(suite.results.length, 23);
    assert.deepEqual(suite.tests.map((test) => test.name), source.pages.map(([url]) => url));
    assert.ok(suite.tests.every((test) => test.result === 'passed'));
  }
  for (const [i, row] of matrix.entries()) {
    assert.deepEqual(row.order.slice().sort(), [0, 1, 2, 3]);
    assert.deepEqual(row.count, [true, true, true, true]);
    assert.deepEqual(row.exact, row.order.map((to, from) => to === from));
    if (i === 0) {
      assert.deepEqual(row.order, [0, 1, 2, 3]);
      continue;
    }
    const weak = count.results[i - 1];
    const strict = exact.results[i - 1];
    assert.equal(weak.moduleHash, strict.moduleHash);
    assert.equal(weak.id, `route-${row.order.join('')}`);
    assert.equal(weak.id, strict.id);
    assert.equal(weak.status, 'missed');
    assert.equal(strict.status, 'caught');
    assert.deepEqual(strict.assertions.map((a) => a.name).sort(),
      source.pages.filter((_, j) => !row.exact[j]).map(([url]) => url).sort());
  }
  assert.deepEqual(matrix[1].order, [0, 1, 3, 2]);
  return { matrix, labels: source.pages.map(([, url]) => {
    const value = new URL(url).searchParams.get('endpoint');
    return value[0].toUpperCase() + value.slice(1);
  }) };
}

function player(data) {
  const doc = globalThis.document;
  const $ = (id) => doc.getElementById(id);
  const canvas = $('film');
  const ctx = canvas.getContext('2d', { alpha: false });
  const { matrix, labels } = data;
  const ink = '#191b19';
  const muted = '#515550';
  const orange = '#c83c19';
  const green = '#0e6d50';
  const paper = '#f6f5ef';
  const duration = 17.6;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const mix = (a, b, s) => a + (b - a) * s;
  const scores = (key) => matrix.slice(1).filter((r) => r[key].includes(false)).length;
  const bad = matrix.length - 1;
  const scenes = [
    [0, 'Four tests passed.', 'Two links were wrong.'],
    [2.6, 'Firecrawl mapped', 'the docs.'],
    [5.6, 'We swapped two', 'destinations in QAI.'],
    [8.3, 'Does each page', 'have a link?'],
    [10.9, 'Does Search', 'point to Search?'],
    [13.8, 'We tried all 24', 'link arrangements.'],
  ];
  const board = ['#b4f68d', '#ff855e', '#ffe8b1'];
  function rect(x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  function gradient(x, y, u, v, ...colors) {
    const g = ctx.createLinearGradient(x, y, u, v);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  }
  function text(value, x, y, size, color = ink, weight = 600, align = 'left', mono = false) {
    ctx.font = `${weight} ${size}px ${mono ? 'Menlo, monospace' : '"Helvetica Neue",Arial'}`;
    ctx.letterSpacing = (mono ? 0 : -size * (size > 60 ? .055 : .023)) + 'px';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  }
  function circle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  }
  const grain = doc.createElement('canvas');
  grain.width = grain.height = 180;
  const noise = grain.getContext('2d');
  const px = noise.createImageData(180, 180);
  let seed = 47;
  for (let i = 3; i < px.data.length; i += 4) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    px.data[i] = seed >>> 28;
  }
  noise.putImageData(px, 0, 0);
  const texture = ctx.createPattern(grain, 'repeat');
  const digits = {
    0: [14, 17, 17, 17, 17, 17, 14], 1: [4, 12, 20, 4, 4, 4, 31],
    2: [14, 17, 1, 2, 4, 8, 31], 3: [30, 1, 1, 14, 1, 1, 30],
    4: [2, 6, 10, 18, 31, 2, 2], '/': [1, 1, 2, 4, 8, 16, 16],
  };
  const masks = new Map();
  function stencil(str) {
    if (masks.has(str)) return masks.get(str);
    const dots = new Set();
    const left = (64 - str.length * 12 + 2) / 2;
    [...str].forEach((digit, i) => digits[digit].forEach((bits, y) => {
      for (let x = 0; x < 5; x++) {
        if (bits & (16 >> x)) {
          for (const dx of [0,1]) for (const dy of [0,1]) {
            dots.add((y * 2 + dy + 2) * 64 + i * 12 + left + 2 * x + dx);
          }
        }
      }
    }));
    masks.set(str, dots);
    return dots;
  }

  // All readings occupy the same physical register. Only changed disks turn.
  function meter(t, score, prior, delay, tone, caption, lamps, focus) {
    const next = stencil(score);
    const prev = stencil(prior);
    ctx.save();
    ctx.translate(540, 1031);
    ctx.rotate(-.024 * (1 - focus));
    const zoom = 1 + .028 * focus;
    ctx.scale(zoom, zoom);
    for (const [offset, blur, alpha] of [[30, 47, .25], [13, 10, .18]]) {
      ctx.save();
      ctx.shadowColor = `rgba(33,30,22,${alpha})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetY = offset;
      rect(-473, -172, 946, 354, 34, '#97988e');
      ctx.restore();
    }
    rect(-476,-178,952,366,39,gradient(-476,0,476,0,'#888980','#c2c1b9','#9e9e97','#83847a'));
    rect(-476,-181,952,362,39,gradient(0,-180,0,180,'#fff','#dcdcd4','#908f89'));
    rect(-473,-178,946,356,37,gradient(-120,-200,80,210,'#f2f2ec','#e1e0da','#cdccc4'));
    rect(-473,-178,946,356,37,texture);
    rect(-449,-152,898,252,17,gradient(0,-152,0,101,'#74746f','#fdfdf8'));
    rect(-445,-148,890,244,14,gradient(-400,-148,417,96,'#202420','#090c0a','#141715'));
    for (let i = 0; i < 64 * 18; i++) {
      const x = i % 64;
      const y = Math.floor(i / 64);
      const wave = x * .0065 + Math.sin(i * 431) * .03 + y * .003;
      const turn = smooth((t - delay - wave) / .185);
      const old = prev.has(i);
      const lit = turn < .5 ? old : next.has(i);
      const ry = 5.35 * Math.max(.09, Math.abs(Math.cos(Math.PI * turn)));
      const cx = (x - 31.5) * 13.42;
      const cy = (y - 8.5) * 12.65 - 26;
      ctx.fillStyle = lit ? board[turn < .5 && prior !== score ? 0 : tone] : '#343834';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 5.58, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lit ? '#ffffff99' : '#535751';
      ctx.lineWidth = .7;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 5.15, ry - .2, 0, 3.62, 5.75);
      ctx.stroke();
    }
    text(caption, -428, 153, 32, ink, 600, 'left', true);
    lamps.forEach((on, i) => {
      const x = 255 + i * 49;
      rect(x,126,36,25,7,'#f8f7ef');
      rect(x,124,36,25,7,'#272a27');
      rect(x+4,128,28,17,4,on ? '#8cde78' : '#f66536');
      rect(x+5,129,26,4,2,'#ffffff88');
    });
    ctx.restore();
  }

  // The four cables are the four assertions, in test-runner order. A moving
  // bead and the destination socket share the same cubic, including at crossings.
  function patch(t, order, previous, fraction, step, picked) {
    const y = (i) => 454 + i * 88;
    const left = 319;
    const right = 761;
    const active = step !== 1;
    const badWire = (i) => active && order[i] !== i;
    const tint = (i) => badWire(i) ? orange : step === 1 ? '#ad5127' : green;
    text('DOCS PAGE', 67, 380, 28, muted, 550, 'left', true);
    text('PLAYGROUND TOOL', 1013, 380, 28, muted, 550, 'right', true);
    for (let i = 0; i < 4; i++) {
      const a = y(i);
      const b = y(mix(previous[i], order[i], fraction));
      const line = new globalThis.Path2D();
      ctx.save();
      if (step === 4 && i < 2 && !picked) ctx.globalAlpha = .43;
      line.moveTo(left, a);
      line.bezierCurveTo(543, a, 537, b, right, b);
      ctx.lineCap = 'round';
      for (const [w, color] of [[23, paper], [10, tint(i)], [4, '#ffffff33']]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = color;
        ctx.stroke(line);
      }
      const p = (t * .61 + 1 - i * .106) % 1;
      const q = 1 - p;
      const x = left*q*q*q + 3*543*q*q*p + 3*537*q*p*p + right*p*p*p;
      const py = mix(a, b, smooth(p));
      circle(x,py,12,paper);
      circle(x,py,8,tint(i));
      ctx.restore();
    }
    for (let i = 0; i < 4; i++) {
      const a = y(i);
      const b = y(mix(previous[i], order[i], fraction));
      text(labels[i],67,a+16,49,ink,600);
      if (picked === labels[i]) rect(782,a-37,250,72,12,'#f8dcca');
      text(labels[i],1013,a+16,49,ink,600,'right');
      for (const [x,cy] of [[left,a],[right,b]]) {
        circle(x,cy,21,'#ffffff');
        circle(x,cy-1,20,'#adada5');
        circle(x,cy-1,16,'#212620');
        circle(x,cy-1,10,tint(i));
        circle(x-2,cy-4,4,'#ffffff88');
      }
    }
  }

  function frame(t, manual, exact, picked) {
    const phase = scenes.filter((s) => t >= s[0]).length - 1;
    const step = manual ? exact ? 4 : 3 : phase;
    const [start] = scenes[step];
    let [, first, second] = scenes[step];
    const source = step === 1;
    const tally = step === 5;
    const index = manual ? matrix.indexOf(manual) : source ? 0 : 1;
    const row = matrix[index];
    const last = matrix[step === 1 ? 1 : step === 2 ? 0 : index];
    const hits = step === 4 ? row.exact : row.count;
    const score = hits.filter(Boolean).length;
    const swapping = step === 2 || step === 1;
    const progress = manual ? 1 : smooth((t - start) / .65);
    const headline = step === 0 || manual ? 1 : smooth((t - start) / .26);
    if (manual) {
      first = `Case ${index + 1} of ${matrix.length}`;
      second = index === 0 ? 'Original links.' : step === 3 ? 'Count missed it.' : 'Mismatch caught.';
    }
    ctx.fillStyle = gradient(0,0,640,1350,'#faf9f4','#f4f3ed','#e4e3db');
    ctx.fillRect(0,0,1080,1350);
    ctx.globalAlpha = .34;
    ctx.fillStyle = texture;
    ctx.fillRect(0,0,1080,1350);
    ctx.globalAlpha = 1;
    text('QAI',64,90,57,ink,850);
    text('Guard',183,89,40,muted,510);
    const activeStage = source ? 0 : tally ? 2 : 1;
    const stages = [['Firecrawl',522,146], ['QAI replay',744,175], ['Result',958,114]];
    stages.forEach(([name,x,w],i) => {
      const active = activeStage === i;
      const tone = active ? i === 0 ? orange : ink : muted;
      text(name,x,86,35,tone,active ? 700 : 450,'center');
      if (active) rect(x-w/2,101,w,5,2,tone);
      if (i < 2) text('→',i ? 866 : 625,86,34,muted,450,'center');
    });
    ctx.save();
    ctx.globalAlpha = headline;
    ctx.translate(0,22 * (1 - headline));
    text(first,62,214,91,ink,740);
    text(second,62,304,91,step === 0 || step === 2 ? orange : ink,740);
    ctx.restore();
    if (tally) {
      tallyPanel(t);
    } else {
      patch(t,row.order,last.order,swapping ? progress : 1,step,picked);
      const title = source ? 'Batch Scrape returned the links' : step === 4 ? 'Check the destination'
        : step === 2 ? 'Local swap: Search ↔ Scrape' : 'Count the links';
      text(title,540,819,43,ink,570,'center');
    }
    const reading = source ? '4' : tally ? `${scores('exact')}/${bad}` : `${score}/4`;
    const old = step === 2 ? '4' : tally ? '2/4' : '4/4';
    const caption = source ? 'PLAYGROUND LINKS' : tally ? 'BAD VERSIONS CAUGHT' : 'TESTS PASSED';
    const delay = manual || step === 0 || step === 3 ? -1 : start + .04;
    const focus = delay < 0 ? 0 : Math.sin(Math.PI * progress);
    meter(t,reading,old,delay,source ? 2 : score < 4 ? 1 : 0,caption,
      tally || source ? [] : hits,focus);
    const note = ['We swapped two Firecrawl links locally.', '5 docs pages. 4 links with an endpoint.',
      'The original URLs stay in the test.', 'Yes. Even the two with the wrong URL.',
      'No. Two tests caught the swap.', 'Both checks passed the original links.'];
    const manualNote = picked ? `Swap ${picked} with another tool` :
      `${score} passed   /   ${4 - score} failed`;
    const footer = manual ? manualNote : note[step];
    text(footer,540,1300,38,muted,500,'center');
    return step;
  }

  function tallyPanel(t) {
    const summaries = [['Link count', scores('count')], ['Exact URL', scores('exact')]];
    text('INCORRECT VERSIONS CAUGHT',68,403,30,muted,550,'left',true);
    for (const [index,[name,num]] of summaries.entries()) {
      const y = 494 + index * 185;
      const color = index === 0 ? orange : green;
      text(name,68,y,52,ink,580);
      text(`${num} / ${bad}`,1012,y,50,color,650,'right',true);
      matrix.slice(1).forEach((r,i) => {
        const a = smooth((t - scenes[5][0] - .15 - index * .4 - i * .022) / .19);
        const caught = r[index === 0 ? 'count' : 'exact'].includes(false);
        const h = 64;
        rect(68 + i * 41.2,y + 28,34,h,6,'#dcdcd5');
        if (a) rect(68 + i * 41.2,y + 28 + h * (1-a),34,h*a,6,caught ? green : orange);
      });
    }
  }

  const play = $('play');
  const seek = $('seek');
  let at = 0;
  let playing = 0;
  let previous = -1;
  function paint(value) {
    at = clamp(value/duration) * duration;
    seek.value = at;
    const step = frame(at);
    if (step !== previous) {
      $('spoken').textContent = scenes[step].slice(1,3).join(' ');
      previous = step;
    }
  }
  function pause() {
    globalThis.cancelAnimationFrame(playing);
    playing = 0;
    play.textContent = at >= duration ? 'Replay' : 'Play';
  }
  function start() {
    if (playing) return pause();
    if (at >= duration) paint(0);
    $('explore').open = false;
    const zero = performance.now() - at*1000;
    function tick(now) {
      paint((now-zero)/1000);
      if (at >= duration) pause();
      else playing = globalThis.requestAnimationFrame(tick);
    }
    play.textContent = 'Pause';
    playing = globalThis.requestAnimationFrame(tick);
  }
  function inspect() {
    pause();
    const row = matrix[+$('case').value];
    const exact = $('method').value === 'exact';
    frame(1, row, exact, labels[picked]);
    const hits = row[exact ? 'exact' : 'count'].filter(Boolean).length;
    const summary = `${hits}/4 passed. ` + labels.map((name, i) =>
      `${name} → ${labels[row.order[i]]}`).join(' · ');
    $('spoken').textContent = $('description').textContent = summary;
    previous = -1;
  }
  matrix.forEach((r, i) => {
    const option = doc.createElement('option');
    option.value = i;
    option.textContent = i === 0 ? '01 · Original' : `${String(i+1).padStart(2,'0')} · ` +
      `${r.exact.filter((v) => !v).length} crossed`;
    $('case').append(option);
  });
  $('case').value = '1';
  $('case').onchange = $('method').onchange = () => { picked = null; inspect(); };
  $('explore').ontoggle = () => {
    if ($('explore').open) inspect();
    else { picked = null; paint(at); }
  };
  $('sources').ontoggle = () => { if ($('sources').open) pause(); };
  seek.max = duration;
  seek.oninput = () => { pause(); $('explore').open = false; paint(+seek.value); };
  play.onclick = start;
  let picked = null;
  canvas.onclick = (e) => {
    const bounds = canvas.getBoundingClientRect();
    const x = (e.clientX - bounds.left) / bounds.width * 1080;
    const y = (e.clientY - bounds.top) / bounds.height * 1350;
    const index = Math.round((y - 454) / 88);
    if (x < 700 || index < 0 || index >= labels.length ||
      (at >= scenes[5][0] && !$('explore').open)) return start();
    if (!$('explore').open) {
      $('explore').open = true;
      $('case').value = at >= scenes[1][0] && at < scenes[2][0] ? '0' : '1';
      $('method').value = at < scenes[4][0] ? 'count' : 'exact';
    }
    if (picked === null) picked = index;
    else {
      const swapped = matrix[+$('case').value].order.map((to) =>
        to === picked ? index : to === index ? picked : to);
      $('case').value = String(matrix.findIndex((r) => r.order.join() === swapped.join()));
      picked = null;
    }
    inspect();
  };
  paint(0);
  if (!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) start();
}

function render(run) {
  const data = story(run);
  const script = `(${player.toString()})(${JSON.stringify(data).replaceAll('<','\\u003c')});`;
  const hash = createHash('sha256').update(script).digest('base64');
  const list = source.pages.map(([page,url],i) =>
    `<li><a href="${page}">${data.labels[i]}</a> → ` +
    `<a href="${url}"><code>/playground${new URL(url).search}</code></a></li>`);
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';base-uri 'none';
  style-src 'unsafe-inline';script-src 'sha256-${hash}'">
<title>QAI Guard · Four links</title>
<style>
body{margin:0;font:14px/1.5 var(--font-sans, system-ui);color:var(--foreground,CanvasText)}
main{max-width:490px;margin:auto}canvas{display:block;width:100%;height:auto;cursor:pointer;
  border-radius:var(--radius,14px)}nav,.pick{display:flex;align-items:center;gap:12px}
nav{padding:6px 0}input,button,select,summary{cursor:pointer;color:inherit;font:inherit}
input{flex:1;min-width:0;accent-color:currentColor}button,summary{font-weight:600;padding:10px 6px}
button{min-width:62px;border:0;background:none}select{border-radius:8px;padding:8px 2px;
  background:transparent;border:1px solid var(--border,#aaa);min-width:0;flex:1}
details{border-top:1px solid var(--border,#ddd);padding-bottom:4px}
ul{padding-left:20px}a{color:inherit;text-underline-offset:3px}
#spoken{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
code{font:12px var(--font-mono,monospace);overflow-wrap:anywhere}
</style><main><canvas id="film" role="img" width="1080" height="1350"
  aria-label="QAI Guard replays Firecrawl docs links. Counting missed all 23 incorrect assignments.
  Comparing destinations caught all 23. Both tests accepted the original links."></canvas>
<nav><button id="play">Play</button><input id="seek" type="range" step="0.01" min="0"
  aria-label="Replay time in seconds"></nav><span aria-live="polite" id="spoken"></span>
<details id="explore"><summary>Swap two links</summary>
<p>Tap two tools on the right or select a recorded case. Compare both tests on the same links.</p>
<div class="pick"><select aria-label="Link assignment" id="case"></select>
<select aria-label="Test type" id="method"><option value="exact">Exact URL</option>
<option value="count">Count only</option></select></div><p id="description"></p></details>
<details id="sources"><summary>Inspect the Firecrawl source and tests</summary>
<p><a href="${source.job}">Hosted Map and Batch Scrape run · ${source.recorded}</a></p>
<p>Four of five docs pages had a Playground link with an endpoint parameter.
The Batch Scrape page had only the general Playground link.</p><ul>${list.join('')}</ul>
<p>QAI took one endpoint link per page and switched destinations in local copies of its parser.
We wrote two checks for the replay. Each ran twice on every version.
Both passed the original and a harmless rewrite.</p>
<p>Count only<br><code>assert.equal(page.links.length, 1)</code></p>
<p>Exact URL<br><code>assert.deepEqual(page.links, [url])</code></p>
<p>The wrong links are deliberate local changes. No live Playground behavior was tested.</p>
<p>Evidence fingerprint<br><code>${run.fingerprint.slice(0,64).replace(/[^0-9a-f]/g,'')}</code></p>
</details></main><script>${script}</script></html>`;
}

module.exports = { render, story };
