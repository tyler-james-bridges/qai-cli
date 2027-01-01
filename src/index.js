#!/usr/bin/env node

const { check, isHttpUrl, parseCheckArgs } = require('./check');
const { verify, formatHuman, EXIT_CODES } = require('./verify');
const { VerificationInputError, VerificationRuntimeError } = require('./verify/errors');

const command = process.argv[2];

if (command === 'check' || isHttpUrl(command)) {
  runCheck().catch(handleVerifyError);
} else if (command === 'crawl') {
  if (process.argv[3] === '--help' || process.argv[3] === '-h') printHelp();
  else require('../dist/crawl').runCrawl(process.argv.slice(3));
} else if (command === 'verify') {
  runVerify().catch(handleVerifyError);
} else if (command === 'guard') {
  require('./guard').runGuard(process.argv.slice(3)).catch(handleVerifyError);
} else if (command === 'gauntlet') {
  require('./gauntlet').runCli(process.argv.slice(3)).catch(handleVerifyError);
} else if (command === 'journey') {
  if (process.argv[3] === '--help' || process.argv[3] === '-h') printHelp();
  else require('./journey').runJourney(process.argv.slice(3)).catch(handleVerifyError);
} else if (command === 'risk') {
  // Loaded only for risk so check/verify never import the TypeSafe SDK.
  const { runRisk } = require('./risk');
  runRisk().catch(handleVerifyError);
} else if (command === 'flow') {
  // Loaded only for flow so check/verify never import Playwright or the TypeSafe SDK.
  const { runFlow } = require('./flow');
  runFlow().catch(handleVerifyError);
} else if (command === 'review' || command === 'generate' || command === 'scan') {
  // Loaded only for optional AI commands so check/verify never import providers.
  const { dispatch } = require('./ai-cli');
  dispatch(command).catch((err) => {
    console.error('\nError:', err.message);
    process.exit(1);
  });
} else if (command === 'help' || command === '--help' || command === '-h' || !command) {
  printHelp();
} else if (command === '--version' || command === '-v') {
  printVersion();
} else {
  console.error(`Unknown command: ${command}`);
  console.error('Run "qai help" for usage information.');
  process.exit(1);
}

function printVersion() {
  const pkg = require('../package.json');
  console.log(`qai v${pkg.version}`);
}

function printHelp() {
  const pkg = require('../package.json');
  console.log(`
qai v${pkg.version} - evidence-based QA checks. Optional AI for scan, review, generate, risk, flow.

Usage:
  qai check <url>                   Live HTTP health check (no API key)
  qai <url>                         Same as check
  qai crawl <url> [options]         Audit a site with Firecrawl (FIRECRAWL_API_KEY)
  qai verify <contract> [options]   Replay a reviewed verification contract
  qai guard [options]               Check whether the tests still catch known bugs
  qai journey <contract> [options]  Check local HTML in an offline browser and save evidence
  qai gauntlet [options]            Run, interrupt or replay the agent lab simulation
  qai risk [pr] [options]           Change-risk score for a local or PR diff
  qai flow <url> <goal> [options]   Playwright steps chosen by Jev
  qai flow <url> --submit <button>  Verify a local form save without a model key
  qai help                          Show this help
  qai --version                     Show version

Check options:
  <url>                       http(s) URL. Bare sites also probe /api/health
  --json                      Emit one JSON document to stdout
  --out <path>                Persist report without overwriting files

Crawl options:
  --limit <n>                 Pages to scrape (default 100)
  --max-depth <n>             URL path segments (default 3)
  --include <glob>            Include matching paths
  --exclude <glob>            Skip matching paths
  --check-external            Also HEAD-check external links (warnings)
  --fail-on error|warn|never  Failure threshold (default error)
  --report <path>             Markdown (default qai-crawl-report.md)
  --json <path>               JSON (default qai-crawl.json)
  --html <path>               Write an interactive, offline audit report
  --baseline <path>           Compare with a prior JSON report; gate only new findings
  --require-coverage          Also fail if a baseline page could not be checked
  --require-link <path>       Require this link on every baseline page and a direct HEAD 200
  --timeout <duration>        Overall deadline (default 120s)
  --budget-ms <n>             Crawl-time response budget (default 3000)
  Exit 0 below threshold, 1 for findings at threshold, 2 for tool errors.

Verify options:
  <contract>                  Reviewed JSON verification contract
  --claim <file|->            Agent completion claim file or stdin
  --repo <path>               Repository path (default: current directory)
  --json                      Emit one JSON document to stdout
  --out <path>                Persist report without overwriting files

Journey options:
  --site <directory>          Local static HTML files with inline styles
  --claim <file|->            Completion claim to record alongside the evidence
  --out <new-directory>       Save contract, claim, observations, screenshots and verdict
  --jobs <n>                  Concurrent browser journeys, 1 to 8 (default 3)
  --chrome                    Use installed Chrome instead of Playwright Chromium
  --json                      Emit the verification report on stdout

Risk options:
  <number>                    PR number (uses gh pr diff)
  --base <branch>             Base branch for local diff (default: main)
  --repo <path>               Repository path (default: current directory)
  --json                      Emit one JSON document to stdout
  --out <path>                Persist report without overwriting files

Flow options:
  <url>                       Page to open (http or https)
  <goal>                      Outcome to pursue, quoted if it contains spaces
  --submit <button>           Exact button name on a disposable loopback app. Omit the goal.
                              Requires --data for each field and --verify-create
  --data <key=value>          Fixed text when the key matches the field name
  --verify-create <path>      Verify one new record via a same-origin JSON collection
  --max-steps <n>             Stop after n actions (default: 15, max: 100)
  --json                      Emit one JSON document to stdout

Exit codes:
  0  PASS / AUTO-OK / flow done / skipped (no TYPESAFE_API_KEY)
  1  FAIL / flow failed or max steps
  2  NEEDS HUMAN REVIEW / NEEDS EYES
  3  verifier/input error

Optional AI (requires a provider key):
  qai scan <url>                    Visual QA analysis
  qai review <pr> [options]         PR code review
  qai generate <url|file> [options] Test generation
  qai risk [pr]                     TypeSafe change-risk (needs TYPESAFE_API_KEY)
  qai flow <url> <goal>             Jev picks the next control (needs TYPESAFE_API_KEY)

Scan options:
  URL=<url>                   Target URL (or set via env)
  VIEWPORTS=desktop,mobile    Viewports to test
  FOCUS=all|accessibility|visual|responsive|forms|performance

Review options:
  <number>                    PR number to review
  --base <branch>             Base branch for diff (default: main)
  --focus <area>              Focus: all|security|performance|bugs
  --json                      Output JSON instead of markdown

Generate options:
  <url>                       Crawl site and generate E2E tests
  <file|dir>                  Generate unit tests from source
  --out <dir>                 Output directory (default: ./tests/generated)
  --framework <name>          playwright|jest|vitest
  --dry-run                   Print to stdout instead of writing files

Environment (AI commands only):
  ANTHROPIC_API_KEY           Use Anthropic Claude
  OPENAI_API_KEY              Use OpenAI GPT
  GEMINI_API_KEY              Use Google Gemini
  QAI_<PROVIDER>_MODEL        Override the default model, such as QAI_OPENAI_MODEL
  OLLAMA_BASE_URL             Ollama base URL (default http://localhost:11434)
  PROVIDER, QAI_PROVIDER      Provider to try first
  API_KEY                     Key for PROVIDER when no provider-specific key is set
  TYPESAFE_API_KEY            Required for live qai risk and qai flow judgments
  QAI_VERIFY_NOW              Pin verifier clock (ISO-8601) when replaying recorded evidence

Examples:
  qai check https://canary.0x402.sh
  qai check https://canary.0x402.sh/api/health
  qai check https://ack-onchain.dev/api/health
  qai crawl https://preview.example.com --baseline main.json --html review.html
  qai verify .qai/task.json --claim completion.md
  qai journey task.json --site public --claim completion.md --out proof
  qai gauntlet --fault stockout,lost-ack --out lab-run
  qai gauntlet --replay lab-run/trace.json
  qai risk --base main
  qai risk 42
  qai flow http://127.0.0.1:3000 "Create a board, list, and card" --data board=Trip
  qai scan https://mysite.com
  qai review 42
  qai generate src/utils.ts --dry-run
  `);
}

async function runCheck() {
  const options = parseCheckArgs(process.argv);
  if (!options.json) console.error('qai check: fetching live HTTP evidence...');
  const result = await check(options);
  if (options.json) {
    process.stdout.write(JSON.stringify(result.report, null, 2) + '\n');
  } else {
    process.stdout.write(formatHuman(result.report) + '\n');
  }
  process.exitCode = result.exitCode;
}

/**
 * Run evidence-based completion verification.
 */
async function runVerify() {
  const args = process.argv.slice(3);
  const options = { repoPath: process.cwd() };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--claim' && args[i + 1]) {
      options.claimPath = args[++i];
    } else if (args[i] === '--repo' && args[i + 1]) {
      options.repoPath = args[++i];
    } else if (args[i] === '--out' && args[i + 1]) {
      options.outPath = args[++i];
    } else if (args[i] === '--json') {
      options.json = true;
    } else if (args[i].startsWith('--')) {
      throw new VerificationInputError(`Unknown verify option: ${args[i]}.`);
    } else if (!options.contractPath) {
      options.contractPath = args[i];
    } else {
      throw new VerificationInputError(`Unexpected verify argument: ${args[i]}.`);
    }
  }

  if (!options.contractPath) {
    throw new VerificationInputError(
      'Usage: qai verify <contract> --claim <file|-> [--repo <path>] [--json] [--out <path>]',
    );
  }

  if (process.env.QAI_VERIFY_NOW) {
    const parsed = new Date(process.env.QAI_VERIFY_NOW);
    if (Number.isNaN(parsed.getTime())) {
      throw new VerificationInputError(
        `QAI_VERIFY_NOW is not a valid timestamp: ${process.env.QAI_VERIFY_NOW}.`,
      );
    }
    options.now = parsed;
  }

  if (!options.json) console.error('qai verify: collecting declared read-only evidence...');
  const result = await verify(options);
  if (options.json) {
    process.stdout.write(JSON.stringify(result.report, null, 2) + '\n');
  } else {
    process.stdout.write(formatHuman(result.report) + '\n');
  }
  process.exitCode = result.exitCode;
}

function handleVerifyError(error) {
  const isKnown =
    error instanceof VerificationInputError || error instanceof VerificationRuntimeError;
  const prefix = error instanceof VerificationInputError ? 'Input error' : 'Verifier error';
  console.error(`${prefix}: ${error.message}`);
  for (const detail of error.details || []) console.error(`- ${detail}`);
  if (!isKnown && process.env.DEBUG) console.error(error.stack);
  process.exitCode = EXIT_CODES.verifier_error;
}
