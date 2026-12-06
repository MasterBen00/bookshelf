import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openDB } from "idb";
import * as shelf from "../src/lib/shelf.ts";
import { parseShelfBackup } from "../src/lib/shelf-backup.ts";

const {
  completeBook, getBookmarks, getDownload, getReadingCopy, getSavedBooks, getShelf,
  removeBookmark, saveBookmark, saveDownload, saveProgress, setBookSaved, shelfUpgradeBlockedEvent,
} = shelf;

const book = {
  id: "test-bn",
  title: "বাংলা বই",
  author: "লেখক",
  language: "bn",
  source: "wikisource",
  sourceUrl: "https://bn.wikisource.org/",
  rights: "CC BY-SA",
};

test("upgrading an open version-one shelf signals the block and preserves existing records", { timeout: 2000 }, async () => {
  const legacyBook = { ...book, id: "legacy" };
  const finishedBook = { ...book, id: "legacy-finished" };
  const entry = {
    book: legacyBook,
    status: "downloaded",
    progress: 27,
    locator: "epubcfi(/6/4)",
    size: 11,
    revision: "legacy-revision",
    updatedAt: 123,
  };
  const finishedEntry = {
    book: finishedBook,
    status: "finished",
    progress: 100,
    size: 0,
    revision: "legacy-finished-revision",
    updatedAt: 456,
  };
  const file = new Blob(["legacy EPUB"], { type: "application/epub+zip" });
  const legacy = await openDB("bookshelf", 1, {
    upgrade(db) {
      db.createObjectStore("shelf");
      db.createObjectStore("files");
    },
  });
  const transaction = legacy.transaction(["shelf", "files"], "readwrite");
  await Promise.all([
    transaction.objectStore("shelf").put(entry, legacyBook.id),
    transaction.objectStore("shelf").put(finishedEntry, finishedBook.id),
    transaction.objectStore("files").put(file, legacyBook.id),
    transaction.done,
  ]);
  const browser = new EventTarget();
  const blocked = new Promise((resolve) => browser.addEventListener(shelfUpgradeBlockedEvent, resolve, { once: true }));
  globalThis.window = browser;
  const entries = getShelf();
  try {
    await blocked;
  } finally {
    legacy.close();
    delete globalThis.window;
  }

  assert.deepEqual(await entries, [finishedEntry, entry]);
  const copy = await getReadingCopy(legacyBook.id);
  assert.deepEqual(copy?.entry, entry);
  assert.equal(await copy?.file.text(), "legacy EPUB");
  assert.deepEqual(await getSavedBooks(), []);
  assert.deepEqual(await getBookmarks(legacyBook.id), []);

  await saveDownload(legacyBook, new Blob(["replacement EPUB"]));
  const replacement = await getReadingCopy(legacyBook.id);
  assert.equal(replacement?.entry.progress, 27);
  assert.equal(replacement?.entry.locator, "epubcfi(/6/4)");
  assert.equal(replacement?.entry.lastReadAt, 123);
});

test("saving a title works without a download and removing it leaves its download intact", async () => {
  const savedBook = { ...book, id: "save-only" };
  await setBookSaved(savedBook, true);
  assert.deepEqual(await getSavedBooks(), [savedBook]);
  assert.equal((await getShelf()).some(({ book }) => book.id === savedBook.id), false);
  assert.equal(await getDownload(savedBook.id), undefined);

  await saveDownload(savedBook, new Blob(["epub"]));
  await setBookSaved(savedBook, false);
  assert.deepEqual(await getSavedBooks(), []);
  assert.equal(await (await getDownload(savedBook.id))?.text(), "epub");
});

test("bookmarks are unique per title and location", async () => {
  const first = { bookId: "with-bookmarks", locator: "epubcfi(/6/4)", percentage: 27, label: "Chapter two" };
  const duplicate = { ...first, label: "Updated chapter name" };
  const second = { ...first, locator: "epubcfi(/6/6)", percentage: 44 };
  const otherBook = { ...first, bookId: "other-book" };
  const beforeSave = Date.now();
  await saveBookmark(first);
  const [original] = await getBookmarks(first.bookId);
  assert.ok(original.createdAt >= beforeSave);
  assert.deepEqual(original, { ...first, createdAt: original.createdAt });

  await Promise.all([saveBookmark(duplicate), saveBookmark(duplicate), saveBookmark(second), saveBookmark(otherBook)]);
  const bookmarks = await getBookmarks(first.bookId);
  assert.equal(bookmarks.length, 2);
  assert.deepEqual(bookmarks.find(({ locator }) => locator === first.locator), original);

  await removeBookmark(first.bookId, first.locator);
  assert.deepEqual((await getBookmarks(first.bookId)).map(({ locator }) => locator), [second.locator]);
  assert.deepEqual((await getBookmarks(otherBook.bookId)).map(({ locator }) => locator), [otherBook.locator]);
});

test("replacing a download preserves its last reading time and rejects stale progress", async () => {
  const readingBook = { ...book, id: "currently-reading" };
  await saveDownload(readingBook, new Blob(["original"]));
  const initial = (await getReadingCopy(readingBook.id)).entry;
  assert.equal(initial.lastReadAt, undefined);
  const startedReading = Date.now();
  await saveProgress(readingBook.id, "epubcfi(/6/2)", 0, initial.revision);
  const reading = (await getReadingCopy(readingBook.id)).entry;
  assert.ok(reading.lastReadAt >= startedReading);

  await saveDownload(readingBook, new Blob(["replacement"]));
  await saveProgress(readingBook.id, "epubcfi(/6/8)", 53, initial.revision);
  const replacement = (await getReadingCopy(readingBook.id)).entry;
  assert.notEqual(replacement.revision, initial.revision);
  assert.equal(replacement.progress, 0);
  assert.equal(replacement.locator, "epubcfi(/6/2)");
  assert.equal(replacement.lastReadAt, reading.lastReadAt);
});

test("finishing removes the file and preserves a history entry", async () => {
  const file = new Blob(["epub"], { type: "application/epub+zip" });
  await saveDownload(book, file);
  assert.equal((await getDownload(book.id))?.size, 4);
  const mark = { bookId: book.id, locator: "epubcfi(/6/2)", percentage: 44 };
  await saveProgress(book.id, mark.locator, mark.percentage);
  await setBookSaved(book, true);
  await saveBookmark(mark);
  const bookmarks = await getBookmarks(book.id);
  const beforeFinish = await getReadingCopy(book.id);
  assert.ok(beforeFinish);
  assert.equal(beforeFinish.entry.progress, 44);
  assert.equal(await completeBook(book.id, beforeFinish.entry.revision), true);
  assert.equal(await getDownload(book.id), undefined);
  const entry = (await getShelf()).find(({ book: stored }) => stored.id === book.id);
  assert.equal(entry.status, "finished");
  assert.equal(entry.progress, 100);
  assert.equal(entry.book.title, book.title);
  assert.equal(entry.lastReadAt, undefined);
  assert.deepEqual(await getSavedBooks(), [book]);
  assert.deepEqual(await getBookmarks(book.id), bookmarks);

  await saveProgress(book.id, mark.locator, 20);
  assert.equal((await getShelf()).find(({ book: stored }) => stored.id === book.id).status, "finished");
  await saveDownload(book, file);
  const reopened = (await getReadingCopy(book.id)).entry;
  assert.equal(reopened.status, "downloaded");
  assert.equal(reopened.progress, 0);
  assert.equal(reopened.locator, undefined);
  assert.equal(reopened.lastReadAt, undefined);
  assert.deepEqual(await getSavedBooks(), [book]);
  assert.deepEqual(await getBookmarks(book.id), bookmarks);
  assert.equal(await completeBook(book.id, beforeFinish.entry.revision), false);
  assert.equal((await getDownload(book.id))?.size, 4);
});

test("restoring a portable shelf preserves metadata and requires re-downloading the EPUB", async () => {
  const restoredBook = { ...book, id: "bn-8892", rights: "https://creativecommons.org/licenses/by-sa/4.0/" };
  const done = { ...restoredBook, id: "bn-8893" };
  const mark = { bookId: restoredBook.id, locator: "epubcfi(/6/4)", percentage: 35, positionFingerprint: "edition-123", createdAt: 100 };
  const backup = { format: "bookshelf-backup", version: 1, saved: [restoredBook], bookmarks: [mark], reading: [
    { book: restoredBook, status: "reading", progress: 35, locator: mark.locator, updatedAt: 200 },
    { book: done, status: "finished", progress: 100, updatedAt: 300 },
  ] };
  const portable = parseShelfBackup(JSON.stringify(backup));
  assert.deepEqual(JSON.parse(JSON.stringify(portable)), backup);
  await shelf.restoreShelfBackup(portable);
  assert.ok((await getSavedBooks()).some(({ id }) => id === restoredBook.id));
  assert.equal(await getReadingCopy(restoredBook.id), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(await getBookmarks(restoredBook.id))), [mark]);
  assert.equal((await getShelf()).find(entry => entry.book.id === done.id)?.status, "finished");
  assert.equal((await getShelf()).find(entry => entry.book.id === restoredBook.id)?.status, "needs-download");
  await saveDownload(restoredBook, new Blob(["downloaded afterward"]));
  const copy = await getReadingCopy(restoredBook.id);
  assert.equal(copy.entry.progress, 35);
  assert.equal(copy.entry.locator, mark.locator);
  await shelf.restoreShelfBackup(backup);
  assert.equal(await (await getDownload(restoredBook.id)).text(), "downloaded afterward");
  assert.deepEqual(JSON.parse(JSON.stringify(await getBookmarks(restoredBook.id))), [mark]);
  const exported = await shelf.readShelfBackup();
  const exportedProgress = exported.reading.find(entry => entry.book.id === restoredBook.id);
  assert.equal(exportedProgress.progress, 35);
  assert.equal("revision" in exportedProgress, false);
  assert.equal("size" in exportedProgress, false);
});

test("a newer restored position keeps local EPUB data and invalidates stale reader writes", async () => {
  const local = { ...book, id: "bn-8894" };
  await saveDownload(local, new Blob(["keep the file"]));
  const before = (await getReadingCopy(local.id)).entry;
  await shelf.restoreShelfBackup({ format: "bookshelf-backup", version: 1, saved: [], bookmarks: [], reading: [
    { book: local, status: "reading", progress: 62, locator: "epubcfi(/6/8)", updatedAt: 600 },
  ] });
  await saveProgress(local.id, "epubcfi(/6/4)", 35, before.revision);
  const after = await getReadingCopy(local.id);
  assert.equal(after.entry.progress, 62);
  assert.equal(after.entry.locator, "epubcfi(/6/8)");
  assert.equal(await after.file.text(), "keep the file");
});

test("newer finished history is restored over an older reading position and the EPUB can be read again", async () => {
  const local = { ...book, id: "bn-8896" };
  await saveDownload(local, new Blob(["previous download"]));
  const old = (await getReadingCopy(local.id)).entry;
  await saveProgress(local.id, "epubcfi(/6/8)", 72, old.revision);
  const progress = (await getReadingCopy(local.id)).entry;
  await shelf.restoreShelfBackup({ format: "bookshelf-backup", version: 1, saved: [], bookmarks: [], reading: [
    { book: local, status: "finished", progress: 100, updatedAt: progress.updatedAt + 1 },
  ] });
  assert.equal((await getShelf()).find(entry => entry.book.id === local.id)?.status, "finished");
  assert.equal(await getReadingCopy(local.id), undefined);
  assert.equal(await (await getDownload(local.id)).text(), "previous download");
  assert.equal(await shelf.reuseFinishedDownload(local.id), true);
  const copy = await getReadingCopy(local.id);
  assert.equal(copy.entry.progress, 0);
  assert.equal(await copy.file.text(), "previous download");
});

test("bookmarks with the same CFI from different editions can coexist after restoring a backup", async () => {
  const original = { bookId: "bn-8897", locator: "epubcfi(/6/2)", percentage: 10, positionFingerprint: "first-edition" };
  const next = { ...original, percentage: 12, positionFingerprint: "next-edition", createdAt: 100 };
  await saveBookmark(original);
  await shelf.restoreShelfBackup(parseShelfBackup(JSON.stringify({
    format: "bookshelf-backup", version: 1, saved: [], reading: [], bookmarks: [next, { ...original, createdAt: 50 }],
  })));
  assert.deepEqual((await getBookmarks(original.bookId)).map(mark => mark.positionFingerprint), ["first-edition", "next-edition"]);
  await removeBookmark(original.bookId, original.locator, original.positionFingerprint);
  assert.equal((await getBookmarks(original.bookId))[0].positionFingerprint, "next-edition");
});

test("backup preview rejects unsafe links, duplicate entries and invalid bookmark data", () => {
  const local = { ...book, id: "bn-8895", rights: "https://creativecommons.org/licenses/by-sa/4.0/" };
  const backup = { format: "bookshelf-backup", version: 1, saved: [local], reading: [], bookmarks: [] };
  for (const invalid of [
    { saved: [{ ...local, sourceUrl: "javascript:alert(1)" }] },
    { saved: [local, local] },
    { bookmarks: [{ bookId: local.id, locator: "not a CFI", percentage: 30, createdAt: 100 }] },
  ]) {
    assert.throws(() => parseShelfBackup(JSON.stringify({ ...backup, ...invalid })), /valid Bookshelf backup/);
  }
});
