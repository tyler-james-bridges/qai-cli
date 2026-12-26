// The script is static. Crawl data stays in escaped text and attributes.
export const controls = `
for (const group of document.querySelectorAll('.filters')) {
  const filters = group.querySelectorAll('[data-filter]');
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
}

const showSource = new Map();
for (const copy of document.querySelectorAll('[data-copy]')) {
  const detail = copy.closest('details');
  const batches = [...detail.querySelectorAll('.batch')];
  const layers = detail.querySelectorAll('[data-layer]');
  const label = copy.querySelector('span');
  const original = label.textContent;
  let index = 0;
  function select(source) {
    label.textContent = original;
    copy.classList.remove('copied');
    const batch = batches[index];
    const paths = batch.querySelectorAll('.branches path');
    const buttons = batch.querySelectorAll('[data-source]');
    layers.forEach((layer) => {
      const button = buttons[Number(layer.dataset.layer)];
      layer.classList.toggle('omitted', !button);
      layer.classList.toggle('picked', button === source);
    });
    buttons.forEach((button, i) => {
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
  const run = detail.closest('[data-run]');
  if (run) showSource.set(run, (source) => {
    const button = [...detail.querySelectorAll('[data-source]')].find(b => b.dataset.source === source);
    if (!button) return;
    detail.open = true;
    show(batches.indexOf(button.closest('.batch')));
    select(button);
  });
  let reset;
  copy.onclick = async () => {
    const steps = detail.querySelector('.steps, .route');
    const note = run ? run.dataset.run + ' · Local demo · ' : '';
    const value = steps.textContent;
    try {
      await navigator.clipboard.writeText(note + value);
      if (steps.textContent !== value) return;
      label.textContent = 'Copied';
      copy.classList.add('copied');
    } catch {
      if (steps.textContent !== value) return;
      const range = document.createRange();
      range.selectNodeContents(steps);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = 'Copy selected text';
    }
    clearTimeout(reset);
    reset = setTimeout(() => {
      label.textContent = original;
      copy.classList.remove('copied');
    }, 2200);
  };
}
const switches = document.querySelectorAll('[data-run-button]');
for (const button of switches) {
  const run = document.getElementById(button.getAttribute('aria-controls'));
  run.hidden = button.getAttribute('aria-pressed') !== 'true';
  button.onclick = () => {
    const current = document.querySelector('[data-run]:not([hidden])');
    const source = current.querySelector('.selected').textContent;
    current.hidden = true;
    run.hidden = false;
    for (const item of switches) item.setAttribute('aria-pressed', item === button);
    run.querySelector('[data-filter][data-default]').click();
    showSource.get(run)?.(source);
    document.querySelector('#stage').textContent = run.querySelector('h1').textContent;
  };
}
document.documentElement.classList.add('ready');
`;
