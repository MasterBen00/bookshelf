"""Project Gutenberg RDF and Bengali Wikisource EPUB preparation."""

import csv
import html
import io
import json
import re
import sqlite3
import unicodedata
import zipfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import quote, urlparse
from xml.etree import ElementTree as ET

PG = {
    'd': 'http://purl.org/dc/terms/',
    'pg': 'http://www.gutenberg.org/2009/pgterms/',
    'rdf': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
}
ABOUT = '{' + PG['rdf'] + '}about'
RESOURCE = '{' + PG['rdf'] + '}resource'
CC_BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/'
PG_LICENSE = 'https://www.gutenberg.org/policy/license.html'
WIKI = 'https://bn.wikisource.org'
BOOK_FIELDS = ('id', 'title', 'author', 'language', 'source', 'source_url', 'rights', 'upstream',
               'sort_order', 'cover', 'description', 'subjects')
FEATURED = {
    'bn-98': (1, '/covers/gitanjali.webp'),
    'g-1342': (2, '/covers/pride-and-prejudice.webp'),
    'bn-258': (3, '/covers/kabuliwala.webp'),
    'g-84': (4, '/covers/frankenstein.webp'),
    'g-1260': (5, '/covers/jane-eyre.webp'),
}


def clean(value):
    return unicodedata.normalize('NFC', ' '.join((value or '').replace('\u200c', '').replace('\u200d', '').split()))


def creator_name(value):
    last, separator, first = clean(value).partition(',')
    if separator and ',' not in first:
        return clean(first + ' ' + last)
    return clean(value)


def source_license(ebook):
    for item in [*ebook.findall('d:license', PG), *ebook.findall('d:rights', PG)]:
        url = urlparse(item.get(RESOURCE) or clean(item.text))
        if url.hostname != 'creativecommons.org' or url.scheme not in {'http', 'https'}:
            continue
        if re.fullmatch(r'/(?:licenses/by(?:-sa)?/[1-4]\.0|publicdomain/zero/1\.0)/?', url.path):
            return 'https://creativecommons.org/' + url.path.strip('/') + '/'
    return None


def epub_path(number, links):
    paths = {}
    for url in links:
        link = urlparse(url)
        if link.scheme not in {'http', 'https'} or link.hostname not in {'www.gutenberg.org', 'gutenberg.org'}:
            continue
        match = re.fullmatch(rf'/ebooks/{number}\.(epub(?:3)?(?:\.images|\.noimages)?)', link.path)
        if match:
            paths[match[1]] = link.path
        elif re.fullmatch(rf'/cache/(?:epub|generated)/{number}/pg{number}(?:-images)?(?:-3)?\.epub', link.path):
            paths['cache'] = link.path.replace('/cache/generated/', '/cache/epub/')
    # A text-first edition keeps device storage and download time modest when the provider generated one.
    return next((paths[format_name] for format_name in
                 ('epub.noimages', 'epub3.noimages', 'epub3.images', 'epub.images', 'epub', 'cache')
                 if format_name in paths), None)


def gutenberg_record(number, title, authors, languages, license_url, upstream, downloads, description=None, subjects=None):
    ebook_id = f'g-{number}'
    # Use Bengali or English for those filters when the title includes that language.
    language = next((code for code in ('bn', 'en') if code in languages), next(iter(languages), 'und'))
    rank, cover = FEATURED.get(ebook_id, (max(100, 1_000_000 - downloads // 256 * 256), None))
    return {
        'id': ebook_id, 'title': title, 'author': '; '.join(filter(None, authors)) or 'Unknown author',
        'language': language, 'source': 'gutenberg', 'source_url': f'https://www.gutenberg.org/ebooks/{number}',
        'rights': license_url, 'upstream': upstream, 'sort_order': rank,
        'cover': cover, 'description': description or None, 'subjects': subjects or None,
    }


def public_domain_us(rights):
    return clean(rights).casefold().rstrip('.') == 'public domain in the usa'


def gutenberg_book(rdf):
    ebook = ET.fromstring(rdf).find('pg:ebook', PG)
    if ebook is None:
        return None
    key = re.fullmatch(r'ebooks/([1-9]\d*)', ebook.get(ABOUT, ''))
    title = clean(ebook.findtext('d:title', namespaces=PG))
    rights = ebook.findtext('d:rights', namespaces=PG)
    scope = {clean(value.text) for value in ebook.findall('d:type//rdf:value', PG)}
    if not key or not title or 'Text' not in scope:
        return None
    license_url = PG_LICENSE if public_domain_us(rights) else source_license(ebook)
    if not license_url:
        return None
    number = key[1]
    links = [item.get(ABOUT, '') for item in ebook.findall('d:hasFormat/pg:file', PG)
             if 'application/epub+zip' in {value.text for value in item.findall('d:format//rdf:value', PG)}]
    upstream = epub_path(number, links)
    if not upstream:
        return None
    authors = [creator_name(name.text) for name in ebook.findall('d:creator/pg:agent/pg:name', PG)]
    languages = [clean(code.text).lower() for code in ebook.findall('d:language//rdf:value', PG)]
    subjects = []
    for value in ebook.findall('d:subject//rdf:value', PG):
        subject = clean(value.text)
        if len(subject) > 3 and subject not in subjects:
            subjects.append(subject)
    description = clean(ebook.findtext('pg:marc520', namespaces=PG))
    description = description.removesuffix(' (This is an automatically generated summary.)')[:3000]
    downloads = int(ebook.findtext('pg:downloads', '0', PG))
    return gutenberg_record(number, title, authors, languages, license_url, upstream,
                            downloads, description, subjects[:8])


def gutenberg_from_snapshots(formats_path, rights_path):
    """Join separately archived Gutenberg RDF format and rights evidence."""
    with rights_path.open(encoding='utf-8-sig', newline='') as source:
        rows = csv.DictReader(source)
        required = {'gutenberg_id', 'title', 'author', 'language', 'rights'}
        if not required.issubset(rows.fieldnames or []):
            raise ValueError('The Gutenberg rights CSV has unexpected columns.')
        rights = {int(row['gutenberg_id']): row for row in rows if public_domain_us(row['rights'])}

    connection = sqlite3.connect(formats_path.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        connection.execute('PRAGMA trusted_schema=OFF')
        available = connection.execute("""
            SELECT Book.id, Book.title, Book.downloads, group_concat(Resource.url, char(31))
            FROM Book
            JOIN Book_Resource ON Book_Resource.book = Book.id
            JOIN Resource ON Resource.id = Book_Resource.resource
            WHERE Book.format = 'Text' AND Resource.type = 'application/epub+zip'
            GROUP BY Book.id
        """)
        books = []
        for number, title, downloads, links in available:
            row = rights.get(number)
            if not row:
                continue
            upstream = epub_path(number, links.split('\x1f'))
            if not upstream:
                continue
            author = creator_name(row['author'])
            authors = [] if author in {'NA', 'N/A'} else [author]
            languages = [value.lower() for value in (row['language'] or '').split('/') if value and value != 'NA']
            subjects = [clean(value.removeprefix('Category: ')) for value in
                        (row.get('gutenberg_bookshelf') or '').split('/') if value]
            books.append(gutenberg_record(number, clean(row['title']) or clean(title), authors,
                                          languages, PG_LICENSE, upstream, downloads or 0, subjects=subjects[:8]))
        return books
    finally:
        connection.close()


VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param',
        'source', 'track', 'wbr'}
IGNORED_TAGS = {'audio', 'button', 'iframe', 'noscript', 'script', 'style', 'svg', 'video'}
IGNORED_CLASSES = {'ws-noexport', 'ws-author', 'ws-summary', 'licensetpl', 'mw-editsection',
                   'noprint', 'nomobile', 'mw-indicators', 'navbox', 'wst-aux-content', 'metadata'}
PRESERVED_TAGS = {'abbr', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'div', 'dl',
                  'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p',
                  'pre', 'q', 'ruby', 'rt', 's', 'small', 'strong', 'sub', 'sup', 'table', 'tbody',
                  'td', 'th', 'thead', 'tr', 'u', 'ul'}
READABLE = re.compile(r'[\u0980-\u09ffA-Za-z0-9]')


class WikiHTML(HTMLParser):
    def __init__(self, markup, page_title):
        super().__init__(convert_charrefs=True)
        self.page_title = page_title
        self.stack = []
        self.body = []
        self.author = []
        self.text = []
        self.chapters = {}
        self.feed(markup)
        self.close()
        self.finish(0)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set(attrs.get('class', '').split())
        parent = self.stack[-1] if self.stack else ('', False, None, False, None)
        skipped = (
            parent[1] or tag in IGNORED_TAGS or bool(classes & IGNORED_CLASSES)
            or attrs.get('id') in {'headertemplate', 'toc'}
            or attrs.get('style', '').replace(' ', '').lower().find('display:none') != -1
            or attrs.get('aria-hidden') == 'true'
        )
        summary = parent[3] or 'ws-summary' in classes
        author = parent[4] or ('ws-author' in classes)
        opens = tag if not skipped and tag in PRESERVED_TAGS else None
        if opens:
            self.body.append(f'<{opens} />' if tag in VOID else f'<{opens}>')
        if tag not in VOID:
            chapter = None
            target = attrs.get('title', '')
            prefix = self.page_title + '/'
            if tag == 'a' and summary and target.startswith(prefix) and '/' not in target[len(prefix):]:
                chapter = (target, [])
            self.stack.append((tag, skipped, opens, summary, author, chapter))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                self.finish(index)
                return

    def finish(self, index):
        while len(self.stack) > index:
            _, _, opens, _, _, chapter = self.stack.pop()
            if opens:
                self.body.append(f'</{opens}>')
            if chapter:
                target, name = chapter
                self.chapters.setdefault(target, clean(''.join(name)) or target.rsplit('/', 1)[1])

    def handle_data(self, data):
        if self.stack and self.stack[-1][4]:
            self.author.append(data)
        for frame in reversed(self.stack):
            if frame[5]:
                frame[5][1].append(data)
                break
        if self.stack and self.stack[-1][1]:
            return
        self.body.append(html.escape(data))
        self.text.append(data)


def wiki_text(markup, title):
    parsed = WikiHTML(markup, title)
    body = ''.join(parsed.body).strip() if len(READABLE.findall(''.join(parsed.text))) >= 12 else ''
    return body, list(parsed.chapters.items())


def wiki_book(page):
    number = page['pageid']
    title = clean(page['title'])
    markup = page.get('text', '')
    categories = [item['category'].replace('_', ' ') for item in page.get('categories', [])]
    if any('দ্ব্যর্থতা' in category or 'কপিরাইট লঙ্ঘন' in category for category in categories):
        return None
    pd_signal = any('পাবলিক ডোমেইন' in category or 'কপিরাইট মুক্ত' in category for category in categories)
    pd_signal = pd_signal or bool(re.search(r'licensetpl(?:&#95;|_)short["\']>\s*Public domain', markup, re.I))
    open_signal = bool(re.search(r'licensetpl(?:&#95;|_)short["\']>\s*CC[ -]BY(?:-SA)?\b', markup, re.I))
    if not pd_signal and not open_signal and number != 258:
        return None
    if number == 258:
        title = 'কাবুলিওয়ালা'
    parsed = WikiHTML(markup, page['title'])
    author = clean(''.join(parsed.author)) or next(
        (category.removesuffix(' রচিত') for category in categories if category.endswith(' রচিত')), 'অজ্ঞাত লেখক')
    wiki_title = page['title'].replace(' ', '_')
    chapter_slug = quote(wiki_title, safe='/()')
    ranks = FEATURED.get(f'bn-{number}', (1000 + number % 600_000, None))
    subjects = [category for category in categories if not any(
        word in category for word in ('ডোমেইন', 'প্রস্তুত', 'প্রতিযোগিতা', ' রচিত', 'প্রকাশিত', 'কপিরাইট'))]
    return {
        'id': f'bn-{number}', 'title': title, 'author': author, 'language': 'bn',
        'source': 'wikisource', 'source_url': f'{WIKI}/wiki/{chapter_slug}', 'rights': CC_BY_SA,
        'upstream': wiki_title, 'sort_order': ranks[0], 'cover': ranks[1], 'description': None,
        'subjects': subjects[:6] or None,
    }


def make_epub(book, chapters):
    modified = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    xhtml = '<?xml version="1.0" encoding="UTF-8"?>' \
        '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="bn" lang="bn">' \
        '<head><title>{title}</title><meta charset="utf-8" /><link rel="stylesheet" href="book.css" /></head>' \
        '<body>{body}</body></html>'
    manifest = ''.join(f'<item id="chapter-{index}" href="chapter-{index}.xhtml" media-type="application/xhtml+xml"/>'
                       for index in range(1, len(chapters) + 1))
    spine = ''.join(f'<itemref idref="chapter-{index}"/>' for index in range(1, len(chapters) + 1))
    title = html.escape(book['title'])
    revisions = dict.fromkeys((revision for _, _, revision in chapters))
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as epub:
        epub.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        epub.writestr('META-INF/container.xml',
                      '<?xml version="1.0"?>'
                      '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
                      '<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/>'
                      '</rootfiles></container>')
        epub.writestr('EPUB/package.opf',
                      '<?xml version="1.0" encoding="utf-8"?>'
                      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">'
                      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                      f'<dc:identifier id="book-id">urn:bookshelf:{html.escape(book["id"])}</dc:identifier>'
                      f'<dc:title>{title}</dc:title><dc:language>bn</dc:language>'
                      f'<dc:creator>{html.escape(book["author"])}</dc:creator>'
                      f'<dc:source>{html.escape(book["source_url"])}</dc:source>'
                      f'<dc:rights>{CC_BY_SA}</dc:rights>'
                      f'<meta property="dcterms:modified">{modified}</meta></metadata>'
                      '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
                      '<item id="css" href="book.css" media-type="text/css"/>'
                      '<item id="credits" href="credits.xhtml" media-type="application/xhtml+xml"/>'
                      f'{manifest}</manifest><spine>{spine}<itemref idref="credits"/></spine></package>')
        entries = []
        for index, (name, body, _) in enumerate(chapters, 1):
            name = html.escape(name)
            entries.append(f'<li><a href="chapter-{index}.xhtml">{name}</a></li>')
            epub.writestr(f'EPUB/chapter-{index}.xhtml', xhtml.format(title=name, body=f'<h1>{name}</h1>{body}'))
        entries.append('<li><a href="credits.xhtml">উৎস ও স্বত্ব</a></li>')
        epub.writestr('EPUB/nav.xhtml', xhtml.format(title='সূচিপত্র', body='<nav epub:type="toc" id="toc"><h1>সূচিপত্র</h1>'
                                                     f'<ol>{"".join(entries)}</ol></nav>'))
        links = ''.join(f'<li><a href="{WIKI}/w/index.php?oldid={revision}">সংস্করণ {revision}</a></li>'
                        for revision in revisions)
        epub.writestr('EPUB/credits.xhtml', xhtml.format(title='উৎস ও স্বত্ব', body=
                      f'<h1>উৎস ও স্বত্ব</h1><p>বাংলা উইকিসংকলন ও তার অবদানকারীরা — '
                      f'<a href="{html.escape(book["source_url"], quote=True)}">{title}</a>।</p>'
                      f'<p><a href="{CC_BY_SA}">Creative Commons Attribution-ShareAlike 4.0 International</a> '
                      f'(ডিজিটাল পাঠ)। এই সংস্করণে পাঠের বিন্যাস বদলানো হয়েছে এবং ছবি বাদ দেওয়া হয়েছে।</p>'
                      f'<ul>{links}</ul>'))
        epub.writestr('EPUB/book.css',
                      'body{font-family:serif;line-height:1.75}h1,h2,h3{line-height:1.4}pre{white-space:pre-wrap}'
                      'p{text-indent:1em}table{max-width:100%}a{color:inherit}img{max-width:100%}')
    return archive.getvalue()


def sql_value(value):
    if value is None:
        return 'NULL'
    if isinstance(value, int):
        return str(value)
    if isinstance(value, list):
        value = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    return "'" + value.replace("'", "''").replace('\0', '') + "'"
