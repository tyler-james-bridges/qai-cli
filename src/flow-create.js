const { isDeepStrictEqual } = require('node:util');
const { VerificationInputError } = require('./verify/errors');

function validateCreate(url, path, data) {
  if (typeof path !== 'string' || !/^\/(?!\/)[a-zA-Z0-9._~/-]*$/.test(path) ||
      !URL.canParse(url) || new URL(path, url).pathname !== path ||
      new URL(url).username || new URL(url).password) {
    throw new VerificationInputError('Use --verify-create with a plain same-origin path.');
  }
  if (!Object.keys(data).length || Object.values(data).some(value => !value.trim())) {
    throw new VerificationInputError('--verify-create requires nonempty --data values.');
  }
}

// Fetch outside the browser: no cookies, page scripts, service worker or agent-supplied URL.
// Keep record contents in memory only. Invalid or partial reads are never an empty collection.
async function readCollection(url) {
  try {
    const response = await fetch(url, { redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
    const type = response.headers.get('content-type') || '';
    if (response.status !== 200 || response.headers.has('content-range') ||
        response.headers.has('link') || !/^application\/json(?:\s*;|$)/i.test(type)) {
      await response.body?.cancel();
      return null;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 1024 * 1024) return null;
      chunks.push(chunk);
    }
    const rows = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (!Array.isArray(rows)) return null;
    const records = new Map();
    for (const row of rows) {
      const id = row?.id;
      if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) return null;
      if (records.has(String(id))) return null;
      records.set(String(id), row);
    }
    return records;
  } catch {
    return null;
  }
}

function result(report, status, outcome, summary) {
  report.verification.outcome = outcome;
  report.status = status;
  report.summary = summary;
  report.error = status === 'verified' ? null : summary;
}

async function submitForm(page, { url, submit, data }, create) {
  if (new URL(page.url()).origin !== new URL(url).origin) {
    throw new VerificationInputError('The form left the requested origin.');
  }
  const buttons = page.getByRole('button', { name: submit, exact: true });
  if (await buttons.count() !== 1) {
    throw new VerificationInputError('Expected exactly one button with the requested name.');
  }
  const button = await buttons.elementHandle();
  const form = await button.evaluateHandle(el =>
    el.matches('button,input') && el.type === 'submit' ? el.form : null);
  if (!form.asElement() || !await button.isEnabled() || !await button.isVisible()) {
    throw new VerificationInputError('Expected an enabled, visible form submit button.');
  }
  for (const [name, value] of Object.entries(data)) {
    const field = await form.evaluateHandle((owner, key) => {
      const matches = Array.from(owner.elements).filter(el => el.name === key);
      return matches.length === 1 ? matches[0] : null;
    }, name);
    if (!field.asElement() || !await field.isVisible() || !await field.isEditable() ||
        !await field.evaluate(el => el.matches('textarea,input') &&
          ['textarea', 'text', 'search', 'email', 'tel', 'url'].includes(el.type))) {
      throw new VerificationInputError(`Expected one editable text field named ${name}.`);
    }
    await field.fill(value);
  }
  await button.focus();
  const ready = await buttons.evaluate((el, { button, form, data }) =>
    el === button && el.matches(':focus') && el.form === form && el.type === 'submit' &&
    Object.entries(data).every(([name, value]) => {
      const fields = Array.from(form.elements).filter(field => field.name === name);
      return fields.length === 1 && fields[0].value === value;
    }), { button, form, data });
  if (!ready) throw new VerificationInputError('The form changed before submission.');
  await create.arm(button);
  await button.press('Enter');
}

// The test scope is a single create in an isolated collection. A second write,
// a different form payload or a background mutation is outside that contract.
async function prepareCreate({ url, verifyCreate, data, submit }, report) {
  const endpoint = new URL(verifyCreate, url);
  const keys = Object.keys(data);
  function agrees(key, value) {
    if (submit && typeof value === 'string') value = value.replace(/\r\n/g, '\n');
    return value === data[key];
  }
  function matches(records) {
    return [...records.values()].filter(row =>
      keys.every(key => Object.hasOwn(row, key) && agrees(key, row[key])));
  }
  const evidence = {
    path: verifyCreate, matchesBefore: null, matchesAfter: null, postStatus: null,
  };
  report.verification = evidence;
  const review = (reason, text) => result(report, 'needs_human_review', reason, text);
  const fail = (reason, text) => result(report, 'failed', reason, text);
  const before = await readCollection(endpoint);
  if (!before) return review('unavailable', 'Cannot read the starting records. No form submitted.');
  evidence.matchesBefore = matches(before).length;
  if (evidence.matchesBefore) {
    return review('existing', 'Matching data already exists. No form submitted.');
  }

  let attempted = false;
  let blocked = false;
  let target;
  async function arm(element) {
    const form = await element.evaluate(el => {
      if (!el.form || !['submit', 'image'].includes(el.type)) return null;
      return {
        action: el.hasAttribute('formaction') ? el.formAction : el.form.action,
        method: el.hasAttribute('formmethod') ? el.formMethod : el.form.method,
        target: el.hasAttribute('formtarget') ? el.formTarget : el.form.target,
      };
    });
    if (!form && !submit) return;
    if (!form || form.method !== 'post' || new URL(form.action).origin !== endpoint.origin ||
        !['', '_self'].includes(form.target)) {
      throw new VerificationInputError('Verified creates require a same-origin POST in this tab.');
    }
    target = form.action.split('#')[0];
  }
  async function install(page) {
    await page.context().route('**/*', async route => {
      const request = route.request();
      if (submit && new URL(request.url()).origin !== endpoint.origin) {
        if (request.isNavigationRequest() || request.method() !== 'GET') blocked = true;
        return route.abort();
      }
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      const fields = new URLSearchParams(request.postData() || '');
      const valid = request.url() === target && request.method() === 'POST' &&
        request.isNavigationRequest() &&
        request.frame() === page.mainFrame() && new URL(request.url()).origin === endpoint.origin &&
        request.headers()['content-type']?.split(';')[0] === 'application/x-www-form-urlencoded' &&
        (!submit || fields.size === keys.length) &&
        keys.every(key => fields.getAll(key).length === 1 && agrees(key, fields.get(key)));
      if (blocked || attempted || !valid) {
        blocked = true;
        return route.abort();
      }
      attempted = true;
      try {
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 5000 });
        evidence.postStatus = response.status();
        if (submit && response.status() >= 300 && response.status() < 400) {
          const location = response.headers().location;
          if (![302, 303].includes(response.status()) || !location ||
              new URL(location, request.url()).origin !== endpoint.origin) {
            blocked = true;
            return route.abort();
          }
          // Playwright routes intercept only the first request in a redirect chain.
          return await route.fulfill({ status: 204 });
        }
        if ([307, 308].includes(response.status())) return route.abort();
        await route.fulfill({ response });
      } catch {
        blocked = true;
        await route.abort().catch(() => {});
      }
    });
  }

  async function finish() {
    if (!attempted) {
      if (blocked) return fail('blocked', 'Blocked a write outside the requested form data.');
      if (!report.error) return fail('no_submit', 'No form POST observed.');
      evidence.outcome = 'no_submit';
      return;
    }
    const after = await readCollection(endpoint);
    if (!after) return review('unavailable', 'Cannot confirm the write. Do not resubmit.');
    const found = matches(after);
    evidence.matchesAfter = found.length;
    if (found.length > 1) {
      return fail('duplicate', `${found.length} matching records. Do not resubmit.`);
    }
    const accepted = [200, 201, 204, 303].includes(evidence.postStatus) ||
      (submit && evidence.postStatus === 302);
    if (blocked || report.error || !accepted) {
      const count = found.length === 1 ? 'One matching record' : 'No matching record';
      return review('uncertain', `POST outcome uncertain. ${count} found. Do not resubmit.`);
    }
    if (after.size > before.size + 1 ||
        [...before].some(([id, row]) => !isDeepStrictEqual(after.get(id), row))) {
      return review('conflict', 'Other records changed during the save. Do not resubmit.');
    }
    if (after.size === before.size) {
      return fail('missing', 'POST accepted, but no matching record was found.');
    }
    if (!found.length) {
      const added = [...after.values()].find(row => !before.has(String(row.id)));
      evidence.mismatchedFields = keys.filter(key => !agrees(key, added[key]));
      const names = evidence.mismatchedFields.join(', ');
      return fail('mismatch', `Saved fields differ: ${names}. Do not resubmit.`);
    }
    result(report, 'verified', 'created', 'Verified one new matching record.');
  }
  return { install, arm, finish, stopped: () => attempted || blocked || Boolean(target) };
}

module.exports = { prepareCreate, submitForm, validateCreate };
