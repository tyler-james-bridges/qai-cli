// Deterministic, seekable renderer. The browser and video export use the same frame function.
function mountFilm(run) {
  const doc = globalThis.document;
  const $ = (id) => doc.getElementById(id);
  const canvas = $('film');
  const ctx = canvas.getContext('2d', { alpha: false });
  const width = 1080;
  const height = 1350;
  const ink = '#1a1c1a';
  const muted = '#555852';
  const accent = '#c53e24';
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const ease = (n) => clamp(n) ** 2 * (3 - 2 * clamp(n));
  const out = (n) => 1 - (1 - clamp(n)) ** 4;
  const roll = (t, start, duration) => out((t - start) / duration);
  const mix = (a, b, t) => a + (b - a) * t;
  const seconds = 13.2;
  const { total, missed, caught, affected } = run;
  const faces = [`${total} tests passed.`, 'We changed', 'Still two links.', 'QAI replayed', 'One test failed.'];
  const ends = ['The links were wrong.', 'one word.', 'Both wrong.', 'the same bug.', 'It caught the bug.'];
  const starts = [0, 2.3, 5.3, 7.65, 10.25];
  const phase = ['INJECTED BUG', 'THE CHANGE', 'WEAK TEST', 'REPAIRED TEST', 'RESULT'];
  const block = (x, y, w, h, r, fill) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const gradient = (x, y, dx, dy, stops) => {
    const g = ctx.createLinearGradient(x, y, dx, dy);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
  };
  function type(str, x, y, size, weight, fill = ink, align = 'left', mono = false) {
    ctx.font = `${weight} ${size}px ` + (mono ? 'Menlo, monospace' : '"Helvetica Neue", Arial');
    ctx.letterSpacing = (mono ? 0 : -size * 0.055) + 'px';
    ctx.textAlign = align;
    ctx.fillStyle = fill;
    ctx.fillText(str, x, y);
  }

  // Static grain stays fixed to the surface while the optical assembly moves.
  const grain = doc.createElement('canvas');
  grain.width = grain.height = 160;
  const noise = grain.getContext('2d');
  const pixels = noise.createImageData(160, 160);
  let seed = 38;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels.data[i + 3] = seed >>> 28;
  }
  noise.putImageData(pixels, 0, 0);
  const texture = ctx.createPattern(grain, 'repeat');

  // Each disk has a dark face and a colored face. Rotate around the horizontal spindle.
  const cols = 67;
  const rows = 23;
  const pitch = 12.8;
  const glyphs = {
    0: ['01110','10001','10001','10001','10001','10001','01110'],
    1: ['00100','01100','10100','00100','00100','00100','11111'],
    9: ['01110','10001','10001','01111','00001','00001','01110'],
    P: ['11110','10001','10001','11110','10000','10000','10000'],
    L: ['10000','10000','10000','10000','10000','10000','11111'],
    A: ['01110','10001','10001','11111','10001','10001','10001'],
    N: ['10001','11001','11001','10101','10011','10011','10001'],
    T: ['11111','00100','00100','00100','00100','00100','00100'],
    I: ['11111','00100','00100','00100','00100','00100','11111'],
    E: ['11111','10000','10000','11110','10000','10000','11111'],
    R: ['11110','10001','10001','11110','10100','10010','10001'],
    '/': ['00001','00011','00110','00100','01100','11000','10000'],
  };
  function stencil(value) {
    const dots = new Set();
    const origin = (cols - (value.length * 12 - 2)) / 2;
    [...value].forEach((letter, i) => glyphs[letter].forEach((line, y) => {
      [...line].forEach((bit, x) => {
        if (bit === '0') return;
        for (const u of [0, 1]) for (const v of [0, 1]) {
          dots.add((4 + 2 * y + v) * cols + Math.floor(origin) + 12 * i + 2 * x + u);
        }
      });
    }));
    return dots;
  }
  const before = stencil(`${missed}/${total}`);
  const after = stencil(`${caught}/${total}`);
  const green = '#b0fa81';
  const red = '#ff744c';
  const sequence = [
    { start: -1, dots: before, face: green },
    { start: 2.16, dots: stencil('PLAN'), face: '#fbf8da' },
    { start: 3.55, dots: stencil('TIER'), face: red },
    { start: 5.16, dots: before, face: green },
    { start: 8.2, dots: after, face: red },
  ];
  const wave = Array.from({ length: cols * rows }, (_, i) => {
    const x = i % cols;
    const y = Math.floor(i / cols);
    return x / cols * .44 + y / rows * .14 + Math.sin(i * 135.6) * .035;
  });
  function disk(x, y, face, light) {
    const angle = Math.cos(Math.PI * face);
    const ry = Math.max(.45, Math.abs(angle) * 5.24);
    ctx.fillStyle = angle > 0 ? '#323533' : light;
    ctx.beginPath();
    ctx.ellipse(x, y, 5.25, ry, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = angle > 0 ? '#484b48' : '#ffffffaa';
    ctx.lineWidth = .65;
    ctx.beginPath();
    ctx.ellipse(x, y, 5.05, ry - .15, 0, 3.55, 5.65);
    ctx.stroke();
  }
  function display(t, index) {
    const previous = sequence[Math.max(index-1,0)];
    const next = sequence[index];
    const flip = t - next.start;
    block(-448, -160, 896, 320, 23, '#080a09');
    block(-444, -156, 888, 312, 20, gradient(0, -160, 80, 150, ['#20231f','#0a0d0b']));
    for (let i = 0; i < wave.length; i++) {
      const u = ease((flip - wave[i]) / .21);
      const a = previous.dots.has(i) ? 1 : 0;
      const b = next.dots.has(i) ? 1 : 0;
      const front = a === b ? a + Math.sin(u * Math.PI) * (a ? -.49 : .48) : mix(a, b, u);
      const col = i % cols;
      const row = Math.floor(i / cols);
      disk((col - 33) * pitch, (row - 11) * pitch, front, u < .5 ? previous.face : next.face);
    }
    const shine = ((t * 185) % 1600) - 800;
    block(-444,-156,888,312,20,gradient(shine-270,-110,shine+260,130,
      ['#ffffff00','#ffffff0d','#ffffff00']));
  }
  function machine(t, zoom, tilt, macro) {
    ctx.save();
    ctx.translate(540, 718 + Math.sin(t * 1.5) * 4 + macro * 12);
    ctx.rotate(tilt);
    ctx.scale(zoom, zoom);
    for (const [dy, blur, alpha] of [[48, 66, .24], [25, 22, .3], [14, 7, .26]]) {
      ctx.save();
      ctx.shadowColor = `rgba(32,30,20,${alpha})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetY = dy;
      block(-480, -229, 960, 458, 48, '#9a9a90');
      ctx.restore();
    }
    block(-483,-232,966,478,48,gradient(-483,0,483,0,
      ['#797a71','#aaa99f','#97978f','#b3b2ac','#75756d']));
    block(-483,-235,966,470,48,gradient(0,-235,0,235,['#fff','#cdcdc5','#94958d']));
    block(-480,-232,960,464,46,gradient(-170,-260,120,260,['#f3f2ec','#e0dfd7','#c9cac3']));
    block(-480,-232,960,464,46,texture);
    const index = sequence.filter((s) => t >= s.start).length - 1;
    const repaired = t >= 8.48;
    ctx.save();
    ctx.globalAlpha = 1 - ease(macro * 2.4);
    type('QAI', -434, -180, 39, 850);
    type('GUARD', -341, -182, 23, 600, muted, 'left', true);
    type(index === 1 || index === 2 ? 'URL KEY' : 'TESTS PASSED',430,-181,22,600,muted,'right',true);
    ctx.restore();
    block(-453,-165,906,331,28,gradient(0,-165,0,166,['#767670','#a8a89e','#ffffff']));
    display(t, index);
    ctx.save();
    ctx.globalAlpha = 1 - ease(macro * 2.4);
    type(repaired ? 'EXACT URL' : 'LINK COUNT', -432, 209, 23, 650, ink, 'left', true);
    for (let i = 0; i < total; i++) {
      const x = 4 + i * 47;
      block(x-2,182,37,24,8,'#f7f7f0');
      block(x-2,180,37,24,8,'#272a27');
      const failed = repaired && i === affected;
      const color = failed ? '#ff5b33' : '#7ce68a';
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = failed ? 16 : 4;
      block(x+2,184,29,16,5,color);
      ctx.restore();
      block(x+3,184,27,4,2,'#ffffff75');
    }
    ctx.restore();
    ctx.restore();
  }
  function frame(t) {
    const step = starts.filter((s) => t >= s).length - 1;
    const local = t - starts[step];
    const progress = step ? roll(local, 0, .39) : 1;
    const until = (starts[step + 1] ?? seconds + 1) - t;
    const leave = ease((.17 - until) / .17);
    ctx.fillStyle = gradient(20,0,760,height,['#f7f6f1','#efeee7','#e0e0d8']);
    ctx.fillRect(0,0,width,height);
    ctx.globalAlpha = .52;
    ctx.fillStyle = texture;
    ctx.fillRect(0,0,width,height);
    ctx.globalAlpha = 1;
    type('QAI', 64, 99, 56, 850);
    type(' /  Guard', 171, 96, 33, 500, muted);
    type(`0${step+1}   ${phase[step]}`,1017,94,27,550,muted,'right',true);
    ctx.save();
    ctx.globalAlpha = Math.max(.02, progress * (1 - leave));
    ctx.translate(0, (1-progress)*60-leave*32);
    const headline = (str, y, color) => {
      ctx.font = '750 104px "Helvetica Neue", Arial';
      ctx.letterSpacing = '-5.72px';
      const max = Math.min(104, 104 * 946 / ctx.measureText(str).width);
      type(str, 61, y, max, 750, color);
    };
    headline(faces[step], 259, ink);
    headline(ends[step], 363, step === 0 || step === 4 ? accent : ink);
    ctx.restore();
    const pulse = Math.exp(-Math.pow((t-8.38)/.39, 2));
    const macro = ease((t-2.18)/.72) - ease((t-5.03)/.66);
    const zoom = 1 + .043 * (1-roll(t,0,1.18)) + .067*pulse - .046*ease(t/13) + .33*macro;
    const tilt = -.071*(1-roll(t,0,2)) + .026*Math.sin(t*1.05) - .059*pulse - .025*macro;
    machine(t, zoom, tilt, macro);
    const reveal = ease((t-3.7)/.44);
    const bottom = t < 3.9 ? 'EXPECTED LINK' : t < 7.65 ? 'INJECTED LINK' : 'SAME INJECTED LINK';
    type(bottom,65,1113,26,600,muted,'left',true);
    const url = '/sale/checkout?';
    const x = 65;
    const y = 1197;
    type(url, x,y,61,500,ink,'left',true);
    const keyX = x + ctx.measureText(url).width;
    ctx.save();
    ctx.beginPath();
    ctx.rect(keyX-3,y-67,153,86);
    ctx.clip();
    type('plan',keyX,y-91*reveal,61,700,ink,'left',true);
    type('tier',keyX,y+91*(1-reveal),61,700,accent,'left',true);
    ctx.restore();
    type('=team',keyX+147,y,61,500,ink,'left',true);
    block(keyX,1216,146,6,3, reveal ? accent : ink);
    const notes = ['We challenged QAI’s Firecrawl link parser.', 'The checkout expects “plan”.',
      'The test only counted links.', 'This time, we checked the full URLs.',
      `Caught twice at ${run.file}:${run.line}`];
    type(notes[step],65,1290,39,550,ink);
    return step;
  }
  let time = 0;
  let request = 0;
  let previousStep = -1;
  const play = $('play');
  const cursor = $('seek');
  function paint(t) {
    time = clamp(t / seconds) * seconds;
    const step = frame(time);
    cursor.value = time;
    if (step !== previousStep) {
      $('transcript').textContent = faces[step] + ' ' + ends[step];
      previousStep = step;
    }
  }
  function pause() {
    globalThis.cancelAnimationFrame(request);
    request = 0;
    play.textContent = time >= seconds ? 'Replay' : 'Play';
  }
  function start() {
    if (request) return pause();
    if (time >= seconds) paint(0);
    const base = performance.now() - time * 1000;
    function tick(now) {
      paint((now - base) / 1000);
      if (time >= seconds) pause();
      else request = globalThis.requestAnimationFrame(tick);
    }
    play.textContent = 'Pause';
    request = globalThis.requestAnimationFrame(tick);
  }
  play.onclick = start;
  canvas.onclick = start;
  cursor.max = seconds;
  cursor.oninput = () => { pause(); paint(+cursor.value); };
  paint(0);
  if (!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) start();
}

const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { basename } = require('node:path');

// This story concerns one controlled change to one assertion. Refuse unrelated
// reports instead of presenting their numbers with the wrong explanation.
function evidence(weak, repaired) {
  assert.equal(weak.verdict, 'fail');
  assert.equal(repaired.verdict, 'pass');
  assert.match(weak.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(weak.fingerprint, repaired.fingerprint);
  assert.equal(repaired.recheck.from, weak.current.suiteHash);
  assert.deepEqual(repaired.recheck.gained, ['checkout-key']);
  assert.equal(weak.suite, 'scripts/crawl/page.test.js');
  assert.equal(weak.suite, repaired.suite);
  for (const r of [weak, repaired]) {
    assert.equal(r.current.tests.length, 10);
    assert.ok(r.current.tests.every((test) => test.result === 'passed'));
  }
  const find = (r) => r.current.results.find((row) => row.id === 'checkout-key');
  const a = find(weak);
  const b = find(repaired);
  assert.equal(a.kind, 'injected');
  assert.equal(a.moduleHash, '01e88ae5f79d0e367dc386d173613877f6a1b93cad215dd27097fea4cd1dac67');
  assert.equal(a.assertions.length, 0);
  assert.equal(a.moduleHash,b.moduleHash);
  assert.equal(a.status,'missed');
  assert.equal(b.status,'caught');
  assert.equal(b.assertions.length,1);
  const assertion = b.assertions[0];
  const affected = repaired.current.tests.findIndex((test) => test.name === assertion.name);
  assert.equal(assertion.operator, 'deepStrictEqual');
  assert.ok(affected >= 0 && Number.isInteger(assertion.line));
  assert.equal(weak.current.tests[affected].name, assertion.name);
  const total = weak.current.tests.length;
  return { total, missed: total - a.assertions.length, caught: total - b.assertions.length,
    affected, file: basename(repaired.suite), line: assertion.line };
}

function render(weak, repaired) {
  const data = evidence(weak, repaired);
  const script = `(${mountFilm.toString()})(${JSON.stringify(data)});`;
  const digest = createHash('sha256').update(script).digest('base64');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';
  style-src 'unsafe-inline'; script-src 'sha256-${digest}'; base-uri 'none'">
<title>QAI Guard · Checkout replay</title>
<style>
body{margin:0;font:14px/1.45 var(--font-sans,system-ui);color:var(--foreground,CanvasText)}
main{max-width:440px;margin:auto}canvas{width:100%;height:auto;display:block;cursor:pointer;
  border-radius:var(--radius,14px)}nav{display:flex;gap:14px;align-items:center;padding:6px 0}
input,button{cursor:pointer;accent-color:currentColor}input{flex:1;min-width:0}
button{background:none;border:0;color:inherit;font:600 14px system-ui;min-width:62px;height:40px}
summary{cursor:pointer;font-weight:550;padding:6px}section{padding:6px;overflow-wrap:anywhere}
#transcript{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
</style><main>
<canvas id="film" width="1080" height="1350" role="img" aria-label="Checkout test replay.
 The count-only check missed a renamed parameter. The stricter test caught it."></canvas>
<nav><button id="play">Play</button><input type="range" min="0" step="0.01" value="0"
  id="seek" aria-label="Replay time in seconds"></nav>
<span id="transcript" aria-live="polite"></span>
<details><summary>Inspect the run</summary><section>
Both suites passed on the healthy code. In an isolated copy, we changed the checkout parameter
from <code>plan</code> to <code>tier</code>. Checking the count missed it. Checking the exact
URLs caught it twice at <code>${data.file}:${data.line}</code>.
<p>Local evidence replay. The display represents recorded results, not live execution.</p>
<small>Inputs · ${weak.fingerprint.slice(0,16).replace(/[^a-f0-9]/g, '')}</small>
</section></details></main><script>${script}</script></html>`;
}
if (require.main === module) {
  const [before, after, out] = process.argv.slice(2);
  const load = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(out, render(load(before), load(after)), { flag: 'wx' });
}
module.exports = { render, evidence };
