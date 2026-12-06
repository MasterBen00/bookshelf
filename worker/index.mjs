const pageSize = 24;
const bookId = /^(?:g|bn)-[1-9]\d{0,8}$/;
const gutenbergHosts = ['www.gutenberg.org', 'gutenberg.pglaf.org'];
const wikiExportHost = 'ws-export.wmcloud.org';
const epubMime = 'application/epub+zip';

function jsonError(message, status, headers) {
  return Response.json({ error: message }, { status, headers });
}

function filters(language, source, table = '') {
  const params = [];
  const conditions = [];
  if (language === 'other') conditions.push(`${table}language NOT IN ('bn', 'en')`);
  if (language === 'bn' || language === 'en') {
    conditions.push(`${table}language = ?`);
    params.push(language);
  }
  if (source === 'gutenberg' || source === 'wikisource') {
    conditions.push(`${table}source = ?`);
    params.push(source);
  }
  return { conditions, params };
}

function publicBook(row) {
  const { id, title, author, language, source, source_url, rights, cover, description, subjects } = row;
  return {
    id, title, author, language, source, sourceUrl: source_url, rights,
    ...(cover && { cover }),
    ...(description && { description }),
    ...(subjects && { subjects: JSON.parse(subjects) }),
  };
}

async function search(url, db) {
  const input = url.searchParams.get('q')?.trim() ?? '';
  const query = input.normalize('NFC').replace(/[\u200c\u200d]/g, '').slice(0, 128);
  const terms = (query.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])
    .filter((term) => /[\p{L}\p{N}]/u.test(term)).slice(0, 12);
  const page = Math.max(1, Math.min(100000, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1));
  if (input && !terms.length) return Response.json({ books: [], page, hasMore: false, total: 0 });
  const language = url.searchParams.get('language');
  const source = url.searchParams.get('source');
  const { conditions, params } = filters(language, source, 'books.');
  const activeSearch = terms.length > 0;
  if (activeSearch) {
    conditions.unshift('books_search MATCH ?');
    params.unshift(terms.map((term) => `"${term}"*`).join(' AND '));
  }
  const from = activeSearch ? 'books_search JOIN books ON books.rowid = books_search.rowid' : 'books';
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const offset = (page - 1) * pageSize;
  const order = activeSearch ? 'bm25(books_search, 3.0, 1.0), ' : '';
  const list = db.prepare(`SELECT books.* FROM ${from} ${where}
    ORDER BY ${order}books.sort_order, books.id LIMIT ? OFFSET ?`).bind(...params, pageSize, offset);
  const selected = filters(language, source);
  const countWhere = selected.conditions.length ? 'WHERE ' + selected.conditions.join(' AND ') : '';
  const count = activeSearch
    ? db.prepare(`SELECT COUNT(*) AS total FROM ${from} ${where}`).bind(...params)
    : db.prepare(`SELECT COALESCE(SUM(total), 0) AS total FROM catalog_counts ${countWhere}`).bind(...selected.params);
  const [entries, totals, status] = await Promise.all([
    list.all(),
    count.first(),
    db.prepare('SELECT source FROM catalog_status').bind().all(),
  ]);
  const total = totals?.total ?? 0;
  const synced = new Set(status.results.map((row) => row.source));
  const limited = source === 'gutenberg' || source === 'wikisource' ? !synced.has(source) : synced.size < 2;
  return Response.json({
    books: entries.results.map(publicBook),
    page,
    hasMore: offset + pageSize < total,
    total,
    ...(limited && { limited: true }),
  });
}

function gutenbergLocations(id, path) {
  const number = id.slice(2);
  if (!new RegExp(`^/cache/epub/${number}/pg${number}(?:-images)?(?:-3)?\\.epub$`).test(path)) {
    if (!new RegExp(`^/ebooks/${number}\\.epub(?:3)?(?:\\.images|\\.noimages)?$`).test(path)) return [];
  }
  const canonicalPath = path.startsWith('/ebooks/')
    ? `/cache/epub/${number}/pg${number}${path.endsWith('.noimages') ? '' : '-images'}${path.includes('.epub3') ? '-3' : ''}.epub`
    : path;
  return gutenbergHosts.map((host) => new URL(canonicalPath, `https://${host}`));
}

function wikimediaLocation(upstream) {
  const url = new URL(`https://${wikiExportHost}/`);
  url.searchParams.set('lang', 'bn');
  url.searchParams.set('page', upstream.replace(/ /g, '_'));
  url.searchParams.set('format', 'epub');
  return url;
}

async function fetchProvider(fetcher, initialUrl, signal) {
  const hosts = initialUrl.hostname === wikiExportHost ? [wikiExportHost] : gutenbergHosts;
  let url = initialUrl;
  for (let hop = 0; hop < 3; hop++) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.includes(url.hostname)) break;
    const response = await fetcher(url, { redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) break;
    url = new URL(location, url);
  }
  return null;
}

async function epubResponse(response, id, title) {
  const mime = response?.headers.get('content-type')?.split(';')[0].trim();
  if (!response?.ok || !response.body || ![epubMime, 'application/zip', 'application/octet-stream'].includes(mime)) {
    await response?.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  while (bytes < 4) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.length;
  }
  const signature = [];
  for (const chunk of chunks) signature.push(...chunk.subarray(0, 4 - signature.length));
  if (signature.join(',') !== '80,75,3,4') {
    await reader.cancel();
    return null;
  }
  const body = new ReadableStream({
    async pull(controller) {
      if (chunks.length) {
        controller.enqueue(chunks.shift());
        return;
      }
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  return new Response(body, {
    headers: {
      'Content-Type': epubMime,
      'Content-Disposition': `attachment; filename="${id}.epub"; filename*=UTF-8''${encodeURIComponent(title).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase())}.epub`,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function download(url, env, fetcher) {
  const id = url.searchParams.get('id') ?? '';
  if (!bookId.test(id)) return jsonError('Choose a valid book to download.', 400);
  const row = await env.DB.prepare('SELECT title, source, upstream FROM books WHERE id = ?').bind(id).first();
  if (!row) return jsonError('This book is no longer in the catalog.', 404);
  const isWikisource = row.source === 'wikisource';
  const localEdition = async () => {
    if (!env.ASSETS) return null;
    const local = await env.ASSETS.fetch(new Request(new URL(`/editions/${id}.epub`, url)));
    return epubResponse(local, id, row.title);
  };
  if (!isWikisource) {
    const bundled = await localEdition();
    if (bundled) return bundled;
  }
  const locations = isWikisource
    ? [wikimediaLocation(row.upstream)]
    : gutenbergLocations(id, row.upstream);
  for (const location of locations) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await epubResponse(await fetchProvider(fetcher, location, controller.signal), id, row.title);
      if (response) return response;
    } catch {
      // Try the mirror or the locally generated edition if the provider is unavailable.
    } finally {
      clearTimeout(timeout);
    }
  }
  if (isWikisource) {
    const bundled = await localEdition();
    if (bundled) return bundled;
  }
  return jsonError('The ebook export is temporarily unavailable. Please try again in a moment.', 503, { 'Retry-After': '30' });
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return jsonError('Only GET is supported.', 405, { Allow: 'GET' });
    try {
      if (url.pathname === '/api/books') return await search(url, env.DB);
      if (url.pathname === '/api/download') return await download(url, env, env.fetch ?? globalThis.fetch);
      return jsonError('API route not found.', 404);
    } catch (error) {
      console.error('Bookshelf catalog request failed', error);
      return jsonError('The catalog is temporarily unavailable. Please try again in a moment.', 503, { 'Retry-After': '30' });
    }
  },
};

export default worker;
