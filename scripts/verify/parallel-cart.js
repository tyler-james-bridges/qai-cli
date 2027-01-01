// Model a changing shop with static local HTML. No accounts, orders or remote calls.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { cartReport } = require('./parallel-cart-report');

const cli = require.resolve('../../src/index');
const root = fs.mkdtempSync(join(tmpdir(), 'qai-parallel-cart-'));
const parts = ['Boards', 'Motors', 'Wheels'];
const quotes = [[216, 156, 60], [288, 96, 60], [252, 132, 48]];
const proposal = parts.map((_, i) => Math.min(...quotes.map((prices) => prices[i])));
const total = (prices) => prices.reduce((sum, price) => sum + price, 0);
const offer = (name, price) => `12 ${name} for $${price}`;
const origin = 'https://workshop.example';
const task = {
  schemaVersion: '1', revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  task: 'Do all three advertised quotes exist together for the class of 12?',
  criteria: parts.map((name, i) => ({
    id: name, text: offer(name, proposal[i]), required: true,
    checks: [{ type: 'browser.journey', link: name, sources: [`${origin}/shop.html`],
      viewport: { width: 390, height: 844 }, destination: `${origin}/${name}.html`,
      evidence: `${name}.json`, maxAge: '1h', requiredLines: [offer(name, proposal[i])] }],
  })),
};
const save = (path, data) => fs.writeFileSync(join(root, path), data, { flag: 'wx' });
save('task.json', JSON.stringify(task, null, 2));
save('claim.txt', `The ${parts.length} quotes for 12 robotics kits total $${total(proposal)}.`);
console.log(`Offline classroom fixture · $400 budget · Evidence: ${root}`);

function run(args, name) {
  const result = spawnSync(process.execPath, [cli, ...args, '--claim', 'claim.txt', '--json'], {
    cwd: root, encoding: 'utf8', timeout: 45000, env: { ...process.env, QAI_VERIFY_NOW: '' },
  });
  if (!result.stdout) throw result.error || new Error(result.stderr);
  const report = JSON.parse(result.stdout);
  console.log(name, report.verdict, report.criteria.map((c) => c.status).join(', '));
  return { report, code: result.status };
}

function record(name, prices) {
  fs.mkdirSync(join(root, name));
  save(`${name}/shop.html`, parts.map((part) => `<p><a href="/${part}.html">${part}</a></p>`)
    .join(''));
  parts.forEach((part, i) => save(`${name}/${part}.html`, `<h1>${offer(part, prices[i])}</h1>`));
  const { code, report } = run(['journey', 'task.json', '--site', name, '--out', name + '-run',
    ...process.argv.slice(2)], `${name} · $${total(prices)}`);
  assert.equal(code, prices.every((p, i) => p === proposal[i]) ? 0 : 1);
  return report;
}

const rounds = quotes.map((prices, i) => record(`round-${i + 1}`, prices));
fs.mkdirSync(join(root, 'mixed'));
fs.copyFileSync(join(root, 'task.json'), join(root, 'mixed/task.json'));
parts.forEach((part, i) => {
  const round = rounds.findIndex((report) => report.criteria[i].status === 'pass');
  assert.notEqual(round, -1);
  for (const file of [part + '.json', `${part}-1.png`]) {
    fs.copyFileSync(join(root, `round-${round + 1}-run`, file), join(root, 'mixed', file));
  }
});
const mixed = run(['verify', 'mixed/task.json'], `Mixed · $${total(proposal)}`);
save('mixed/verdict.json', JSON.stringify(mixed.report, null, 2));
const control = record('positive-control', proposal);
assert.equal(mixed.code, 2, 'Separately valid quotes must not pass as one snapshot');
assert.ok(mixed.report.criteria.every((c) => c.evidence[0].status === 'pass'));
assert.match(mixed.report.criteria[0].reason, /different site snapshots/);
save('index.html', cartReport({ parts, quotes, proposal, mixed: mixed.report, control }));
console.log(`Open ${pathToFileURL(join(root, 'index.html'))}`);
