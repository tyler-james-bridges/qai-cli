// Projection method: https://github.com/Smintfy/skills/tree/main/skills/isometric-technical-drawing
// Emit the solids once. Only their receipt state changes during replay.
const project = (x, y, z) => [(x - y) * Math.sqrt(3) / 2, (x + y) / 2 - z];

function fit(boxes, width, pad) {
  const points = boxes.flatMap(([x, y, z, w, d, h]) => [x, x + w].flatMap((a) =>
    [y, y + d].flatMap((b) => [project(a, b, z), project(a, b, z + h)])));
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const scale = (width - 2 * pad) / (Math.max(...xs) - Math.min(...xs));
  const origin = [pad - Math.min(...xs) * scale, pad - Math.min(...ys) * scale];
  return { width, height: Math.ceil(Math.max(...ys) * scale + origin[1] + pad), scale, origin };
}

function createIso({ scale, origin }) {
  const iso = (point) => project(...point).map((n, i) => (origin[i] + n * scale).toFixed(2));
  const path = (style, points, close = true) =>
    `<path class="${style}" d="M${points.map(iso).join('L')}${close ? 'Z' : ''}"/>`;
  const face = (style, x, y, z, w, h) => path(style, [
    [x, y, z], [x + w, y, z], [x + w, y, z + h], [x, y, z + h],
  ]);
  const quad = (style, x, y, z, w, d) => path(style, [
    [x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z],
  ]);
  function slab([x, y, z, w, d, h]) {
    const side = path('side', [[x + w, y, z], [x + w, y + d, z],
      [x + w, y + d, z + h], [x + w, y, z + h]]);
    return face('front', x, y + d, z, w, h) + side + quad('top', x, y, z + h, w, d);
  }
  const seg = (style, ...points) => path(style, points, false);
  // Paint the visible half of a rounded mouse shell, then close it with its lid.
  function shell([x, y, z, w, d, h]) {
    const perimeter = [];
    for (const [cx, cy, start] of [[x + w / 2, y + w / 2, Math.PI],
      [x + w / 2, y + d - w / 2, 0]]) {
      for (let i = 0; i <= 16; i++) {
        const angle = start + i * Math.PI / 16;
        perimeter.push([cx + w / 2 * Math.cos(angle), cy + w / 2 * Math.sin(angle)]);
      }
    }
    const top = perimeter.map(([a, b]) => [a, b, z + h]);
    const rim = top.slice(12, 30);
    return path('side', rim.concat(rim.map(([a, b]) => [a, b, z]).reverse())) + path('top', top);
  }
  return { face, slab, seg, quad, shell };
}

function workstation() {
  // x, y, z, width, depth, height. Back-to-front within each assembly.
  const tower = [-54, 23, 0, 21, 36, 49];
  const base = [-12, -7, 0, 24, 16, 1.5];
  const neck = [-4, -2, 1.5, 8, 4, 18];
  const display = [-35, -2, 17, 70, 5, 42];
  const board = [0, -66, 0, 56, 22, 2];
  const mouse = [61, -63, 0, 11, 17, 3];
  const frame = fit([tower, base, neck, display, board, mouse], 600, 7);
  const { face, slab, seg, quad, shell } = createIso(frame);
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
  const pc = slab(tower) + face('inset', -52, 59, 2, 17, 45) +
    face('signal', -49, 59, 40, 4, 4) + face('port', -49, 59, 34, 10, 2) +
    repeat(7, (i) => seg('etch', [-49, 59, 6 + i * 3], [-38, 59, 6 + i * 3])) +
    repeat(8, (i) => seg('etch', [-33, 29 + i * 3, 24], [-33, 29 + i * 3, 42]));
  const monitor = slab(base) + slab(neck) + slab(display) +
    face('screen', -32, 3, 22, 64, 34) + face('signal', 27, 3, 19, 4, 1) +
    seg('tick', [-9, 3, 38], [-3, 3, 32], [10, 3, 47]);
  const keys = repeat(3, (row) => repeat(10, (i) =>
    quad('key', 1.5 + i * 5.4, -64.5 + row * 5.2, 2, 4.1, 3.9)));
  const input = slab(board) + keys + quad('key', 1.5, -48.5, 2, 10, 3) +
    quad('space', 13, -48.5, 2, 29, 3) + quad('key', 43.5, -48.5, 2, 11, 3) +
    shell(mouse) + seg('etch', [61, -56, 3], [72, -56, 3]) +
    seg('etch', [66.5, -63, 3], [66.5, -56, 3]) + quad('port', 65.5, -60, 3, 2, 3);
  return `<svg viewBox="0 0 ${frame.width} ${frame.height}" aria-hidden="true">
    <g data-part="computer">${pc}</g><g data-part="display">${monitor}</g>
    <g data-part="input">${input}</g></svg>`;
}

module.exports = { workstation };
