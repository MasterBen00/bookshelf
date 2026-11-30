import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openDB } from "idb";
import * as shelf from "../src/lib/shelf.ts";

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
