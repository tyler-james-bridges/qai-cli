# Would this test fail if its label disappeared?

Pick a short, stable label in your Chromium test. Keep the content assertion. [Playwright considers zero-opacity elements visible](https://playwright.dev/docs/actionability#visible). QAI checks whether the text contributes pixels to the rendered page.

## Protect an existing Playwright test

Install version 4.1.0 or newer with `npm install --save-dev qai-cli`. Earlier npm releases lack the `qai-cli/challenge` export.

```js
const { assertPainted } = require('qai-cli/challenge');

// Inside your existing test, after navigation:
const target = page.getByTestId('total');
await expect(target).toHaveText('$348.00');
await expect(target).toBeVisible();
await assertPainted(target);
```

QAI captures the label, mutes its text and captures it again, then restores the styles and checks the original pixels. It checks each non-space character region for a change. A missing contribution throws `QAI_NOT_PAINTED`. A weak or unstable signal and unsupported targets throw `QAI_UNVERIFIED`. Let these errors fail the test.

## Challenge a check and verify its repair

Use a disposable page because style changes can trigger application observers. Run the challenge separately from the normal smoke test. It takes multiple screenshots. Use a fresh output directory per run.

```js
const { challengeText, recheckText, assertPainted } = require('qai-cli/challenge');

const check = async target =>
  (await target.isVisible()) && (await target.innerText()).trim() === '$348.00';

const before = await challengeText(target, { check, out: 'audit' });
if (before.original === 'needs_human_review') throw Error(before.reason);
if (before.original === 'fail') {
  const result = await recheckText(target, before, {
    out: 'recheck',
    async check(node) {
      if (!await check(node)) return false;
      try {
        await assertPainted(node);
        return true;
      } catch (e) {
        if (e.code === 'QAI_NOT_PAINTED') return false;
        throw e;
      }
    },
  });
  expect(result.status).toBe('pass');
}
```

The callback returns `true` for an accepted view and `false` for a detected failure. An exception or missing return requires review. Keep the callback read-only and bounded by the test timeout. QAI skips truncation for labels under three characters. `challenge.json` contains the trial styles, screenshot hashes and original and combined decisions. Give the failing report to your coding agent with the original assertion. Keep the reference captures outside the agent's write scope. `recheckText` compares the rerun with those captures and writes `comparison.json`. Gate the repair on that status. A recommendation alone does not prove a fix.

## Scope

Use unique, static, main-frame labels of up to 256 non-space characters in Chromium. Captures and text may contain private data. A channel change under 32 levels in a character region is treated as weak evidence. This heuristic does not prove readability, full glyph coverage, accessibility, price correctness or backend behavior. Keep visual, accessibility and business assertions where those matter.

The shopping example tests QAI's rendering of a historical price with controlled faults. It does not report a live retailer defect.
