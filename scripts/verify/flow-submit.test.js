const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const test = require('node:test');
const { flow } = require('../../src/flow');

// The server is the witness. Neither the model's choice nor a success message
// establishes what Chromium actually sent, or how many times it sent it.
async function exercise(t, { fields, choices, data = { card: 'Pack' }, extra = '', status = 200 }) {
  const posts = [];
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'text/html');
    if (req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      posts.push(body);
      res.statusCode = status;
      return res.end('<p role="status">' + (status === 200 ? 'Saved' : 'Rejected') + '</p>');
    }
    res.end(`<form id="save" method="post">${fields}<button>Save card</button></form>${extra}`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const offered = [];
  const client = {
    async systemOne({ questions }) {
      const keys = Object.keys(questions.next.criteria);
      const next = choices[offered.length];
      offered.push(keys);
      const choice = keys.find(key => key.startsWith(next)) || 'done';
      return { answers: { next: { choice } } };
    },
  };
  const result = await flow({ url: `http://127.0.0.1:${server.address().port}/`,
    goal: 'Save a card named Pack', data, client, maxSteps: 5 });
  return { ...result, posts, offered };
}

const title = '<input aria-label="Card title" name="card">';

test('a key without a fill cannot submit an empty card or claim success', async t => {
  const run = await exercise(t, { fields: title, choices: ['click', 'done'] });
  assert.deepEqual(run.posts, []);
  assert.equal(run.exitCode, 1);
  assert.equal(run.report.status, 'failed');
});

test('after an early Save, a correction and a fresh Save send exactly one card', async t => {
  const run = await exercise(t, { fields: title, choices: ['click', 'fill', 'click', 'done'] });
  assert.deepEqual(run.posts, ['card=Pack']);
  assert.equal(run.exitCode, 0, run.report.summary);
  assert.equal(run.report.steps[0].blocked, true);
  assert.equal(run.offered[1].includes('done'), false);
  assert.equal(run.offered[2].includes('done'), false);
});

test('a field reset by the app after a fill blocks the actual submit', async t => {
  const run = await exercise(t, {
    fields: '<input aria-label="Card title" name="card" oninput="this.value=\'Wrong\'">',
    choices: ['fill', 'click', 'done'],
  });
  assert.deepEqual(run.posts, []);
  assert.equal(run.exitCode, 1);
});

test('a form-associated field outside the form cannot escape the data check', async t => {
  const run = await exercise(t, { fields: '', extra: '<input form="save" aria-label="List" name="list">',
    choices: ['click', 'done'] });
  assert.deepEqual(run.posts, []);
  assert.match(run.report.error, /no --data key matches/);
});

test('a correct prefill passes even if another form has an empty field of the same name', async t => {
  const run = await exercise(t, {
    fields: '<input aria-label="Card title" name="card" value="Pack">',
    extra: `<form>${title}</form>`, choices: ['click', 'done'],
  });
  assert.equal(run.exitCode, 0, run.report.summary);
  assert.deepEqual(run.posts, ['card=Pack']);
});

test('an agent cannot declare success after the server rejects the write', async t => {
  const run = await exercise(t, {
    fields: '<input aria-label="Card title" name="card" value="Pack">',
    choices: ['click', 'done'], status: 422,
  });
  assert.deepEqual(run.posts, ['card=Pack']);
  assert.equal(run.exitCode, 1, run.report.summary);
  assert.match(run.report.error, /HTTP 422/);
  assert.equal(run.offered.length, 1);
});

const phone = '<input aria-label="Phone" name="phone" oninput="this.value = ' +
  'this.value.replace(/^(\\d{3})(\\d{3})(\\d{4})$/, \'($1) $2-$3\')">';

test('a value the app reformats after a fill still submits', async t => {
  const run = await exercise(t, {
    fields: phone + '<input aria-label="Email" name="email" onblur="this.value=this.value.toLowerCase()">',
    data: { phone: '5551234567', email: 'Me@Example.com' },
    choices: ['fill_e1', 'fill_e2', 'click', 'done'],
  });
  assert.equal(run.exitCode, 0, run.report.summary);
  assert.deepEqual(run.posts, ['phone=%28555%29+123-4567&email=me%40example.com']);
});

test('a prefill that differs only in format is still corrected first', async t => {
  const run = await exercise(t, {
    fields: '<input aria-label="Card title" name="card" value="pack">',
    choices: ['click', 'fill', 'click', 'done'],
  });
  assert.equal(run.report.steps[0].blocked, true);
  assert.deepEqual(run.posts, ['card=Pack']);
});

test('a value the app keeps replacing stops after one refill', async t => {
  const cases = [['Pack', 'Wrong'], ['1.5', '15'], ['-5', '5']];
  await Promise.all(cases.map(async ([value, replaced]) => {
    const run = await exercise(t, {
      fields: `<input aria-label="Card title" name="card" oninput="this.value='${replaced}'">`,
      data: { card: value }, choices: ['fill', 'click', 'fill', 'click', 'done'],
    });
    assert.deepEqual(run.posts, []);
    assert.equal(run.exitCode, 1);
    assert.match(run.report.error, /changed the value/);
  }));
});

test('the more specific data key wins for a field that matches two', async t => {
  const run = await exercise(t, {
    fields: '<input aria-label="Email" name="a"><input aria-label="Confirm email" name="b">',
    data: { email: 'one', 'confirm-email': 'two' },
    choices: ['fill_e1_email', 'fill_e2_confirm-email', 'click', 'done'],
  });
  assert.equal(run.exitCode, 0, run.report.summary);
  assert.deepEqual(run.posts, ['a=one&b=two']);
});

test('two unrelated matching keys need an explicit fill', async t => {
  const fields = '<input aria-label="Email address" name="a">';
  const data = { email: 'one', address: 'two' };
  const filled = await exercise(t, { fields, data, choices: ['fill_e1_email', 'click', 'done'] });
  assert.deepEqual(filled.posts, ['a=one']);
  const guess = await exercise(t, { fields, data, choices: ['click', 'done'] });
  assert.deepEqual(guess.posts, []);
  assert.match(guess.report.error, /ambiguous data/);
});

test('an unnamed optional field does not block the submit', async t => {
  const run = await exercise(t, { fields: title + '<input name="note">',
    choices: ['fill', 'click', 'done'] });
  assert.equal(run.exitCode, 0, run.report.summary);
  assert.deepEqual(run.posts, ['card=Pack&note=']);
});
