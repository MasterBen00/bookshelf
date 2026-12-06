import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../worker/index.mjs';

async function environment() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('../migrations/0001_catalog.sql', import.meta.url), 'utf8'));
  const insert = sqlite.prepare(`INSERT INTO books
    (id, title, author, language, source, source_url, rights, upstream, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insert.run('bn-98', 'গীতাঞ্জলি (১৯১৩)', 'রবীন্দ্রনাথ ঠাকুর', 'bn', 'wikisource',
    'https://bn.wikisource.org/wiki/গীতাঞ্জলি', 'https://creativecommons.org/licenses/by-sa/4.0/',
    'গীতাঞ্জলি_(১৯১৩)', 1);
  for (let id = 1; id <= 25; id++) {
    insert.run(`g-${id}`, `Book ${id}`, 'Austen, Jane', 'en', 'gutenberg',
      `https://www.gutenberg.org/ebooks/${id}`, 'https://www.gutenberg.org/policy/license.html',
      `/ebooks/${id}.epub3.images`, id + 1);
  }
  return {
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return {
          bind(...args) {
            return {
              async all() { return { results: statement.all(...args) }; },
              async first() { return statement.get(...args) ?? null; },
            };
          },
        };
      },
    },
    ASSETS: { fetch: () => new Response('PK\x03\x04ZIP bytes', { headers: { 'content-type': 'application/epub+zip' } }) },
  };
}

async function api(path, env) {
  return worker.fetch(new Request('https://bookshelf.test' + path), env ?? await environment());
}

test('finds Bengali title and author prefixes with native Bengali vowel signs', async () => {
  for (const query of ['গীতাঞ্জ', 'রবীন্দ্রনাথ ঠাকুর']) {
    const response = await api('/api/books?source=wikisource&language=bn&q=' + encodeURIComponent(query));
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(result.books.map(({ id }) => id), ['bn-98']);
  }
});

test('filters and pages catalog results without silently dropping later books', async () => {
  const response = await api('/api/books?source=gutenberg&language=en&page=2&q=Jane%20Austen');
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.books.map(({ id }) => id), ['g-25']);
  assert.equal(result.total, 25);
  assert.equal(result.hasMore, false);
  assert.equal(result.page, 2);
});

test('distinguishes browsing from a search that contains only punctuation or marks', async () => {
  const env = await environment();
  for (const query of ['?!', '\u200d', '\u0301']) {
    const response = await api('/api/books?q=' + encodeURIComponent(query), env);
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(result.books, []);
    assert.equal(result.total, 0);
    assert.equal(result.hasMore, false);
  }
  const browsing = await api('/api/books?q=%20%20', env);
  assert.equal((await browsing.json()).total, 26);
});

test('rejects invalid IDs before consulting provider URLs', async () => {
  const response = await api('/api/download?id=https://unrelated.test/book.epub');
  assert.equal(response.status, 400);
});

test('switches from an invalid upstream Web page to a local EPUB edition', async () => {
  const env = await environment();
  env.fetch = async () => new Response('<html>no export</html>', { headers: { 'content-type': 'text/html' } });
  const response = await api('/api/download?id=bn-98', env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/epub+zip');
  assert.equal(await response.text(), 'PK\x03\x04ZIP bytes');
});

test('retries approved Gutenberg locations and streams the available EPUB', async () => {
  const env = await environment();
  env.ASSETS.fetch = () => new Response(null, { status: 404 });
  env.fetch = async (url) => new URL(url).hostname === 'gutenberg.pglaf.org'
    ? new Response('PK\x03\x04EPUB content', { headers: { 'content-type': 'application/epub+zip' } })
    : new Response(null, { status: 503 });
  const response = await api('/api/download?id=g-1', env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'PK\x03\x04EPUB content');
});

test('serves a bundled Project Gutenberg edition before contacting its provider', async () => {
  const env = await environment();
  env.fetch = async () => new Response('PK\x03\x04Remote bytes', { headers: { 'content-type': 'application/epub+zip' } });
  const response = await api('/api/download?id=g-1', env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'PK\x03\x04ZIP bytes');
});

test('refuses redirects to hosts outside the provider and allows the reader to retry', async () => {
  const env = await environment();
  env.ASSETS.fetch = () => new Response(null, { status: 404 });
  env.fetch = async (url) => new URL(url).hostname === 'unrelated.test'
    ? new Response('PK\x03\x04Wrong site', { headers: { 'content-type': 'application/epub+zip' } })
    : Response.redirect('https://unrelated.test/file.epub');
  const response = await api('/api/download?id=g-1', env);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '30');
});
