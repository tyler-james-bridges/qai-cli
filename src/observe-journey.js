const { measureText } = require('./challenge/paint');

async function observe(page, source, name, requiredLines = []) {
  const start = await page.goto(source);
  if (!start || page.url() !== source) return { source, error: 'Unexpected start page' };
  const link = page.getByRole('link', { name, exact: true });
  const row = { source, sourceStatus: start.status(), linkCount: await link.count() };
  if (row.sourceStatus !== 200 || row.linkCount !== 1) return row;
  const shown = await link.evaluate((el) => el.checkVisibility({
    checkOpacity: true, checkVisibilityCSS: true,
  }));
  if (!shown) return { ...row, linkVisible: false };
  const [end] = await Promise.all([
    page.waitForResponse((r) => r.request().isNavigationRequest() &&
      r.frame() === page.mainFrame() && (r.status() < 300 || r.status() >= 400)),
    link.click(),
  ]);
  await page.waitForLoadState('load');
  const redirects = [];
  let previous = end.request().redirectedFrom();
  while (previous) {
    const response = await previous.response();
    if (!response) return { ...row, error: 'Missing redirect response' };
    redirects.unshift({ url: previous.url(), status: response.status() });
    previous = previous.redirectedFrom();
  }
  const lines = (await page.locator('body').innerText()).split('\n')
    .map((line) => line.trim()).filter(Boolean);
  const paint = [];
  for (const line of requiredLines) {
    if (!lines.includes(line)) continue;
    const result = await measureText(page.getByText(line, { exact: true }));
    paint.push({ line, ...result });
  }
  return {
    ...row, redirects, finalUrl: page.url(), status: end.status(),
    paint, visibleLines: lines.filter((line) =>
      !paint.some((item) => item.line === line && item.status !== 'pass')),
  };
}

module.exports = { observe };
