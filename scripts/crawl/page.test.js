const test = require('node:test');
const assert = require('node:assert/strict');
const { toPage } = require('../../dist/crawl/page');
const [recorded] = require('./fixtures/example-batch.json').data;

const url = 'https://preview.test/';
const icon = '<svg><title>Cart</title></svg>';

test('resolve relative links against the first document base, relative to the final URL', () => {
  const rawHtml = `<template><base href="/ignored/"></template>
    <base target="_blank"><base href="../sale/"><base href="/wrong/">`;
  const page = toPage(url, {
    rawHtml,
    metadata: { url: url + 'store/account/settings' },
    links: ['checkout', 'checkout#again', '/terms', 'https://other.test/faq'],
  });
  assert.equal(page.finalUrl, url + 'store/account/settings');
  assert.deepEqual(page.links, [
    url + 'store/sale/checkout',
    url + 'terms',
    'https://other.test/faq',
  ]);
});

test('a cross-origin document base must keep relative URLs external', () => {
  const page = toPage(url, {
    html: '<base href="https://outside.test/docs/">',
    links: ['guide', '/support'],
  });
  assert.deepEqual(page.links, ['https://outside.test/docs/guide', 'https://outside.test/support']);
});

test('checkout keeps the selected plan and deduplicates only fragment changes', () => {
  const page = toPage(url, {
    rawHtml: '<base href="/sale/">',
    links: ['checkout?plan=starter#pay', 'checkout?plan=team#pay', 'checkout?plan=team#review'],
  });
  assert.deepEqual(page.links, [
    url + 'sale/checkout?plan=starter',
    url + 'sale/checkout?plan=team',
  ]);
});

test('raw document title excludes SVG labels and wins over cleaned HTML and metadata', () => {
  const page = toPage(url, {
    rawHtml: `<html><head><title>Shop &amp; Pay</title></head><body>${icon}</body></html>`,
    html: '<title>Cleaned</title>',
    metadata: { title: 'Fallback' },
  });
  assert.equal(page.title, 'Shop & Pay');
});

test('an icon alone cannot supply a missing page title', () => {
  assert.equal(toPage(url, { rawHtml: `<html><body>${icon}</body></html>` }).title, '');
});

test('canonical requires a whole ASCII whitespace-separated rel token and nonempty href', () => {
  const canonical = (rel, href = '/') =>
    toPage(url, { rawHtml: `<link rel="${rel}" href="${href}">` }).hasCanonical;
  assert.equal(canonical('alternate\tCANONICAL\nnext'), true);
  assert.equal(canonical('canonical', ' '), false);
  for (const rel of [
    'not-canonical',
    'canonical-preview',
    'alternate,canonical',
    'x&nbsp;canonical',
  ]) {
    assert.equal(canonical(rel), false, rel);
  }
});

test('templates and fallback markup do not change the document language or heading count', () => {
  const rawHtml = `<html lang="en"><body>
    <template><template><h1>Card</h1></template><html><h1>Sample</h1></html></template>
    <noscript><h1>Enable JavaScript</h1></noscript>
    <iframe><h1>Embedded preview</h1></iframe>
    <main><h1>Shop</h1></main></body></html>`;
  const page = toPage(url, { rawHtml });
  assert.equal(page.h1Count, 1);
  assert.equal(page.hasLang, true);
});

test('raw HTML without a document language cannot borrow one from content or metadata', () => {
  const page = toPage(url, {
    rawHtml:
      '<html><body><p lang="en">Hello</p><template><html lang="en"></html></template></body></html>',
    metadata: { language: 'en' },
  });
  assert.equal(page.hasLang, false);
});

test('cleaned Firecrawl HTML can omit the head and root language', () => {
  const { html, metadata } = recorded;
  const cleaned = html.replace('<html lang="en">', '<html>').replace('<body>', `<body>${icon}`);
  const page = toPage(url, { html: cleaned, metadata: { ...metadata, description: 'Example' } });
  assert.equal(page.title, 'Example Domain');
  assert.equal(page.description, 'Example');
  assert.equal(page.hasLang, true);
  assert.equal(page.h1Count, 0);
  assert.equal(page.hasCanonical, false);
});

test('an explicitly blank language in cleaned HTML still triggers the missing lang check', () => {
  const page = toPage(url, { html: '<html lang="  "></html>', metadata: { language: 'en' } });
  assert.equal(page.hasLang, false);
});
