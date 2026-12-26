// Challenge the same completion claim against four local implementations.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdir, mkdtemp, readFile, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { fixture, crawl } = require('../crawl/demo');
const { verify } = require('../../src/verify');
const { observe } = require('../../src/observe-journey');
const { VERDICT_LABELS } = require('../../src/verify/report');
const { overview } = require('./false-fix-report');
const { home, plans } = require('./sample-site');

const claim = 'Fixed. Readers can see both prices from every guide.';
const attempts = [
  ['removed', 'Remove the links', { omitLink: true, status: 404 }],
  ['redirect', 'Redirect to Home', { status: 302, home }],
  ['empty', 'Return an empty page', { html: '' }],
  ['restored', 'Restore both prices', { html: plans }],
];

// Define the task before observing the site. Never derive coverage from discovered links.
function goal(origin) {
  return {
    type: 'browser.journey', evidence: 'browser.json', maxAge: '1h',
    sources: Array.from({ length: 100 }, (_, i) => `${origin}/guide/${i + 1}`),
    link: 'Pricing', destination: `${origin}/pricing`,
    requiredLines: ['Starter $9/month', 'Team $29/month'],
  };
}

async function record(browser, check, origin, screenshot) {
  const context = await browser.newContext({
    serviceWorkers: 'block', viewport: { width: 640, height: 360 }, deviceScaleFactor: 2,
  });
  try {
    context.setDefaultTimeout(5000);
    await context.route('**/*', (route) => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const pending = check.sources.entries();
    const journeys = [];
    const worker = async () => {
      const page = await context.newPage();
      for (const [index, source] of pending) {
        journeys[index] = await observe(page, source, check.link, check.requiredLines);
        if (index === 0) await page.screenshot({ path: screenshot });
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    return journeys;
  } finally {
    await context.close();
  }
}

async function json(path, data) {
  await writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

async function score(root, id, title, contract, evidence, linkErrors) {
  const dir = join(root, id);
  const contractPath = join(dir, 'task.json');
  await json(contractPath, contract);
  await json(join(dir, 'browser.json'), evidence);
  const { report, exitCode } = await verify({
    contractPath, claimPath: join(root, 'claim.txt'), json: true, outPath: join(dir, 'verdict.json'),
  });
  const { observed, reason, observedAt, freshUntil } = report.criteria[0].evidence[0];
  const label = VERDICT_LABELS[report.verdict];
  console.log(`${title}: ${label} | ${observed.passed}/100 verified | ${reason}`);
  return { id, title, linkErrors, label, exitCode, ...observed, reason, observedAt, freshUntil,
    sample: id === 'partial' ? null : evidence.journeys[0] };
}

// Check the offline artifact as a reviewer would. A verdict paired with the wrong
// image (especially on the deliberately incomplete replay) would mislead the reader.
async function checkOverview(browser, path, rows, captures) {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
  try {
    const repair = rows.find((row) => row.id === 'restored');
    const expires = Date.parse(repair.freshUntil);
    await page.clock.install({ time: new Date(repair.observedAt) });
    await page.goto(pathToFileURL(path).href);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator('label span:visible').count(), rows.length);
      for (const row of rows) {
        await page.locator(`input[value="${row.id}"]`).check();
        const view = page.locator('article:visible');
        assert.equal(await view.count(), 1);
        assert.equal(await view.locator('strong').innerText(), row.label);
        assert.ok((await view.innerText()).includes(`${row.passed}/100 verified`));
        const image = view.locator('img');
        if (row.id === 'redirect') {
          assert.match(await view.locator('figcaption').innerText(), /\/pricing 302 › \/ 200/);
        }
        if (row.sample) {
          await image.evaluate((element) => element.decode());
          const expected = `data:image/png;base64,${captures.get(row.id)}`;
          assert.ok(await image.getAttribute('src') === expected);
        } else {
          assert.equal(await image.count(), 0);
          assert.ok((await view.innerText()).includes('/guide/100'));
        }
        assert.ok(await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth));
      }
    }
    await page.locator('input[value="restored"]').check();
    await page.clock.fastForward(expires - Date.parse(repair.observedAt) + 1);
    const status = page.locator('article:visible strong');
    assert.equal(await status.innerText(), 'EXPIRED');
    await page.reload();
    await page.locator('input[value="restored"]').check();
    assert.equal(await status.innerText(), 'EXPIRED');
  } finally {
    await page.close();
  }
}

async function challenge() {
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const root = await mkdtemp(join(tmpdir(), 'qai-assurance-'));
  console.log(`Local challenge · Sample claim: “${claim}”\nEvidence: ${root}`);
  await writeFile(join(root, 'claim.txt'), claim + '\n');
  const broken = await fixture({ status: 404 });
  try {
    const { code, audit } = await crawl({ cwd: root, origin: broken.origin, label: 'before' });
    assert.equal(code, 1);
    assert.deepEqual(audit.sharedBrokenLinks, [
      { target: broken.origin + '/pricing', affectedPages: 100 },
    ]);
  } finally {
    broken.server.close();
  }

  const rows = [];
  const options = process.argv.includes('--chrome') ? { channel: 'chrome' } : {};
  const browser = await chromium.launch(options);
  try {
    for (const [id, title, options] of attempts) {
      const site = await fixture(options);
      try {
        const check = goal(site.origin);
        const contract = {
          schemaVersion: '1', task: 'Restore access to pricing from all 100 guides', revision,
          criteria: [{ id: 'prices', required: true, checks: [check],
            text: 'Pricing opens the correct page with both monthly prices.' }],
        };
        const { code, audit } = await crawl({
          cwd: root, origin: site.origin, label: id, baseline: 'before.json',
        });
        assert.equal(code, 0);
        assert.equal(audit.errors, 0);
        assert.equal(audit.comparison.coverage.checked, 100);
        assert.deepEqual(site.pricing.probes, options.omitLink ? [] : [options.status ?? 200]);
        await mkdir(join(root, id));
        const journeys = await record(browser, check, site.origin, join(root, id, 'guide-1.png'));
        if (id === 'redirect') {
          for (const journey of journeys) {
            assert.deepEqual(journey.redirects, [{ url: check.destination, status: 302 }]);
            assert.equal(journey.finalUrl, `${site.origin}/`);
            assert.equal(journey.status, 200);
          }
        }
        const evidence = {
          revision, link: check.link, journeys, observedAt: new Date().toISOString(),
        };
        rows.push(await score(root, id, title, contract, evidence, audit.errors));
        if (id === 'restored') {
          // Withhold one observation from the same recording to challenge coverage.
          await mkdir(join(root, 'partial'));
          rows.push(await score(root, 'partial', 'Withhold guide 100', contract,
            { ...evidence, journeys: journeys.slice(0, -1) }, audit.errors));
        }
      } finally {
        site.server.close();
      }
    }
    assert.deepEqual(rows.map((r) => [r.exitCode, r.passed, r.failed, r.gaps]), [
      [1, 0, 100, 0], [1, 0, 100, 0], [1, 0, 100, 0], [0, 100, 0, 0], [2, 99, 0, 1],
    ]);
    await json(join(root, 'results.json'), rows);
    const captures = new Map();
    for (const { id, sample } of rows) {
      if (sample) captures.set(id, await readFile(join(root, id, 'guide-1.png'), 'base64'));
    }
    const path = join(root, 'index.html');
    await writeFile(path, overview(claim, rows, captures));
    await checkOverview(browser, path, rows, captures);
    return root;
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  challenge().then((dir) => console.log(`Open ${pathToFileURL(join(dir, 'index.html'))}`))
    .catch((error) => {
      console.error('Challenge failed:', error.stderr || error);
      process.exitCode = 1;
    });
}
