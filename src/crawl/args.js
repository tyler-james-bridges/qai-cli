const { CrawlInputError } = require('./errors');

const FAIL_ON = new Set(['error', 'warn', 'never']);

function requireInt(flag, value, min, max) {
  if (!/^\d+$/.test(String(value))) {
    throw new CrawlInputError(`${flag} expects an integer. Received ${value}.`);
  }
  const parsed = Number(value);
  if (parsed < min || parsed > max) {
    throw new CrawlInputError(`${flag} must be between ${min} and ${max}.`);
  }
  return parsed;
}

function takeValue(flag, args, index) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new CrawlInputError(`${flag} requires a value.`);
  }
  return value;
}

function parseCrawlArgs(argv) {
  const args = argv.slice(3);
  const options = {
    url: '',
    limit: 100,
    maxDepth: null,
    include: [],
    exclude: [],
    failOn: 'error',
    reportPath: 'qai-crawl-report.md',
    json: false,
    budgetMs: 3000,
    checkExternal: false,
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--check-external') {
      options.checkExternal = true;
    } else if (arg === '--limit') {
      options.limit = requireInt('--limit', takeValue(arg, args, i), 1, 10000);
      i += 1;
    } else if (arg === '--max-depth') {
      options.maxDepth = requireInt('--max-depth', takeValue(arg, args, i), 0, 100);
      i += 1;
    } else if (arg === '--budget-ms') {
      options.budgetMs = requireInt('--budget-ms', takeValue(arg, args, i), 1, 600000);
      i += 1;
    } else if (arg === '--fail-on') {
      const value = takeValue(arg, args, i);
      if (!FAIL_ON.has(value)) {
        throw new CrawlInputError('--fail-on expects error, warn, or never.');
      }
      options.failOn = value;
      i += 1;
    } else if (arg === '--report') {
      options.reportPath = takeValue(arg, args, i);
      i += 1;
    } else if (arg === '--include') {
      options.include.push(takeValue(arg, args, i));
      i += 1;
    } else if (arg === '--exclude') {
      options.exclude.push(takeValue(arg, args, i));
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new CrawlInputError(`Unknown crawl option: ${arg}.`);
    } else if (!options.url) {
      options.url = arg;
    } else {
      throw new CrawlInputError(`Unexpected crawl argument: ${arg}.`);
    }
  }

  if (!options.url) {
    throw new CrawlInputError(
      'Usage: qai crawl <url> [--limit <n>] [--max-depth <n>] [--include <glob>] [--exclude <glob>] [--fail-on error|warn|never] [--report <path>] [--json] [--budget-ms <n>] [--check-external]',
    );
  }
  return options;
}

function parseCrawlUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new CrawlInputError(
      `Expected an absolute http(s) URL, received ${value}. Example: qai crawl https://example.com`,
    );
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new CrawlInputError(
      `Expected an absolute http(s) URL, received ${value}. Example: qai crawl https://example.com`,
    );
  }
  return parsed;
}

module.exports = {
  parseCrawlArgs,
  parseCrawlUrl,
};
