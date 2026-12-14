const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const path = require('path');
const test = require('node:test');
const { parseCrawlArgs } = require('../../src/crawl/args');

const CLI = path.join(__dirname, '../../src/index.js');

function run(args, env) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      FIRECRAWL_API_KEY: '',
      FIRECRAWL_API_URL: '',
      ...env,
    },
  });
}

test('parses crawl flags and rejects unknown ones', () => {
  const options = parseCrawlArgs([
    'node',
    'qai',
    'crawl',
    'https://example.com',
    '--limit',
    '10',
    '--max-depth',
    '2',
    '--include',
    '/docs/**',
    '--exclude',
    '**/draft',
    '--fail-on',
    'warn',
    '--budget-ms',
    '1500',
    '--check-external',
    '--json',
    '--report',
    'out/report.md',
  ]);
  assert.equal(options.url, 'https://example.com');
  assert.equal(options.limit, 10);
  assert.equal(options.maxDepth, 2);
  assert.deepEqual(options.include, ['/docs/**']);
  assert.deepEqual(options.exclude, ['**/draft']);
  assert.equal(options.failOn, 'warn');
  assert.equal(options.budgetMs, 1500);
  assert.equal(options.checkExternal, true);
  assert.equal(options.json, true);
  assert.equal(options.reportPath, 'out/report.md');

  assert.throws(() => parseCrawlArgs(['node', 'qai', 'crawl', 'https://example.com', '--nope']), /Unknown crawl option/);
});

test('a bad URL or missing key exits 2 with an actionable message', () => {
  const badUrl = run(['crawl', 'not-a-url'], { FIRECRAWL_API_KEY: 'fc-fixture-key-not-real' });
  assert.equal(badUrl.status, 2);
  assert.match(badUrl.stderr, /absolute http\(s\) URL/);
  assert.equal(badUrl.stderr.includes('fc-fixture-key-not-real'), false);

  const missing = run(['crawl', 'https://example.com']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /FIRECRAWL_API_KEY is not set/);
  assert.match(missing.stderr, /firecrawl\.dev/);

  const help = run(['help']);
  assert.match(help.stdout, /qai crawl <url>/);
  assert.match(help.stdout, /--fail-on/);
});
