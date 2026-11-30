CREATE TABLE IF NOT EXISTS books (
  rowid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  language TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('gutenberg', 'wikisource')),
  source_url TEXT NOT NULL,
  rights TEXT NOT NULL,
  upstream TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  cover TEXT,
  description TEXT,
  subjects TEXT
);

CREATE INDEX IF NOT EXISTS books_browse ON books (sort_order, id);
CREATE INDEX IF NOT EXISTS books_browse_source ON books (source, sort_order, id);
CREATE INDEX IF NOT EXISTS books_browse_language ON books (language, sort_order, id);

CREATE TABLE IF NOT EXISTS catalog_status (
  source TEXT PRIMARY KEY,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_counts (
  source TEXT NOT NULL,
  language TEXT NOT NULL,
  total INTEGER NOT NULL,
  PRIMARY KEY (source, language)
) WITHOUT ROWID;

CREATE VIRTUAL TABLE IF NOT EXISTS books_search USING fts5(
  title,
  author,
  content='books',
  content_rowid='rowid',
  tokenize='unicode61 categories ''L* N* Co M*'''
);

CREATE TRIGGER IF NOT EXISTS books_insert AFTER INSERT ON books BEGIN
  INSERT INTO books_search(rowid, title, author) VALUES (new.rowid, new.title, new.author);
  INSERT INTO catalog_counts(source, language, total) VALUES (new.source, new.language, 1)
    ON CONFLICT(source, language) DO UPDATE SET total = total + 1;
END;

CREATE TRIGGER IF NOT EXISTS books_delete AFTER DELETE ON books BEGIN
  INSERT INTO books_search(books_search, rowid, title, author) VALUES ('delete', old.rowid, old.title, old.author);
  UPDATE catalog_counts SET total = total - 1 WHERE source = old.source AND language = old.language;
END;

CREATE TRIGGER IF NOT EXISTS books_update_text AFTER UPDATE OF title, author ON books
WHEN old.title IS NOT new.title OR old.author IS NOT new.author BEGIN
  INSERT INTO books_search(books_search, rowid, title, author) VALUES ('delete', old.rowid, old.title, old.author);
  INSERT INTO books_search(rowid, title, author) VALUES (new.rowid, new.title, new.author);
END;

CREATE TRIGGER IF NOT EXISTS books_update_filter AFTER UPDATE OF source, language ON books
WHEN old.source IS NOT new.source OR old.language IS NOT new.language BEGIN
  UPDATE catalog_counts SET total = total - 1 WHERE source = old.source AND language = old.language;
  INSERT INTO catalog_counts(source, language, total) VALUES (new.source, new.language, 1)
    ON CONFLICT(source, language) DO UPDATE SET total = total + 1;
END;
