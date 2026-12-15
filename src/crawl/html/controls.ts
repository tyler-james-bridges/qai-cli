// The script is static. Crawl data stays in escaped text and attributes.
export const controls = `
const filters = document.querySelectorAll('[data-filter]');
function filter(id) {
  for (const button of filters) {
    const active = button.dataset.filter === id;
    button.setAttribute('aria-pressed', active);
    document.getElementById(button.dataset.filter).hidden = !active;
  }
}
for (const button of filters) {
  button.onclick = () => filter(button.dataset.filter);
  if (button.getAttribute('aria-pressed') === 'true') filter(button.dataset.filter);
}

for (const copy of document.querySelectorAll('[data-copy]')) {
  const detail = copy.closest('details');
  const batches = [...detail.querySelectorAll('.batch')];
  const label = copy.querySelector('span');
  const original = label.textContent;
  let index = 0;
  function select(source) {
    label.textContent = original;
    const batch = batches[index];
    const paths = batch.querySelectorAll('.branches path');
    batch.querySelectorAll('[data-source]').forEach((button, i) => {
      button.setAttribute('aria-pressed', button === source);
      paths[i].classList.toggle('active', button === source);
    });
    detail.querySelector('.selected').textContent = source.dataset.source;
  }
  function show(n) {
    index = n;
    batches.forEach((batch, i) => batch.hidden = i !== n);
    select(batches[n].querySelector('[data-source]'));
    if (batches.length > 1) {
      detail.querySelector('.pager span').textContent = (n + 1) + ' / ' + batches.length;
      detail.querySelector('[data-move="-1"]').disabled = n === 0;
      detail.querySelector('[data-move="1"]').disabled = n === batches.length - 1;
    }
  }
  if (batches.length) show(0);
  for (const button of detail.querySelectorAll('[data-move]')) {
    button.onclick = () => show(index + Number(button.dataset.move));
  }
  for (const button of detail.querySelectorAll('[data-source]')) {
    button.onclick = () => select(button);
  }
  let reset;
  copy.onclick = async () => {
    const steps = detail.querySelector('.steps');
    try {
      await navigator.clipboard.writeText(steps.textContent);
      label.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(steps);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = 'Copy selected text';
    }
    clearTimeout(reset);
    reset = setTimeout(() => label.textContent = original, 2200);
  };
}
document.documentElement.classList.add('ready');
`;
