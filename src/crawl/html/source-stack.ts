// One sheet per visible source. Paint the bottom sheet first so each rim
// occludes the sheet below it. The first source is always on top.
export function sourceStack(count: number) {
  const w = 34;
  const d = 24;
  const step = 9;
  const pad = 3;
  const cos = Math.sqrt(3) / 2;
  const width = (w + d) * cos + 2 * pad;
  const height = (w + d) / 2 + (count - 1) * step + 2 * pad;
  const point = (x: number, y: number, z: number) =>
    `${((x - y + d) * cos + pad).toFixed(2)},${(x + y) / 2 - z + pad}`;
  const layers = Array.from({ length: count }, (_, i) => {
    const p = (x: number, y: number) => point(x, y, -i * step);
    const sheet = `M${p(0, 0)} L${p(w, 0)} ${p(w, d)} ${p(0, d)}Z`;
    const lines =
      i === 0 ? `<path class="ruling" d="M${p(6, 7)}L${p(26, 7)}M${p(6, 12)}L${p(20, 12)}"/>` : '';
    return `<g data-layer="${i}"><path d="${sheet}"/>${lines}</g>`;
  });
  return `<svg aria-hidden="true" class="source-stack interactive" viewBox="0 0 ${width.toFixed(2)} ${height}">${layers.reverse().join('')}</svg>`;
}
