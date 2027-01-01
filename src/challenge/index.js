const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { measureText, assertPainted, withStyle, difference } = require('./paint');
const { sha256 } = require('../verify/utils');

// Only reader-side style changes. No click, reload, network call or application edit.
const trials = [
  { id: 'control', name: 'Original', styles: {} },
  { id: 'partial', name: 'Cut off the end' },
  { id: 'clip', name: 'Clip text', styles: { 'clip-path': 'inset(100%)' } },
  { id: 'opacity', name: 'Make transparent', styles: { opacity: '0' } },
  { id: 'mask', name: 'Mask text', styles: { 'mask-image': 'linear-gradient(transparent, transparent)' } },
  { id: 'restore', name: 'Restore', styles: {} },
];

// Use the measured end of the second character, not a hard-coded pixel offset.
// Skip this fault for shorter targets where it cannot hide anything.
function cropEnd(root) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4);
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let count = 0;
  let cut;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    for (const { index, segment } of segmenter.segment(node.data)) {
      if (!segment.trim()) continue;
      if (++count === 2) {
        const range = doc.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + segment.length);
        cut = range.getBoundingClientRect().right - root.getBoundingClientRect().left;
      }
      if (count > 2 && cut > 0) return Math.ceil(cut);
    }
  }
  return null;
}

// A callback returns an explicit boolean. A crash or timeout is never a detection.
async function evaluate(check, locator) {
  try {
    const value = await check(locator);
    return typeof value === 'boolean' ? value : null;
  } catch {
    return null;
  }
}

async function challengeText(locator, { check = (target) => target.isVisible(), out, label } = {}) {
  const page = locator.page();
  if (out) mkdirSync(out, { mode: 0o700 });
  const captures = new Map();
  const report = { version: 1, observedAt: new Date().toISOString(), viewport: page.viewportSize(),
    label: label || 'Text visibility',
    original: 'needs_human_review', strengthened: 'needs_human_review', trials: [] };
  function finish(reason) {
    report.reason = reason;
    if (out) {
      for (const [id, bytes] of captures) {
        writeFileSync(join(out, `${id}.png`), bytes, { flag: 'wx' });
      }
      writeFileSync(join(out, 'challenge.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
      const { render } = require('./report');
      writeFileSync(join(out, 'index.html'), render(report, captures), { flag: 'wx' });
    }
    return report;
  }
  if (await locator.count() !== 1 || !await locator.isVisible()) {
    return finish('Select a unique, visible text target before attempting a challenge.');
  }
  const target = (await locator.innerText()).trim();
  if (!target) return finish('The selected element has no text.');
  report.target = target;
  report.pixelRatio = await page.evaluate(() => globalThis.devicePixelRatio);
  await locator.scrollIntoViewIfNeeded({ timeout: 2000 });
  report.box = await locator.boundingBox();
  if (!report.box || !report.viewport) return finish('A stable viewport and text box are required.');
  const { box, viewport } = report;
  if (box.x < 0 || box.y < 0 || box.x + box.width > viewport.width ||
    box.y + box.height > viewport.height) return finish('Keep the whole target inside the viewport.');
  // Only a change inside this element counts. An unrelated animated pixel on
  // the rest of the page cannot prove the mutation worked or invalidate a repair.
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const clip = { x, y, width: Math.ceil(box.x + box.width) - x,
    height: Math.ceil(box.y + box.height) - y };
  const screenshot = () => page.screenshot({ clip, scale: 'device', timeout: 3000 });

  let control;
  const cut = await locator.evaluate(cropEnd);
  for (const { id, name, styles: fixed } of trials) {
    if (!fixed && !cut) continue;
    const styles = fixed ?? { 'clip-path': `inset(0 calc(100% - ${cut}px) 0 0)` };
    const expected = id === 'control' || id === 'restore';
    const attempt = async () => {
      const image = await screenshot();
      if (id === 'control') control = image;
      const changedPixels = difference(control, image);
      const original = await evaluate(check, locator);
      const paint = await measureText(locator);
      const unchanged = difference(image, await screenshot()) === 0;
      const sameTarget = (await locator.innerText()).trim() === target;
      const sameBox = JSON.stringify(await locator.boundingBox()) === JSON.stringify(report.box);
      const active = sameTarget && sameBox && unchanged && changedPixels !== null &&
        (expected ? changedPixels === 0 : changedPixels > 0);
      const strengthened = original === null || paint.status === 'needs_human_review'
        ? null : original && paint.status === 'pass';
      if (out) captures.set(id, image);
      return { id, name, styles, expected, active, original, strengthened, changedPixels,
        paint, imageSHA256: sha256(image) };
    };
    const row = expected ? await attempt() : await withStyle(locator, styles, attempt);
    report.trials.push(row);
    if (id === 'control' && (!row.active || row.original !== true || row.paint.status !== 'pass')) {
      return finish('The healthy control did not pass reliably. Inspect it before testing for misses.');
    }
  }
  if (report.trials.some((r) => !r.active || r.original === null || r.strengthened === null)) {
    return finish('Incomplete challenge. Inspect the check, target stability and fault application.');
  }
  for (const key of ['original', 'strengthened']) {
    report[key] = report.trials.every((r) => r[key] === r.expected) ? 'pass' : 'fail';
  }
  report.missed = report.trials.filter((r) => !r.expected && r.original).map((r) => r.id);
  if (report.original === 'fail' && report.strengthened === 'pass') {
    report.repair = {
      action: 'Keep the existing check. Require a pixel contribution from the same text locator.',
      assertion: 'await assertPainted(target);',
      gate: 'Re-run challengeText with the repaired check and require original === "pass".',
    };
    return finish('The original check accepted hidden text. The additional assertion caught it.');
  }
  return finish(report.original === 'pass' ? 'The original check caught every applied fault.'
    : 'Do not adopt this change. The proposed check failed the control or missed a fault.');
}

// A changed test earns credit only against the same captured inputs. Neither a
// different screenshot nor a failing clean page can retire a counterexample.
async function recheckText(locator, previous, options) {
  if (previous.original !== 'fail' || !previous.missed?.length || !options?.check) {
    throw new Error('Recheck requires a previous miss and a new check.');
  }
  const replay = await challengeText(locator, options);
  const same = replay.target === previous.target &&
    replay.trials.length === previous.trials.length &&
    JSON.stringify(replay.viewport) === JSON.stringify(previous.viewport) &&
    replay.trials.every((row, i) => {
      const old = previous.trials[i];
      return row.id === old.id && row.expected === old.expected &&
        row.imageSHA256 === old.imageSHA256;
    });
  const result = {
    status: same ? replay.original : 'needs_human_review',
    sameCaptures: same,
    priorMisses: previous.missed,
    remaining: same ? replay.missed ?? null : null,
  };
  if (options.out) {
    writeFileSync(join(options.out, 'comparison.json'), JSON.stringify(result, null, 2),
      { flag: 'wx' });
  }
  return result;
}

module.exports = { challengeText, recheckText, measureText, assertPainted };
