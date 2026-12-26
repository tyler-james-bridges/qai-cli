const assert = require('node:assert/strict');
const test = require('node:test');
const { redactString } = require('../../src/verify/redact');

const MASK = '[REDACTED]';

test('masks secret JSON fields and keeps the text valid JSON', () => {
  const input = {
    user: 'ada',
    password: 'hunter2, "quoted" \\ and spaced',
    api_key: 'abc',
    accessToken: 'def\\',
    Authorization: 'Bearer ghi',
    pin: { secret: 12345 },
    tokens: ['jkl', 'mno'],
    credentials: { user: 'svc', pass: 'pqr', extra: { hint: 'stu' } },
    note: 'kept',
  };
  const expected = {
    user: 'ada',
    password: MASK,
    api_key: MASK,
    accessToken: MASK,
    Authorization: MASK,
    pin: { secret: MASK },
    tokens: MASK,
    credentials: MASK,
    note: 'kept',
  };
  for (const indent of [0, 2]) {
    assert.deepEqual(JSON.parse(redactString(JSON.stringify(input, null, indent))), expected);
  }

  const pick = ({ user, password, Authorization, pin, note }) => ({
    user,
    password,
    Authorization,
    pin,
    note,
  });
  const escaped = redactString(JSON.stringify({ body: JSON.stringify(pick(input)), after: 1 }));
  assert.deepEqual(JSON.parse(JSON.parse(escaped).body), pick(expected));
});

test('masks a JSON secret inside prose and in text that was cut off', () => {
  assert.equal(
    redactString('Sent {"password":"hunter2","api_key": "abc"} and got 200.'),
    `Sent {"password":"${MASK}","api_key": "${MASK}"} and got 200.`,
  );
  assert.doesNotMatch(redactString('{"password": "hunter2 and mo'), /hunter2|and mo/);
});

test('leaves ordinary JSON byte for byte unchanged', () => {
  const samples = [
    { max_tokens: 4096, tokens: { input: 12, output: 30 }, secretsFound: 0 },
    { hasPassword: true, token: null, count: -1.5e3, author: 'ada', key: 'status' },
    { message: 'a "token" was mentioned' },
    { a: [1, { b: [] }], url: 'https://example.test/?q=1', text: 'line\nbreak \\ "q"' },
  ];
  for (const sample of samples) {
    for (const indent of [0, 2]) {
      const text = JSON.stringify(sample, null, indent);
      assert.equal(redactString(text), text);
    }
  }
});

test('handles long hostile text without slow backtracking', () => {
  const started = Date.now();
  redactString('"token":[' + '[a]'.repeat(50000));
  redactString('"token":"' + '\\'.repeat(100001));
  redactString('\\"token\\":\\"' + '\\\\'.repeat(50000));
  assert.ok(Date.now() - started < 2000);
});
