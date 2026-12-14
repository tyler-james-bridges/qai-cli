const assert = require('node:assert/strict');
const test = require('node:test');
const { passesGlobs } = require('../../src/crawl/glob');
const { pathDepth, selectUrls } = require('../../src/crawl/urls');

const seed = 'https://example.com/docs/';

test('globs match pathnames and exclude wins', () => {
  assert.equal(passesGlobs('https://example.com/docs/guide', ['/docs/**'], []), true);
  assert.equal(passesGlobs('https://example.com/blog', ['/docs/**'], []), false);
  assert.equal(passesGlobs('https://example.com/docs/draft', ['/**'], ['**/draft']), false);
  assert.equal(passesGlobs('https://example.com/about', ['**/about'], []), true);
});

test('depth is counted from the seed path and selectUrls honors limit', () => {
  assert.equal(pathDepth(seed, 'https://example.com/docs'), 0);
  assert.equal(pathDepth(seed, 'https://example.com/docs/a'), 1);
  assert.equal(pathDepth(seed, 'https://example.com/docs/a/b'), 2);
  const selected = selectUrls(
    'https://example.com/',
    ['https://example.com/a', 'https://example.com/a/b', 'https://other.test/a'],
    { limit: 2, maxDepth: 1, include: [], exclude: [] },
  );
  assert.deepEqual(selected, ['https://example.com/', 'https://example.com/a']);
});
