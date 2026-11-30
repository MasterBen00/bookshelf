"""Prepare repeatable D1 imports and optional Wikisource text EPUB assets."""

import argparse
import concurrent.futures
import hashlib
import json
import lzma
import shutil
import sqlite3
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from catalog_data import (BOOK_FIELDS, WIKI, gutenberg_book, gutenberg_from_snapshots,
                          make_epub, sql_value, wiki_book, wiki_text)

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / '.catalog'
EDITIONS = ROOT / 'public' / 'editions'
FEED = '/cache/epub/feeds/rdf-files.tar.bz2'
PG_HOSTS = ('https://gutenberg.pglaf.org', 'https://www.gutenberg.org')
WIKI_CATEGORY = 'Category:পাঠকের জন্য প্রস্তুত'
AGENT = 'BookshelfCatalog/1.0 (public ebook catalog; https://bn.wikisource.org/)'
BASE_CHAPTERS = {'গীতাঞ্জলি (১৯১৩)', 'গল্পগুচ্ছ (প্রথম খণ্ড)/কাবুলিওয়ালা'}
SQL_BATCH = 3500


def fetch(url, timeout=30):
    return urlopen(Request(url, headers={'User-Agent': AGENT, 'Accept': '*/*'}), timeout=timeout)


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=path.name + '.', delete=False) as handle:
        handle.write(content)
        scratch = Path(handle.name)
    try:
        scratch.replace(path)
    finally:
        scratch.unlink(missing_ok=True)


def download_feed(destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    scratch = destination.with_name(destination.name + '.part')
    for host in PG_HOSTS:
        try:
            print(f'Downloading {host}{FEED}', flush=True)
            with fetch(host + FEED, timeout=60) as response, scratch.open('wb') as out:
                if response.headers.get('Content-Type', '').startswith('text/html'):
                    raise ValueError('Provider returned an HTML page')
                shutil.copyfileobj(response, out)
                size = response.headers.get('Content-Length')
                if size and out.tell() != int(size):
                    raise ValueError(f'Incomplete download ({out.tell()} of {size} bytes)')
            with scratch.open('rb') as content:
                if content.read(3) != b'BZh':
                    raise ValueError('Provider did not return a bzip2 archive')
            scratch.replace(destination)
            return
        except (OSError, ValueError) as error:
            print(f'{host}: {error}', file=sys.stderr, flush=True)
    raise RuntimeError('Neither Gutenberg catalog endpoint returned a complete archive.')


def gutenberg_records(archive):
    records = []
    with tarfile.open(archive, 'r|bz2') as files:
        for item in files:
            if item.isfile() and item.name.endswith('.rdf'):
                with files.extractfile(item) as rdf:
                    book = gutenberg_book(rdf.read())
                    if book:
                        records.append(book)
                        if len(records) % 10_000 == 0:
                            print(f'Gutenberg eligible records: {len(records)}', flush=True)
    if len(records) < 50_000:
        raise ValueError(f'Archive contains only {len(records)} eligible records. The previous catalog was retained.')
    return records


def mediawiki(**params):
    url = WIKI + '/w/api.php?' + urlencode({'format': 'json', 'formatversion': 2, 'maxlag': 5, **params})
    for attempt in range(4):
        try:
            with fetch(url) as response:
                payload = json.load(response)
            if 'error' not in payload:
                return payload
            if payload['error']['code'] in {'missingtitle', 'nosuchpageid'}:
                raise ValueError(payload['error']['info'])
            if payload['error']['code'] != 'maxlag':
                raise RuntimeError(payload['error'])
            time.sleep(2 ** attempt)
        except (HTTPError, URLError, TimeoutError) as error:
            if attempt == 3 or isinstance(error, HTTPError) and error.code not in {429, 500, 502, 503, 504}:
                raise
            delay = error.headers.get('Retry-After', '') if isinstance(error, HTTPError) else ''
            time.sleep(min(60, int(delay)) if delay.isdigit() else 2 ** attempt)
    raise RuntimeError(f'Wikimedia API did not recover from maxlag for {params}')


def wiki_get_page(reference, cache):
    key = 'pageid' if isinstance(reference, int) else 'page'
    name = hashlib.sha256(str(reference).encode()).hexdigest()
    path = cache / (name + '.json')
    if path.exists():
        return json.loads(path.read_text(encoding='utf-8'))
    parsed = mediawiki(action='parse', prop='text|revid|categories|links', **{key: reference})['parse']
    atomic_write(path, json.dumps(parsed, ensure_ascii=False).encode())
    return parsed


def category_pages():
    marker = {}
    while True:
        reply = mediawiki(action='query', list='categorymembers', cmtitle=WIKI_CATEGORY,
                          cmnamespace=0, cmlimit='max', **marker)
        yield from reply['query']['categorymembers']
        marker = reply.get('continue')
        if not marker:
            return


def prepare_edition(book, page, cache, workers):
    chapters = []

    def read_chapter(chapter):
        target, label = chapter
        chapter_page = wiki_get_page(target, cache)
        chapter_body, nested = wiki_text(chapter_page['text'], chapter_page['title'])
        entries = [(label, chapter_body, chapter_page['revid'])] if chapter_body else []
        for subchapter in nested:
            entries.extend(read_chapter(subchapter))
        return entries

    body, links = wiki_text(page['text'], page['title'])
    if body:
        chapters.append((book['title'], body, page['revid']))
    if links:
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            for entries in pool.map(read_chapter, links):
                chapters.extend(entries)
    if not chapters:
        return False
    asset = make_epub(book, chapters)
    if len(asset) > 25 * 1024 * 1024:
        print(f'Skipping oversized fallback for {book["id"]}: {len(asset)} bytes', file=sys.stderr, flush=True)
        return False
    atomic_write(EDITIONS / (book['id'] + '.epub'), asset)
    return True


def wikisource_records(workers, asset_mode, seed_only, refresh):
    cache = OUTPUT / 'wiki-cache'
    if refresh:
        cache = cache / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    pages = ([{'pageid': 258}, {'pageid': 98}] if seed_only else
             list(category_pages()) + [{'pageid': 258}])
    if not seed_only and len(pages) < 200:
        raise ValueError(f'Category yielded only {len(pages)} entries. The previous catalog was retained.')
    print(f'Wikisource pages to inspect: {len(pages)}', flush=True)

    def inspect(page):
        parsed = wiki_get_page(page['pageid'], cache)
        book = wiki_book(parsed)
        if not book:
            return None
        body, links = wiki_text(parsed['text'], parsed['title'])
        if not body and not links:
            return None
        return book, parsed

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        for index, found in enumerate(pool.map(inspect, pages), 1):
            if found:
                results.append(found)
            if index % 50 == 0:
                print(f'Wikisource inspected {index}/{len(pages)}', flush=True)
    print(f'Wikisource eligible records: {len(results)}', flush=True)
    if asset_mode != 'none':
        for book, page in results:
            if asset_mode == 'featured' and page['title'] not in BASE_CHAPTERS:
                continue
            path = EDITIONS / (book['id'] + '.epub')
            if path.exists() and not refresh:
                continue
            if prepare_edition(book, page, cache, workers):
                print(f'Created {path.relative_to(ROOT)}', flush=True)
    return [book for book, _ in results]


def dump_import(source, books, previous=None, suffix='', provisional=False):
    directory = OUTPUT / (source + suffix)
    books = sorted({book['id']: book for book in books}.values(), key=lambda book: (book['sort_order'], book['id']))
    before = previous or {}
    changes = [book for book in books if before.get(book['id']) != book]
    gone = sorted(before.keys() - {book['id'] for book in books})
    fields = ', '.join(BOOK_FIELDS)
    updates = ', '.join(f'{field} = excluded.{field}' for field in BOOK_FIELDS[1:])
    changed = ' OR '.join(f'books.{field} IS NOT excluded.{field}' for field in BOOK_FIELDS[1:])
    files = {}
    for outer in range(0, len(changes), SQL_BATCH):
        book_batch = changes[outer:outer + SQL_BATCH]
        statements = []
        for inner in range(0, len(book_batch), 20):
            rows = ',\n'.join('(' + ', '.join(sql_value(book[field]) for field in BOOK_FIELDS) + ')'
                              for book in book_batch[inner:inner + 20])
            if provisional:
                value_rows = ('SELECT * FROM (VALUES\n' + rows + '\n) WHERE NOT EXISTS '
                              "(SELECT 1 FROM catalog_status WHERE source = 'gutenberg')")
            else:
                value_rows = f'VALUES\n{rows}'
            statements.append(f'INSERT INTO books ({fields}) {value_rows}\n'
                              f'ON CONFLICT(id) DO UPDATE SET {updates}\nWHERE {changed};\n')
        files[f'{outer // SQL_BATCH + 1:04}.sql'] = '\n'.join(statements)
    max_delete_ids = 500
    for offset in range(0, len(gone), max_delete_ids):
        ids = ', '.join(map(sql_value, gone[offset:offset + max_delete_ids]))
        files[f'8{offset // max_delete_ids:03}.sql'] = f'DELETE FROM books WHERE id IN ({ids});\n'
    if not suffix and not provisional:
        when = datetime.now(timezone.utc).isoformat()
        files['9999-complete.sql'] = ('INSERT INTO catalog_status (source, synced_at) '
                                      f'VALUES ({sql_value(source)}, {sql_value(when)}) '
                                      'ON CONFLICT(source) DO UPDATE SET synced_at = excluded.synced_at;\n')
    for name, value in files.items():
        atomic_write(directory / name, value.encode())
    for old_file in directory.glob('*.sql'):
        if old_file.name not in files:
            old_file.unlink()
    catalog = {book['id']: book for book in books}
    atomic_write(directory / 'snapshot.json', json.dumps(catalog, ensure_ascii=False, separators=(',', ':')).encode())
    print(f'{source}: {len(books)} eligible, {len(changes)} upserts, {len(gone)} deletions in '
          f'{len(files)} SQL files at {directory.relative_to(ROOT)}', flush=True)


def archived_gutenberg(formats, rights):
    if formats.suffix != '.xz':
        return gutenberg_from_snapshots(formats, rights)
    with tempfile.TemporaryDirectory() as scratch:
        unpacked = Path(scratch) / 'gutenberg.sqlite3'
        with lzma.open(formats, 'rb') as data, unpacked.open('wb') as out:
            shutil.copyfileobj(data, out)
        return gutenberg_from_snapshots(unpacked, rights)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', choices=['all', 'gutenberg', 'wikisource'], default='all')
    parser.add_argument('--gutenberg-file', type=Path, help='use a previously downloaded official RDF archive')
    parser.add_argument('--gutenberg-snapshot', type=Path, help='older RDF-derived SQLite format evidence')
    parser.add_argument('--gutenberg-rights', type=Path, help='RDF-derived rights CSV to validate the older snapshot')
    parser.add_argument('--wiki-workers', type=int, choices=range(1, 9), default=4, metavar='1–8')
    parser.add_argument('--wiki-assets', choices=['none', 'featured', 'all'], default='featured',
                        help='generate text EPUB fallbacks for selected Wikisource records')
    parser.add_argument('--wiki-seed-only', action='store_true', help='generate only the featured Bengali editions')
    parser.add_argument('--wiki-page', type=int, metavar='PAGE_ID',
                        help='generate one Wikisource fallback without changing the catalog snapshot')
    parser.add_argument('--refresh', action='store_true', help='fetch fresh upstream data')
    parser.add_argument('--previous', type=Path, help='folder containing the previous applied source snapshot folders')
    options = parser.parse_args()
    if bool(options.gutenberg_snapshot) != bool(options.gutenberg_rights) or (options.gutenberg_snapshot and options.gutenberg_file):
        parser.error('Use either an official RDF archive or both provisional snapshot files.')
    if options.wiki_page is not None:
        if options.wiki_page < 1:
            parser.error('--wiki-page requires a positive page ID.')
        cache = OUTPUT / 'wiki-cache'
        try:
            page = wiki_get_page(options.wiki_page, cache)
            book = wiki_book(page)
            if not book or not prepare_edition(book, page, cache, options.wiki_workers):
                raise ValueError('This page has no eligible text for a fallback edition.')
            print(f'Created public/editions/{book["id"]}.epub', flush=True)
            return False
        except (OSError, ValueError, RuntimeError) as error:
            print(f'Wikisource page {options.wiki_page}: {error}', file=sys.stderr, flush=True)
            return True
    failures = []
    sources = ('wikisource', 'gutenberg') if options.source == 'all' else (options.source,)
    for source in sources:
        try:
            if source == 'gutenberg':
                if options.gutenberg_snapshot:
                    print('Preparing a provisional Gutenberg catalog using archived EPUB and rights evidence.', flush=True)
                    books = archived_gutenberg(options.gutenberg_snapshot, options.gutenberg_rights)
                else:
                    archive = options.gutenberg_file or OUTPUT / 'rdf-files.tar.bz2'
                    if not options.gutenberg_file and (options.refresh or not archive.exists()):
                        download_feed(archive)
                    books = gutenberg_records(archive)
            else:
                books = wikisource_records(options.wiki_workers, options.wiki_assets,
                                          options.wiki_seed_only, options.refresh)
            previous = options.previous / source / 'snapshot.json' if options.previous else None
            provisional = source == 'gutenberg' and bool(options.gutenberg_snapshot)
            old = json.loads(previous.read_text(encoding='utf-8')) if previous and previous.exists() and not provisional else None
            suffix = '-featured' if source == 'wikisource' and options.wiki_seed_only else ''
            dump_import(source, books, previous=old, suffix=suffix, provisional=provisional)
        except (OSError, ValueError, RuntimeError, tarfile.TarError, sqlite3.Error, lzma.LZMAError) as error:
            print(f'{source}: {error}', file=sys.stderr, flush=True)
            failures.append(source)
    return bool(failures)


if __name__ == '__main__':
    sys.exit(main())
