const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { verify } = require('../../src/verify');
const { sha256 } = require('../../src/verify/utils');
const { bindOffer } = require('../../src/verify/collectors/offer');
const picks = require('./fixtures/agent-picks.json');
const catalog = require('./fixtures/sony-offers.json');

// Reconstruct one primary item and the individual cards, independent of the
// hand-reviewed line numbers. Never scan the entire page for the lowest price.
function extractOffers(markdown) {
  const lines = markdown.split('\n');
  const cards = lines.indexOf('## Frequently Bought Together');
  const end = lines.indexOf('## Support', cards);
  const model = lines.findIndex((line) => line.startsWith('Model: '));
  const about = lines.indexOf('## About This Item', model);
  assert.ok(model >= 0 && model < about && about < cards && cards < end);
  const starts = lines.flatMap((line, i) =>
    i > cards && i < end && line.startsWith('### [') ? [i] : []);
  return [model, ...starts].map((start, i) => {
    const block = lines.slice(start, i === 0 ? about : starts[i] ?? end);
    const product = i === 0 ? block[0].slice(7) : block.find((s) => s.startsWith('[!['))
      ?.match(/^\[!\[([^\]]+)\]/)?.[1];
    const read = (re) => {
      const matches = block.flatMap((s, j) => {
        const match = re.exec(s);
        return match ? [{ value: match[1], line: start + j + 1 }] : [];
      });
      assert.equal(new Set(matches.map((item) => item.value)).size, 1, `Ambiguous ${product}`);
      return matches[0];
    };
    const price = read(/^(?:Sale Price|Active price) (\$[\d,.]+)/);
    const delivery = read(/^Est\. Delivery (.+)$/);
    return { product, price: price.value, delivery: delivery.value,
      lines: { product: start + 1, price: price.line, delivery: delivery.line } };
  });
}

function replayMatrix(offers) {
  const cases = [];
  for (const product of offers) {
    for (const price of offers) {
      for (const delivery of offers) {
        const pick = { product: product.lines.product, price: price.lines.price,
          delivery: delivery.lines.delivery };
        const result = bindOffer(offers, pick, product.product);
        const sameCard = product === price && product === delivery;
        assert.equal(result.status, sameCard ? 'pass' : 'fail', JSON.stringify(pick));
        const amountsMatch = product.price === price.price &&
          product.delivery === delivery.delivery;
        cases.push({ pick, amountsMatch, status: result.status });
      }
    }
  }
  return cases;
}

async function replay(capturePath) {
  let offers = catalog.offers;
  if (capturePath) {
    const capture = JSON.parse(fs.readFileSync(capturePath));
    assert.equal(capture.url, 'https://api.firecrawl.dev/v2/scrape');
    assert.equal(capture.body.success, true);
    assert.equal(capture.body.data.metadata.sourceURL, catalog.url);
    assert.equal(capture.observedAt, catalog.observedAt);
    const { markdown } = capture.body.data;
    assert.equal(sha256(markdown), catalog.markdownSHA256, 'Unexpected Firecrawl snapshot');
    offers = extractOffers(markdown);
    assert.deepEqual(offers, catalog.offers);
    console.log(`Firecrawl: ${offers.length} cards match the reviewed snapshot.`);
  }

  const dir = fs.mkdtempSync(join(tmpdir(), 'qai-offers-'));
  const save = (name, value) => {
    const file = join(dir, name + '.json');
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    return file;
  };
  const catalogSHA256 = '5a0e96259934e2edfba8ae498cf90410821b048f2fa0d8060c033602ad185739';
  const source = fs.readFileSync(join(__dirname, 'fixtures/sony-offers.json'));
  assert.equal(sha256(source), catalogSHA256);
  fs.writeFileSync(join(dir, 'catalog.json'), source, { flag: 'wx' });
  const contractPath = save('task', {
    schemaVersion: '1', task: 'Do the three citations belong to the black XM6?',
    revision: '638bb7372a80b27bcfa80be2c22cd01c65150840',
    criteria: [{ id: 'same-offer', required: true, text: 'One product owns all three lines.',
      checks: [{ type: 'offer.binding', product: 'WH-1000XM6/B', evidence: 'catalog.json',
        maxAge: '1h', catalogSHA256 }] }],
  });
  console.log(`Historical replay · ${catalog.observedAt} · Sony US`);
  const examples = {};
  const repair = require('./fixtures/recovered.json');
  assert.deepEqual(repair, picks.repair, 'Independent repair differs from the reference');
  const claims = { ...picks, repair,
    incomplete: { product: picks.repair.product, price: picks.repair.price } };
  for (const [id, pick] of Object.entries(claims)) {
    const { report, exitCode } = await verify({
      contractPath, claimPath: save(id, pick), now: new Date(catalog.observedAt),
      json: true, outPath: join(dir, `${id}-verdict.json`),
    });
    const { reason, facts } = report.criteria[0].evidence[0];
    examples[id] = { pick, verdict: report.verdict, exitCode, facts };
    console.log(`${id} · ${report.verdict} (${exitCode}) · ${reason}`);
  }
  assert.deepEqual(Object.values(examples).map((r) => r.exitCode), [1, 1, 0, 2]);
  const cases = replayMatrix(offers);
  const matched = cases.filter((c) => c.amountsMatch).length;
  const passed = cases.filter((c) => c.status === 'pass').length;
  console.log(`${cases.length} triples · ${matched} match values · ${passed} match owners`);
  save('matrix', cases);
  const { render } = require('./shopping-report');
  const html = render({ catalog, cases, examples, matched, passed });
  const path = join(dir, 'index.html');
  fs.writeFileSync(path, html, { flag: 'wx' });
  console.log(`Open ${pathToFileURL(path)}`);
  return dir;
}

async function main() {
  const { values, positionals } = require('node:util').parseArgs({
    allowPositionals: true, options: { challenge: { type: 'boolean' }, chrome: { type: 'boolean' } },
  });
  const dir = await replay(positionals[0]);
  if (!values.challenge) return;
  const { chromium, expect } = require('playwright/test');
  const { challengeText, recheckText, assertPainted } = require('qai-cli/challenge');
  const browser = await chromium.launch(values.chrome ? { channel: 'chrome' } : {});
  try {
    const page = await browser.newPage({ offline: true, deviceScaleFactor: 2,
      viewport: { width: 390, height: 844 } });
    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await page.locator('[data-pick=repair]').click();
    const target = page.locator('#amount');
    const check = async (node) => {
      await expect(node).toHaveText(catalog.offers[0].price, { timeout: 1000 });
      await expect(node).toBeVisible({ timeout: 1000 });
      return true;
    };
    const first = await challengeText(target, {
      check, out: join(dir, 'audit'), label: 'Playwright · text + visibility',
    });
    assert.equal(first.original, 'fail');
    assert.equal(first.strengthened, 'pass');
    const recheck = await recheckText(target, first, {
      label: 'Repaired price assertion', out: join(dir, 'recheck'),
      check: async (node) => {
        await check(node);
        try {
          await assertPainted(node);
          return true;
        } catch (error) {
          if (error.code === 'QAI_NOT_PAINTED') return false;
          throw error;
        }
      },
    });
    assert.equal(recheck.status, 'pass');
    console.log(`Inspect ${pathToFileURL(join(dir, 'audit/index.html'))}`);
  } finally {
    await browser.close();
  }
}

if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

module.exports = { extractOffers, replayMatrix };
