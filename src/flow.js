const { chromium } = require('playwright');
const { isHttpUrl } = require('./check');
const { MODEL, createClient, readApiKey } = require('./typesafe');
const { VerificationInputError } = require('./verify/errors');
const { prepareCreate, submitForm, validateCreate } = require('./flow-create');

// Playwright snapshots the page. Jev picks one action from that closed set.
// Fill text comes only from --data; the model never supplies a value.

const DEFAULT_MAX_STEPS = 15;
const MAX_STEPS_LIMIT = 100;
const MAX_CHOICES = 250;
const SNAPSHOT_CHARS = 12000;
const ACTION_TIMEOUT_MS = 5000;
const GOTO_TIMEOUT_MS = 30000;
const SETTLE_TIMEOUT_MS = 4000;
const SETTLE_POLL_MS = 100;

const DATA_KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const ELEMENT_LINE = /^(\s*)-\s+([A-Za-z]+)(?:\s+"((?:\\.|[^"\\])*)")?(.*)$/;
const DISABLED = /\[disabled(?:\s*=\s*true)?\]/;

const CLICK_ROLES = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'menuitem',
  'tab',
  'switch',
  'option',
  'treeitem',
]);
const FILL_ROLES = new Set(['textbox', 'searchbox', 'combobox']);

const STATUS_LABELS = {
  done: 'DONE',
  verified: 'VERIFIED',
  needs_human_review: 'NEEDS REVIEW',
  skipped: 'SKIPPED',
  failed: 'FAILED',
  'max-steps': 'MAX STEPS',
};

const USAGE =
  'Usage: qai flow <url> <goal> [--data key=value] [--verify-create /path] [--max-steps N] [--json]\n' +
  '   or: qai flow <loopback-url> --submit <button> --data key=value --verify-create /path [--json]';
const SKIPPED_SUMMARY =
  'SKIPPED: TYPESAFE_API_KEY is not set. No TypeSafe judgment ran.';

function parseFlowArgs(argv) {
  const rest = argv.slice(3);
  const options = { data: {}, positionals: [] };

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--json') {
      options.json = true;
    } else if (arg === '--submit') {
      if (options.submit !== undefined || !rest[i + 1] || rest[i + 1].startsWith('--')) {
        throw new VerificationInputError('Use --submit with one exact button name.');
      }
      options.submit = rest[++i];
    } else if (arg === '--verify-create') {
      if (options.verifyCreate !== undefined || !rest[i + 1]) {
        throw new VerificationInputError('Use --verify-create /path once.');
      }
      options.verifyCreate = rest[++i];
    } else if (arg === '--max-steps') {
      const raw = rest[++i];
      if (raw == null || !/^\d+$/.test(raw) || Number(raw) < 1) {
        throw new VerificationInputError('--max-steps expects a positive integer.');
      }
      options.maxSteps = Number(raw);
    } else if (arg === '--data') {
      const raw = rest[++i];
      if (raw == null || raw.startsWith('--')) {
        throw new VerificationInputError('--data expects key=value.');
      }
      const eq = raw.indexOf('=');
      if (eq <= 0) throw new VerificationInputError('--data expects key=value.');
      const key = raw.slice(0, eq);
      if (key === '__proto__' || (Object.hasOwn(options.data, key) && rest.includes('--submit'))) {
        throw new VerificationInputError('Use a unique field name for each --data value.');
      }
      options.data[key] = raw.slice(eq + 1);
    } else if (arg.startsWith('--')) {
      throw new VerificationInputError(`Unknown flow option: ${arg}.`);
    } else {
      options.positionals.push(arg);
    }
  }

  const [url, ...goalParts] = options.positionals;
  return normalizeFlowOptions({
    url,
    goal: goalParts.join(' '),
    submit: options.submit,
    data: options.data,
    verifyCreate: options.verifyCreate,
    maxSteps: options.maxSteps,
    json: Boolean(options.json),
  });
}

function normalizeFlowOptions(options) {
  const url = options.url;
  const goal = typeof options.goal === 'string' ? options.goal.trim() : '';
  if (!isHttpUrl(url) || (!goal && options.submit === undefined)) {
    throw new VerificationInputError(USAGE);
  }

  const data = { ...(options.data || {}) };
  for (const [key, value] of Object.entries(data)) {
    if (!DATA_KEY.test(key) || key === '__proto__') {
      throw new VerificationInputError(
        `Invalid --data key "${key}". Use letters, numbers, "_" and "-".`,
      );
    }
    if (typeof value !== 'string') {
      throw new VerificationInputError(`Data value for ${key} must be a string.`);
    }
    if (options.submit !== undefined) data[key] = value.replace(/\r\n/g, '\n');
  }

  if (options.submit !== undefined) {
    const { submit, verifyCreate } = options;
    if (goal || options.client || options.maxSteps != null ||
        typeof submit !== 'string' || !submit.trim() || !verifyCreate) {
      throw new VerificationInputError(USAGE);
    }
    validateCreate(url, verifyCreate, data);
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(url).hostname)) {
      throw new VerificationInputError('--submit requires a disposable loopback app.');
    }
    return { url, submit, data, verifyCreate, json: Boolean(options.json) };
  }

  const maxSteps = options.maxSteps == null ? DEFAULT_MAX_STEPS : options.maxSteps;
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > MAX_STEPS_LIMIT) {
    throw new VerificationInputError(
      `--max-steps must be an integer from 1 to ${MAX_STEPS_LIMIT}.`,
    );
  }

  if (options.verifyCreate !== undefined) validateCreate(url, options.verifyCreate, data);
  return {
    url,
    goal,
    data,
    verifyCreate: options.verifyCreate,
    maxSteps,
    json: Boolean(options.json),
    client: options.client,
  };
}

function unescapeName(value) {
  return value
    .replace(/\\(.)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function capSnapshot(text) {
  const raw = typeof text === 'string' ? text : '';
  if (raw.length <= SNAPSHOT_CHARS) return { text: raw, truncated: false };
  const sliced = raw.slice(0, SNAPSHOT_CHARS);
  const lineEnd = sliced.lastIndexOf('\n');
  const body = lineEnd > 0 ? sliced.slice(0, lineEnd) : sliced;
  return { text: `${body}\n[snapshot truncated]`, truncated: true };
}

function fieldMatchesKey(name, key) {
  const phrase = String(key).toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`);
  return word.test(String(name).toLowerCase());
}

function actionsFromSnapshot(snapshot, data) {
  const capped = capSnapshot(snapshot);
  const dataKeys = Object.keys(data || {});
  const seen = new Map();
  const actions = new Map();
  const criteria = {
    done: 'The goal is already achieved. Choose this instead of another action.',
  };
  let actionsTruncated = false;
  let elementNumber = 0;

  for (const line of capped.text.split('\n')) {
    const match = ELEMENT_LINE.exec(line);
    if (!match) continue;
    const role = match[2].toLowerCase();
    const name = match[3] ? unescapeName(match[3]) : '';
    if (!name) continue;
    if (!CLICK_ROLES.has(role) && !FILL_ROLES.has(role)) continue;
    if (DISABLED.test(match[4] || '')) continue;

    const identity = `${role}\0${name}`;
    const nth = seen.get(identity) || 0;
    seen.set(identity, nth + 1);
    elementNumber += 1;
    const elementId = `e${elementNumber}`;
    const shown = name.length > 120 ? `${name.slice(0, 117)}...` : name;
    const base = { role, name, nth, id: elementId };

    const additions = [];
    if (CLICK_ROLES.has(role)) {
      additions.push({
        key: `click_${elementId}`,
        spec: { ...base, type: 'click' },
        description: `Click ${role} "${shown}"`,
      });
    }
    if (FILL_ROLES.has(role)) {
      for (const dataKey of dataKeys) {
        if (!fieldMatchesKey(name, dataKey)) continue;
        additions.push({
          key: `fill_${elementId}_${dataKey}`,
          spec: { ...base, type: 'fill', key: dataKey, value: data[dataKey] },
          description: `Type the fixed ${dataKey} value into ${role} "${shown}"`,
        });
      }
    }

    for (const addition of additions) {
      if (Object.keys(criteria).length >= MAX_CHOICES) {
        actionsTruncated = true;
        break;
      }
      criteria[addition.key] = addition.description;
      actions.set(addition.key, addition.spec);
    }
    if (actionsTruncated) break;
  }

  return {
    criteria,
    actions,
    truncated: actionsTruncated,
    text: capped.text,
  };
}

function missingDataMessage(fields) {
  const labels = [];
  const seen = new Set();
  for (const field of fields) {
    const label = `${field.role} "${field.name}"`;
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  const noun = labels.length === 1 ? 'that field' : 'those fields';
  return `Cannot submit ${labels.join(', ')}: no --data key matches ${noun}.`;
}

function pickUsage(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const picked = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (!/token|cost/i.test(key)) continue;
    picked[key] = value;
  }
  return Object.keys(picked).length ? picked : null;
}

function usageFromResponse(response) {
  if (!response || typeof response !== 'object') return null;
  const top = {};
  for (const [key, value] of Object.entries(response)) {
    if (key === 'usage') continue;
    if (typeof value === 'number' && Number.isFinite(value) && /token|cost/i.test(key)) {
      top[key] = value;
    }
  }
  const nested = pickUsage(response.usage) || {};
  const merged = { ...top, ...nested };
  return Object.keys(merged).length ? merged : null;
}

function sumUsage(steps) {
  const totals = {};
  for (const step of steps) {
    if (!step.usage) continue;
    for (const [key, value] of Object.entries(step.usage)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      totals[key] = (totals[key] || 0) + value;
    }
  }
  return Object.keys(totals).length ? totals : null;
}

function cleanMessage(error) {
  const message = error && error.message ? String(error.message) : 'Flow failed.';
  return message.replace(/\s+/g, ' ').trim().slice(0, 1500);
}

function unknownActionError(choice, criteria) {
  const count = Object.keys(criteria).length;
  const label = choice ? `"${choice}"` : '(none)';
  return `Jev chose ${label}, which is not one of the ${count} offered actions.`;
}

function instructionsFor(goal) {
  return (
    `Goal: ${goal} ` +
    'Choose the single next action from the criteria. ' +
    'Choose done only when the goal is already achieved. ' +
    'A fill is offered only when a data key matches the field name. Do not invent text.'
  );
}

function makeStep({ step, action, description, jevMs, response, error }) {
  const answer = response && response.answers ? response.answers.next : null;
  const confidence = answer ? answer.confidence : undefined;
  const record = {
    step,
    action,
    description,
    jev_ms: jevMs,
    model: response && typeof response.model === 'string' ? response.model : null,
    usage: usageFromResponse(response),
    error,
  };
  if (typeof confidence === 'number' && Number.isFinite(confidence)) {
    record.confidence = confidence;
  }
  return record;
}

function emptyReport(options, status, summary) {
  return {
    command: 'flow',
    status,
    summary,
    url: options.url,
    goal: options.goal,
    data_keys: Object.keys(options.data),
    max_steps: options.maxSteps,
    steps: [],
    step_count: 0,
    wall_ms: null,
    model: null,
    usage: null,
    final_snapshot: null,
    error: null,
  };
}

function lastModel(steps) {
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (steps[i].model) return steps[i].model;
  }
  return null;
}

function exitCodeFor(status) {
  if (status === 'done' || status === 'verified' || status === 'skipped') return 0;
  if (status === 'needs_human_review') return 2;
  return 1;
}

function failStep(report, step) {
  report.steps.push(step);
  report.status = 'failed';
  report.error = step.error;
  report.summary = step.error;
}

async function captureSnapshot(page) {
  const raw = await page.locator('body').ariaSnapshot({ timeout: ACTION_TIMEOUT_MS });
  return capSnapshot(raw);
}

async function waitForSettle(page, beforeText) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    let text = beforeText;
    try {
      text = (await captureSnapshot(page)).text;
    } catch {
      text = beforeText;
    }
    if (text !== beforeText) {
      const quiet = Math.min(500, Math.max(1, deadline - Date.now()));
      await page.waitForLoadState('networkidle', { timeout: quiet }).catch(() => {});
      return;
    }
    const pause = Math.min(SETTLE_POLL_MS, deadline - Date.now());
    if (pause <= 0) return;
    await page.waitForTimeout(pause);
  }
}

function locatorFor(page, spec) {
  return page
    .getByRole(spec.role, { name: spec.name, exact: true, disabled: false })
    .nth(spec.nth);
}

// "email" also matches "Confirm email". Drop a key when another match contains it.
function matchingKeys(name, data) {
  const keys = Object.keys(data).filter(key => fieldMatchesKey(name, key));
  const inside = (key, other) => fieldMatchesKey(other.replace(/[_-]+/g, ' '), key);
  return keys.filter(key => !keys.some(other =>
    other !== key && inside(key, other) && !inside(other, key)));
}

// Apps reformat input: case, spaces, phone punctuation. A decimal point or a
// leading minus changes the value, so keep those.
function sameContent(a, b) {
  const [left, right] = [a, b].map(value => value.trim().toLowerCase()
    .replace(/^-(?=[\d.])/, 'minus').replace(/[^\p{L}\p{M}\p{N}.]/gu, ''));
  return left !== '' && left === right;
}

async function findFill(fills, field) {
  for (const fill of fills.toReversed()) {
    // A handle from before a navigation cannot be the current field.
    const same = await field.evaluate((el, prior) => el === prior, fill.handle).catch(() => false);
    if (same) return fill;
  }
  return null;
}

// Form ownership can cross DOM subtrees. Check the live controls even if a
// field was outside the model's truncated snapshot or changed after a fill.
async function checkSubmit(page, button, data, actions, fills) {
  const submits = await button.evaluate(el => el.form != null &&
    (el.tagName === 'BUTTON' || el.tagName === 'INPUT') &&
    (el.type === 'submit' || el.type === 'image'));
  if (!submits) return null;
  const missing = [];
  let repair = null;
  for (const role of FILL_ROLES) {
    const fields = page.getByRole(role, { disabled: false });
    const owned = await fields.evaluateAll((elements, submitter) => elements.flatMap((el, i) => {
      const owner = 'form' in el ? el.form : el.closest('form');
      return owner === submitter.form ? [i] : [];
    }), button);
    for (const index of owned) {
      const field = fields.nth(index);
      const first = (await field.ariaSnapshot()).split('\n')[0];
      const name = unescapeName(ELEMENT_LINE.exec(first)?.[3] || '');
      if (!name) continue;
      const keys = matchingKeys(name, data);
      if (!keys.length) {
        missing.push({ role, name });
        continue;
      }
      const fill = await findFill(fills, field);
      const key = keys.length === 1 ? keys[0] : keys.find(match => match === fill?.key);
      if (!key) throw new Error(`Cannot submit: ambiguous data for ${name}.`);
      const value = await field.evaluate(el => 'value' in el ? el.value : el.innerText);
      if (value === data[key]) continue;
      if (fill?.key === key) {
        if (sameContent(value, data[key])) continue;
        if (fill.repair) throw new Error(`Cannot submit: the page changed the value of ${name}.`);
      }
      if (repair) continue;
      const candidates = [...actions.values()].filter(action => action.type === 'fill' &&
        action.role === role && action.name === name && action.key === key);
      const handle = await field.elementHandle();
      for (const action of candidates) {
        if (await locatorFor(page, action).evaluate((el, match) => el === match, handle)) {
          repair = { action, handle };
          break;
        }
      }
      if (!repair) throw new Error(`Cannot safely fill ${role} "${name}".`);
    }
  }
  if (missing.length) throw new Error(missingDataMessage(missing));
  return repair;
}

function correctionChoices(built, expected) {
  const options = { stop: 'Stop without submitting the form.' };
  for (const [key, action] of built.actions) {
    if (action.type === expected.type && action.role === expected.role &&
        action.name === expected.name && action.nth === expected.nth &&
        action.key === expected.key) {
      options[key] = built.criteria[key];
    }
  }
  if (Object.keys(options).length === 1) throw new Error('The pending form action disappeared.');
  return options;
}

async function clickAndObserve(page, element, before) {
  // Only count a navigation POST in this page. Unrelated analytics and
  // background requests must not decide the outcome of a form submission.
  let rejected;
  function observe(response) {
    const request = response.request();
    if (request.method() === 'POST' && request.isNavigationRequest() &&
        response.frame() === page.mainFrame() && response.status() >= 400) {
      rejected = response.status();
    }
  }
  page.on('response', observe);
  try {
    await element.click();
    await waitForSettle(page, before);
  } finally {
    page.off('response', observe);
  }
  if (rejected) throw new Error(`Form POST returned HTTP ${rejected}. Stopped without retrying.`);
}

async function runSteps(page, client, options, report, create) {
  const history = [];
  const fills = [];
  let pending = null;

  for (let index = 0; index < options.maxSteps; index += 1) {
    if (create?.stopped()) return;
    const snapshot = await captureSnapshot(page);
    const built = actionsFromSnapshot(snapshot.text, options.data);
    const expected = pending?.repair || pending?.submit;
    if (expected) built.criteria = correctionChoices(built, expected.action);
    report.final_snapshot = built.text;
    const state = {
      goal: options.goal,
      url: page.url(),
      title: await page.title(),
      data_keys: Object.keys(options.data),
      typing: 'Fill is offered only when a data key matches the field name. Do not invent text.',
      history,
      snapshot: built.text,
      snapshot_truncated: snapshot.truncated,
      actions_truncated: built.truncated,
    };
    const jevStarted = Date.now();
    let response;
    try {
      response = await client.systemOne({
        model: MODEL,
        state,
        questions: {
          next: {
            type: 'choice',
            instructions: instructionsFor(options.goal),
            criteria: built.criteria,
          },
        },
      });
    } catch (error) {
      failStep(
        report,
        makeStep({
          step: index + 1,
          action: null,
          description: null,
          jevMs: Date.now() - jevStarted,
          response: null,
          error: `TypeSafe systemOne failed: ${cleanMessage(error)}`,
        }),
      );
      return;
    }

    const jevMs = Date.now() - jevStarted;
    const answer = response && response.answers ? response.answers.next : null;
    const choice = answer && typeof answer.choice === 'string' ? answer.choice : '';
    if (!choice || !Object.prototype.hasOwnProperty.call(built.criteria, choice)) {
      failStep(
        report,
        makeStep({
          step: index + 1,
          action: choice || null,
          description: null,
          jevMs,
          response,
          error: unknownActionError(choice, built.criteria),
        }),
      );
      return;
    }

    const description = built.criteria[choice];
    if (choice === 'stop') {
      failStep(report, makeStep({ step: index + 1, action: choice, description, jevMs,
        response, error: 'Stopped without submitting the form.' }));
      return;
    }
    if (choice === 'done') {
      report.steps.push(
        makeStep({
          step: index + 1,
          action: 'done',
          description,
          jevMs,
          response,
          error: null,
        }),
      );
      report.status = 'done';
      report.error = null;
      const count = report.steps.length;
      report.summary = `Agent reported completion in ${count} step${count === 1 ? '' : 's'}.`;
      return;
    }

    try {
      const spec = built.actions.get(choice);
      const element = await locatorFor(page, spec).elementHandle();
      if (expected && !await element.evaluate((el, prior) => el === prior, expected.handle)) {
        throw new Error('The pending form control changed.');
      }
      if (pending && !await element.evaluate((el, form) =>
        ('form' in el ? el.form : el.closest('form')) === form, pending.form)) {
        throw new Error('The pending action changed forms.');
      }
      if (spec.type === 'click') {
        const repair = await checkSubmit(page, element, options.data, built.actions, fills);
        if (repair) {
          const { name, key } = repair.action;
          const reason = `Submit blocked: ${name} does not match --data ${key}.`;
          const form = await element.evaluateHandle(el => el.form);
          pending = { submit: { action: spec, handle: element }, form, repair };
          const step = makeStep({ step: index + 1, action: choice, description, jevMs,
            response, error: null });
          report.steps.push({ ...step, blocked: true, reason });
          history.push({ step: index + 1, action: choice, description: reason, blocked: true });
          continue;
        }
        if (create) await create.arm(element);
        await clickAndObserve(page, element, built.text);
        pending = null;
      } else if (spec.type === 'fill' && typeof spec.value === 'string') {
        await element.fill(spec.value);
        fills.push({ handle: element, key: spec.key, repair: Boolean(pending?.repair) });
        if (pending) pending.repair = null;
        await waitForSettle(page, built.text);
      } else {
        throw new Error('Unsupported form action.');
      }
    } catch (error) {
      failStep(
        report,
        makeStep({
          step: index + 1,
          action: choice,
          description,
          jevMs,
          response,
          error: cleanMessage(error),
        }),
      );
      return;
    }

    report.steps.push(
      makeStep({
        step: index + 1,
        action: choice,
        description,
        jevMs,
        response,
        error: null,
      }),
    );
    history.push({ step: index + 1, action: choice, description });
    if (create?.stopped()) return;
  }

  report.status = 'max-steps';
  report.error = `Stopped after ${options.maxSteps} steps without reaching the goal.`;
  report.summary = report.error;
}

async function flow(options = {}) {
  const settings = normalizeFlowOptions(options);
  if (!settings.submit && !settings.client && !readApiKey()) {
    if (settings.verifyCreate) {
      const report = emptyReport(settings, 'needs_human_review', SKIPPED_SUMMARY);
      return { report, exitCode: 2 };
    }
    return { report: emptyReport(settings, 'skipped', SKIPPED_SUMMARY), exitCode: 0 };
  }

  const report = emptyReport(settings, 'failed', '');
  const started = Date.now();
  const create = settings.verifyCreate && await prepareCreate(settings, report);
  if (settings.verifyCreate && !create) {
    report.wall_ms = Date.now() - started;
    return { report, exitCode: exitCodeFor(report.status) };
  }
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const page = await browser.newPage(create ? { serviceWorkers: 'block' } : {});
    if (create) await create.install(page);
    page.setDefaultTimeout(ACTION_TIMEOUT_MS);
    await page.goto(settings.url, { waitUntil: 'domcontentloaded', timeout: GOTO_TIMEOUT_MS });
    if (settings.submit) await submitForm(page, settings, create);
    else await runSteps(page, settings.client || createClient('qai flow'), settings, report, create);
  } catch (error) {
    report.status = 'failed';
    report.error = !settings.submit || error instanceof VerificationInputError
      ? cleanMessage(error) : 'Could not submit the requested form. Check Chromium and the page.';
    report.summary = report.error;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (create) await create.finish();
    report.wall_ms = Date.now() - started;
    report.step_count = report.steps.length;
    report.usage = sumUsage(report.steps);
    report.model = lastModel(report.steps);
  }

  if (!report.summary) report.summary = report.error || 'Flow failed.';
  return { report, exitCode: exitCodeFor(report.status) };
}

function formatUsage(usage) {
  if (!usage) return '';
  return Object.entries(usage)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
}

function formatStep(step) {
  const parts = [`${String(step.step).padStart(2, ' ')}  ${step.action || '(no action)'}`];
  if (step.description) parts.push(step.description);
  if (step.blocked) parts.push(step.reason);
  parts.push(`jev ${step.jev_ms}ms`);
  if (step.model) parts.push(`model ${step.model}`);
  if (typeof step.confidence === 'number') parts.push(`conf ${step.confidence}`);
  const usage = formatUsage(step.usage);
  if (usage) parts.push(usage);
  if (step.error) parts.push(`error: ${step.error}`);
  return `  ${parts.join('  ')}`;
}

function formatHuman(report) {
  if (report.verification && !report.goal) {
    return `qai flow: ${STATUS_LABELS[report.status]}\n${report.summary}`;
  }
  const lines = [];
  lines.push(`qai flow — ${STATUS_LABELS[report.status] || report.status}`);
  lines.push('');
  lines.push(report.summary);
  lines.push('');
  lines.push(`URL       ${report.url}`);
  lines.push(`Goal      ${report.goal}`);
  lines.push(`Data      ${report.data_keys.length ? report.data_keys.join(', ') : '(none)'}`);
  if (report.steps.length) {
    lines.push('');
    lines.push('STEPS');
    for (const step of report.steps) lines.push(formatStep(step));
  }
  lines.push('');
  lines.push('SUMMARY');
  lines.push(`  Steps     ${report.step_count}`);
  lines.push(`  Wall      ${report.wall_ms == null ? 'n/a' : `${report.wall_ms}ms`}`);
  const usage = formatUsage(report.usage);
  if (usage) lines.push(`  Usage     ${usage}`);
  if (report.model) lines.push(`  Model     ${report.model}`);
  lines.push('');
  lines.push(`VERDICT  ${STATUS_LABELS[report.status] || report.status}`);
  return lines.join('\n');
}

async function runFlow() {
  const options = parseFlowArgs(process.argv);
  if (!options.json && !options.submit) console.error('qai flow: running goal...');
  const result = await flow(options);
  if (options.json) {
    const { command, status, summary, verification, wall_ms } = result.report;
    const output = options.submit
      ? { command, status, summary, verification, wall_ms } : result.report;
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatHuman(result.report)}\n`);
  }
  process.exitCode = result.exitCode;
}

module.exports = {
  DEFAULT_MAX_STEPS,
  MAX_STEPS_LIMIT,
  actionsFromSnapshot,
  flow,
  formatHuman,
  parseFlowArgs,
  pickUsage,
  runFlow,
  sumUsage,
};
