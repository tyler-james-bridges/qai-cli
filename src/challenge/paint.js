const { PNG } = require('pngjs');

// Keep layout, backgrounds and sibling pixels intact. Restore the original inline
// attributes even when Chromium fails halfway through a measurement.
async function withStyle(locator, styles, action, descendants = false) {
  const restore = await locator.evaluateHandle((element, options) => {
    const nodes = options.descendants ? [element, ...element.querySelectorAll('*')] : [element];
    const originals = nodes.map((node) => node.getAttribute('style'));
    const changes = Object.entries(options.styles)
      .map(([name, value]) => `${name}:${value} !important`).join(';');
    nodes.forEach((node, i) => node.setAttribute('style', `${originals[i] || ''};${changes}`));
    return () => nodes.forEach((node, index) => {
      const old = originals[index];
      if (old === null) node.removeAttribute('style');
      else node.setAttribute('style', old);
    });
  }, { styles, descendants });
  try {
    return await action();
  } finally {
    try {
      await restore.evaluate((undo) => undo());
    } finally {
      await restore.dispose();
    }
  }
}

function difference(a, b) {
  const left = PNG.sync.read(a);
  const right = PNG.sync.read(b);
  if (left.width !== right.width || left.height !== right.height) return null;
  let pixels = 0;
  for (let i = 0; i < left.data.length; i += 4) {
    if (left.data.readUInt32LE(i) !== right.data.readUInt32LE(i)) pixels++;
  }
  return pixels;
}

const mute = {
  '-webkit-text-fill-color': 'transparent', '-webkit-text-stroke-color': 'transparent',
  'text-shadow': 'none', transition: 'none',
};

// Range coordinates are in CSS pixels. Only inspect the interior of each glyph
// advance so adjacent characters cannot supply the entire signal for a missing word.
function characterBoxes(root) {
  const doc = root.ownerDocument;
  const walk = doc.createTreeWalker(root, 4);
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const range = doc.createRange();
  const boxes = [];
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (node.parentElement.closest('script,style,template')) continue;
    for (const { segment, index } of segmenter.segment(node.data)) {
      if (!segment.trim()) continue;
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      boxes.push({ x, y, width, height });
      if (boxes.length > 256) return [];
    }
  }
  return boxes;
}

function inspectPaint(before, hidden, region, boxes) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(hidden);
  const delta = new Uint8Array(a.width * a.height);
  let pixels = 0;
  for (let p = 0; p < delta.length; p++) {
    for (let ch = 0; ch < 3; ch++) {
      const i = p * 4 + ch;
      delta[p] = Math.max(delta[p], Math.abs(a.data[i] - b.data[i]));
    }
    if (delta[p]) pixels++;
  }
  let missing = 0;
  let faint = 0;
  for (const box of boxes) {
    const inset = box.width >= 7 ? box.width * 0.12 : 0;
    const left = Math.max(0, Math.ceil(box.x + inset - region.x));
    const top = Math.max(0, Math.floor(box.y - region.y));
    const right = Math.min(a.width, Math.floor(box.x + box.width - inset - region.x));
    const bottom = Math.min(a.height, Math.ceil(box.y + box.height - region.y));
    let peak = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) peak = Math.max(peak, delta[y * a.width + x]);
    }
    if (peak === 0) missing++;
    else if (peak < 32) faint++;
  }
  const evidence = { pixels, characters: boxes.length, missing, faint };
  if (!pixels || missing) return { ...evidence, status: 'fail',
    reason: pixels ? 'Part of the text left no pixel trace.' : 'Removing text changed no pixels.' };
  if (faint) return { ...evidence, status: 'needs_human_review',
    reason: 'Text produced only a weak signal. Inspect contrast.' };
  return { ...evidence, status: 'pass', reason: 'Each sampled character contributed pixels.' };
}

async function measureText(locator) {
  const review = (reason) => ({ status: 'needs_human_review', reason });
  if (await locator.count() !== 1) return review('Expected one exact text target.');
  const page = locator.page();
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    return review('Text paint measurement requires Chromium.');
  }
  if (!await locator.isVisible()) return { status: 'fail', reason: 'No visible text box.' };
  await locator.scrollIntoViewIfNeeded({ timeout: 2000 });
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport || box.x < 0 || box.y < 0 || box.x + box.width > viewport.width ||
      box.y + box.height > viewport.height) return review('Text box outside the viewport.');
  const boxes = await locator.evaluate(characterBoxes);
  if (!boxes.length) return review('Select a short text label (1–256 characters).');
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const clip = { x, y, width: Math.ceil(box.x + box.width) - x,
    height: Math.ceil(box.y + box.height) - y };
  const capture = () => page.screenshot({ clip, scale: 'css', timeout: 2500 });
  const before = await capture();
  const hidden = await withStyle(locator, mute, capture, true);
  const restored = await capture();
  if (difference(before, restored) !== 0 || difference(before, hidden) === null) {
    return review('Pixels changed between control captures.');
  }
  return inspectPaint(before, hidden, clip, boxes);
}

async function assertPainted(locator) {
  const result = await measureText(locator);
  if (result.status !== 'pass') {
    const error = new Error(result.reason);
    error.code = result.status === 'fail' ? 'QAI_NOT_PAINTED' : 'QAI_UNVERIFIED';
    throw error;
  }
  return result;
}

module.exports = { assertPainted, measureText, difference, withStyle };
