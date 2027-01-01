// Run the same four tests against every one-to-one assignment of the recorded links.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { parseArgs } = require('node:util');
const { pathToFileURL } = require('node:url');
const { sha256 } = require('../../src/verify/utils');
const { prepare } = require('../../src/guard/inputs');
const { runSuite } = require('../../src/guard/runner');
const source = require('./firecrawl-links.json');

function confirmCapture(raw) {
  assert.equal(sha256(raw), source.sha256, 'The hosted capture changed. Review the inputs.');
  const { pages } = JSON.parse(raw);
  const links = pages.flatMap((page) => page.links.filter((link) =>
    link.startsWith('https://www.firecrawl.dev/playground?endpoint='))
    .map((link) => [page.url, link]));
  assert.deepEqual(links, source.pages);
  assert.deepEqual(pages.filter((p) => !links.some(([url]) => url === p.url)).map((p) => p.url),
    [source.excluded]);
}

function permutations(ids) {
  if (!ids.length) return [[]];
  return ids.flatMap((id) => permutations(ids.filter((item) => item !== id))
    .map((rest) => [id, ...rest]));
}

function suiteBytes(assertion) {
  return Buffer.from(`const test = require('node:test');
const assert = require('node:assert/strict');
const { toPage } = require('../../dist/crawl/page');
const routes = require('./firecrawl-links.json');
for (const [source, url] of routes.pages) {
  test(source, () => {
    const page = toPage(source, { links: [url] });
    ${assertion}
  });
}
`);
}

async function measure() {
  const ids = source.pages.map((_, i) => i);
  const urls = source.pages.map(([, url]) => url);
  const [original, ...swaps] = permutations(ids);
  const config = require('../../qai.guard.json');
  const cases = swaps.map((order) => {
    const routes = Object.fromEntries(order.map((j, i) => [urls[i], urls[j]]));
    return { id: `route-${order.join('')}`, behavior: 'Keep the captured Playground destination.',
      replace: { from: 'links.add(link.href)',
        to: `links.add((${JSON.stringify(routes)} as Record<string,string>)[link.href]??link.href)`,
      },
    };
  });
  const inputs = prepare(JSON.stringify({ ...config, cases }));
  const excerpt = fs.readFileSync(path.join(__dirname, 'firecrawl-links.json'));
  inputs.files.set('scripts/crawl/firecrawl-links.json', excerpt);
  const countTest = suiteBytes('assert.equal(page.links.length, 1);');
  const urlTest = suiteBytes('assert.deepEqual(page.links, [url]);');
  const [count, exact] = await Promise.all([countTest, urlTest].map((testBytes) =>
    runSuite({ ...inputs, testBytes })));
  for (const result of [count, exact]) {
    assert.ifError(result.error);
    assert.deepEqual(result.tests.map((t) => t.name), source.pages.map(([doc]) => doc));
    assert.ok(result.tests.every((t) => t.result === 'passed'));
    assert.equal(result.results.length, swaps.length);
  }
  function passed(result, id) {
    const row = result.results.find((r) => r.id === id);
    assert.ok(row && row.status !== 'review', `Unconfirmed run: ${id}`);
    return source.pages.map(([doc]) => !row.assertions.some((a) => a.name === doc));
  }
  const healthy = count.tests.map((t) => t.result === 'passed');
  const matrix = [{ order: original, count: healthy, exact: healthy }];
  for (const [i, order] of swaps.entries()) {
    const { id } = cases[i];
    const row = { order, count: passed(count, id), exact: passed(exact, id) };
    assert.deepEqual(row.count, healthy);
    assert.deepEqual(row.exact, order.map((target, origin) => target === origin));
    assert.equal(count.results[i].moduleHash, exact.results[i].moduleHash);
    matrix.push(row);
  }
  const fingerprint = sha256(JSON.stringify([inputs.fingerprint, sha256(excerpt)]));
  return { source, node: process.version, reference: inputs.reference, fingerprint,
    count, exact, matrix, countTest: countTest.toString(), urlTest: urlTest.toString() };
}

async function main() {
  const { values } = parseArgs({ options: { capture: { type: 'string' }, out: { type: 'string' } } });
  if (values.capture) confirmCapture(fs.readFileSync(values.capture));
  const run = await measure();
  run.checkedArtifact = Boolean(values.capture);
  const dir = values.out ? path.resolve(values.out) : fs.mkdtempSync(path.join(os.tmpdir(), 'qai-'));
  if (values.out) fs.mkdirSync(dir, { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'evidence.json'), JSON.stringify(run, null, 2) + '\n');
  const count = (test) => run.matrix.filter((r) => r[test].includes(false)).length;
  console.log(`${run.matrix.length} assignments · count caught ${count('count')}` +
    ` · exact caught ${count('exact')}`);
  const film = path.join(dir, 'index.html');
  fs.writeFileSync(film, require('./routes-film').render(run));
  console.log(`Open ${pathToFileURL(film)}`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { confirmCapture, measure };
