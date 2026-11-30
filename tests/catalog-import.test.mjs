import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

function checkPython(code) {
  const result = spawnSync(process.env.PYTHON ?? 'python', ['-c', code], {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

test('imports only a Gutenberg text with explicit eligible rights and an EPUB format', () => {
  checkPython(`
from scripts.catalog_data import gutenberg_book

def edition(rights, mime, path='/ebooks/1342.epub.noimages', license_link='license'):
    return f"""<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:pgterms="http://www.gutenberg.org/2009/pgterms/" xmlns:dcterms="http://purl.org/dc/terms/">
      <pgterms:ebook rdf:about="ebooks/1342">
        <dcterms:title>Pride and Prejudice</dcterms:title>
        <dcterms:rights>{rights}</dcterms:rights>
        <dcterms:license rdf:resource="{license_link}"/>
        <dcterms:creator><pgterms:agent><pgterms:name>Austen, Jane</pgterms:name></pgterms:agent></dcterms:creator>
        <dcterms:language><rdf:Description><rdf:value>en</rdf:value></rdf:Description></dcterms:language>
        <dcterms:type><rdf:Description><rdf:value>Text</rdf:value></rdf:Description></dcterms:type>
        <dcterms:hasFormat><pgterms:file rdf:about="https://www.gutenberg.org{path}">
          <dcterms:format><rdf:Description><rdf:value>{mime}</rdf:value></rdf:Description></dcterms:format>
        </pgterms:file></dcterms:hasFormat>
      </pgterms:ebook>
    </rdf:RDF>"""

accepted = gutenberg_book(edition('Public domain in the USA.', 'application/epub+zip'))
assert accepted['id'] == 'g-1342' and accepted['author'] == 'Jane Austen'
assert accepted['upstream'] == '/ebooks/1342.epub.noimages', accepted
assert gutenberg_book(edition('Copyrighted. Read the copyright notice.', 'application/epub+zip')) is None
assert gutenberg_book(edition('Public domain in the USA.', 'text/html')) is None
assert gutenberg_book(edition('Public domain in the USA.', 'application/epub+zip', '/ebooks/5.epub.noimages')) is None
cc = gutenberg_book(edition('Copyrighted.', 'application/epub+zip', license_link='https://creativecommons.org/licenses/by-sa/4.0/'))
assert cc['rights'] == 'https://creativecommons.org/licenses/by-sa/4.0/'
assert gutenberg_book(edition('Copyrighted.', 'application/epub+zip', license_link='https://creativecommons.org/licenses/by-nc/4.0/')) is None
`);
});

test('produces a reflowable Bengali EPUB with a pinned source revision and license', () => {
  checkPython(`
import io
import zipfile
from xml.etree import ElementTree
from scripts.catalog_data import wiki_book, wiki_text, make_epub

page = {
    'pageid': 98,
    'title': 'গীতাঞ্জলি (১৯১৩)',
    'revid': 123,
    'text': '<div class="mw-parser-output"><span class="ws-author">রবীন্দ্রনাথ ঠাকুর</span><p>আমার মাথা নত করে দাও।</p><script>alert(1)</script><div class="ws-noexport">সূচনা নয়</div></div>',
    'categories': [{'category': 'পাবলিক_ডোমেইন_পুরাতন-৮০-১৯২৩'}, {'category': 'পাঠকের_জন্য_প্রস্তুত', 'hidden': True}],
}
book = wiki_book(page)
assert book['id'] == 'bn-98' and book['author'] == 'রবীন্দ্রনাথ ঠাকুর', book
assert wiki_book({**page, 'categories': [{'category': 'দ্ব্যর্থতা_নিরসন_পাতা'}]}) is None
body, _ = wiki_text(page['text'], page['title'])
archive = zipfile.ZipFile(io.BytesIO(make_epub(book, [(book['title'], body, 123)])))
assert archive.infolist()[0].filename == 'mimetype'
assert archive.infolist()[0].compress_type == zipfile.ZIP_STORED
assert archive.read('mimetype') == b'application/epub+zip'
chapter = archive.read('EPUB/chapter-1.xhtml').decode()
assert 'আমার মাথা নত করে দাও।' in chapter
assert 'alert(1)' not in chapter and 'সূচনা নয়' not in chapter
assert b'oldid=123' in archive.read('EPUB/credits.xhtml')
assert b'https://creativecommons.org/licenses/by-sa/4.0/' in archive.read('EPUB/package.opf')
for name in archive.namelist():
    if name.endswith(('.xml', '.opf', '.xhtml')):
        ElementTree.fromstring(archive.read(name))
`);
});

test('provisional Gutenberg records require separate public-domain and EPUB evidence', () => {
  checkPython(`
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from scripts.catalog_data import gutenberg_from_snapshots

with tempfile.TemporaryDirectory() as scratch:
    database = Path(scratch) / 'formats.sqlite3'
    rights = Path(scratch) / 'rights.csv'
    rights.write_text("""gutenberg_id,title,author,language,rights
84,Frankenstein,"Shelley, Mary",en,Public domain in the USA.
85,Another EPUB,Author,en,Copyrighted.
86,Only text,Author,en,Public domain in the USA.
87,No rights record,Author,en,
""", encoding='utf-8')
    with closing(sqlite3.connect(database)) as db:
        db.executescript("""
        CREATE TABLE Book (id INTEGER PRIMARY KEY, format TEXT, title TEXT, downloads INTEGER);
        CREATE TABLE Resource (id INTEGER PRIMARY KEY, url TEXT, type TEXT);
        CREATE TABLE Book_Resource (book INTEGER, resource INTEGER);
        INSERT INTO Book VALUES (84, 'Text', 'Frankenstein', 350), (85, 'Text', 'Another EPUB', 100),
          (86, 'Text', 'Only text', 100), (87, 'Text', 'No rights record', 100);
        INSERT INTO Resource VALUES
          (1, 'https://www.gutenberg.org/ebooks/84.epub.noimages', 'application/epub+zip'),
          (2, 'https://www.gutenberg.org/ebooks/85.epub.images', 'application/epub+zip'),
          (3, 'https://www.gutenberg.org/ebooks/86.txt.utf-8', 'text/plain'),
          (4, 'https://www.gutenberg.org/ebooks/87.epub.images', 'application/epub+zip');
        INSERT INTO Book_Resource VALUES (84, 1), (85, 2), (86, 3), (87, 4);
        """)
    books = gutenberg_from_snapshots(database, rights)
    assert [book['id'] for book in books] == ['g-84'], books
    assert books[0]['author'] == 'Mary Shelley'
`);
});
