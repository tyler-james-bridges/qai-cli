const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { expect } = require('playwright/test');
const { observe } = require('../../src/observe-journey');
const { challengeText, assertPainted, recheckText } = require('qai-cli/challenge');

test('a clipped price passes the layout assertion but must not pass QAI', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, javaScriptEnabled: false });
  const price = 'Team $29/month';
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html',
    body: route.request().url().endsWith('/plans')
      ? `<p style="clip-path:inset(100%)">${price}</p>`
      : '<a href="/plans">Pricing</a>',
  }));
  const result = await observe(page, 'https://range.example/start', 'Pricing', [price]);
  await expect(page.getByText(price)).toBeVisible();
  assert.ok(!result.visibleLines.includes(price), 'accepted text that paints no pixels');
});

test('counterexamples retire only after the new check catches them and restores the page', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true });
  await page.setContent('<p style="color: navy">Team <b>$29</b>/month</p>');
  const target = page.getByText('Team $29/month', { exact: true });
  const before = await page.content();
  const check = async (node) => {
    await expect(node).toBeVisible({ timeout: 500 });
    return true;
  };
  const first = await challengeText(target, { check });
  assert.equal(first.original, 'fail');
  assert.deepEqual(first.missed, ['partial', 'clip', 'opacity', 'mask']);
  assert.equal(first.strengthened, 'pass');
  assert.ok(first.trials[0].paint.pixels > 0);
  assert.equal(first.trials.at(-1).changedPixels, 0);
  const hardened = await recheckText(target, first, { check: async (node) => {
    await check(node);
    try {
      await assertPainted(node);
      return true;
    } catch (error) {
      if (error.code === 'QAI_NOT_PAINTED') return false;
      throw error;
    }
  } });
  assert.equal(hardened.status, 'pass');
  assert.equal(hardened.sameCaptures, true);
  assert.deepEqual(hardened.remaining, []);
  assert.equal(await page.content(), before);
  const altered = structuredClone(first);
  altered.trials[1].imageSHA256 = '0'.repeat(64);
  const mismatch = await recheckText(target, altered, { check });
  assert.equal(mismatch.status, 'needs_human_review');
  assert.equal(mismatch.sameCaptures, false);
  assert.equal(mismatch.remaining, null);
});

test('a broken control, ambiguous target or throwing check earns no credit', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.setContent('<p>Price</p><p>Price</p>');
  const target = page.locator('p');
  assert.equal((await challengeText(target)).original, 'needs_human_review');
  for (const check of [() => false, () => { throw Error('oops'); }, () => undefined]) {
    const result = await challengeText(target.first(), { check });
    assert.equal(result.original, 'needs_human_review');
    assert.equal(result.repair, undefined);
  }
});

test('the plan name alone cannot prove its price, even if the DOM still has both', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true });
  const target = page.getByText('Team $29/month', { exact: true });
  for (const css of [
    '.bar{position:fixed;top:0;left:72px;width:400px;height:80px;background:white}',
    '.bar{position:fixed;inset:0;background:rgba(255,255,255,.97)}',
    'p{color:#fefefe}', 'p{clip-path:inset(0 calc(100% - 2px) 0 0)}',
  ]) {
    await page.setContent(`<style>p{font:20px monospace}${css}</style>
      <p>Team $29/month</p><div class="bar"></div>`);
    await expect(target).toBeVisible();
    await assert.rejects(assertPainted(target), { code: /^QAI_/ });
  }
});
