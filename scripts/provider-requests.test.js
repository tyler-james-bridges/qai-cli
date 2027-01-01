'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createProvider } = require('../src/providers');

test('each provider sends screenshots with a scan and only text with a review', async (t) => {
  const image = Buffer.from('png').toString('base64');
  const label = '[Screenshot: mobile - 375x667]';
  const reply = JSON.stringify({ bugs: [], issues: [] });
  const capture = {
    pageUrl: 'u',
    pageTitle: 't',
    consoleErrors: [],
    networkErrors: [],
    screenshots: [{ viewport: 'mobile', width: 375, height: 667, buffer: Buffer.from('png') }],
  };
  let sent;
  const record = (response) => async (request) => {
    sent = JSON.stringify(request);
    return response;
  };
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    sent = body;
    return { ok: true, json: async () => ({ response: reply }) };
  });

  const anthropic = createProvider('anthropic', 'k');
  anthropic.client = { messages: { create: record({ content: [{ type: 'text', text: reply }] }) } };
  const openai = createProvider('openai', 'k');
  const completion = { choices: [{ message: { content: reply } }] };
  openai.client = { chat: { completions: { create: record(completion) } } };
  const gemini = createProvider('gemini', 'k');
  const generated = { response: { text: () => reply } };
  gemini.genAI = { getGenerativeModel: () => ({ generateContent: record(generated) }) };

  for (const provider of [anthropic, openai, gemini, createProvider('ollama')]) {
    const name = provider.constructor.name;
    assert.deepEqual((await provider.analyze(capture)).bugs, [], name);
    assert.ok(sent.includes(image) && sent.includes(label), name);
    assert.deepEqual((await provider.reviewCode('the-diff', {})).issues, [], name);
    assert.ok(sent.includes('the-diff') && !sent.includes(image), name);
  }
});

test('requests leave room for thinking and use parameters current models accept', async () => {
  const sent = {};
  const openai = createProvider('openai', 'k');
  const create = async (request) => {
    sent.openai = request;
    return { choices: [{ message: { content: '{"issues":[]}' } }] };
  };
  openai.client = { chat: { completions: { create } } };
  await openai.reviewCode('diff', {});
  assert.equal(sent.openai.max_completion_tokens, 16000);
  assert.equal('max_tokens' in sent.openai, false);

  const anthropic = createProvider('anthropic', 'k');
  const thinking = { type: 'thinking', thinking: '' };
  const text = { type: 'text', text: '{"issues":[]}' };
  let reply = { stop_reason: 'end_turn', content: [thinking, text] };
  anthropic.client = { messages: { create: async () => reply } };
  assert.deepEqual((await anthropic.reviewCode('diff', {})).issues, []);
  reply = { stop_reason: 'refusal', content: [] };
  await assert.rejects(anthropic.reviewCode('diff', {}), /declined this request/);
});
