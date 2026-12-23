import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openDB } from "idb";
import * as log from "../src/lib/reading-log.ts";
import { createReadingClock, idleAfter, localDay, readableMinutes, summarizeReading } from "../src/lib/reading-time.ts";
import { completeBook, getBookmarks, getReadingCopy, saveBookmark, saveDownload } from "../src/lib/shelf.ts";
import { parseShelfBackup } from "../src/lib/shelf-backup.ts";

const book = {
  id: "bn-98", title: "বই", author: "লেখক", language: "bn", source: "wikisource",
  sourceUrl: "https://bn.wikisource.org/", rights: "https://creativecommons.org/licenses/by-sa/4.0/",
};
const highlight = {
  bookId: book.id, locator: "epubcfi(/6/4!/4/2,/1:0,/1:12)", text: "একটি বাক্য", percentage: 12, positionFingerprint: "20:abc", createdAt: 100,
};
const minute = 60_000;

test("adding highlights leaves an existing version-three shelf untouched", async () => {
  const mark = { bookId: book.id, locator: "epubcfi(/6/2)", percentage: 5, positionFingerprint: "x" };
  await saveDownload(book, new Blob(["epub"]));
  await saveBookmark(mark);
  const before = [(await getReadingCopy(book.id)).entry, await getBookmarks(book.id)];
  await log.addHighlights([highlight]);
  await log.addReadingTime("2026-12-01", minute);
  assert.deepEqual([(await getReadingCopy(book.id)).entry, await getBookmarks(book.id)], before);
  const shelf = await openDB("bookshelf");
  assert.equal(shelf.version, 3);
  assert.deepEqual([...shelf.objectStoreNames], ["editionBookmarks", "files", "saved", "shelf"]);
  shelf.close();
});

test("highlights stay after finishing a book, ignore duplicates and can be removed", async () => {
  await log.addHighlights([{ ...highlight, text: "changed", createdAt: 500 }, { ...highlight, locator: "epubcfi(/6/4!/4/4,/1:0,/1:3)", createdAt: 200 }]);
  assert.equal(await completeBook(book.id), true);
  const items = await log.getHighlights(book.id);
  assert.deepEqual(items.map(({ createdAt }) => createdAt), [200, 100]);
  assert.deepEqual(items[1], highlight);
  await log.removeHighlight(items[0]);
  assert.deepEqual(await log.getHighlights(book.id), [highlight]);
  assert.deepEqual(await log.getHighlights("bn-1"), []);
});

test("backups carry highlights and older backups still load", () => {
  const old = { format: "bookshelf-backup", version: 1, reading: [], saved: [], bookmarks: [] };
  assert.equal("highlights" in parseShelfBackup(JSON.stringify(old)), false);
  const current = { ...old, highlights: [highlight] };
  assert.deepEqual(JSON.parse(JSON.stringify(parseShelfBackup(JSON.stringify(current)))), current);
  for (const highlights of [[highlight, highlight], [{ ...highlight, text: " " }], [{ ...highlight, locator: "x" }], {}]) {
    assert.throws(() => parseShelfBackup(JSON.stringify({ ...old, highlights })), /valid Bookshelf backup/);
  }
});

test("reading time counts only while visible and active", () => {
  const clock = createReadingClock(0);
  assert.equal(clock.check(15_000, true), 15_000);
  assert.equal(clock.check(20_000, false), 5_000);
  assert.equal(clock.check(50_000, true), 0);
  assert.equal(clock.check(60_000, true), 10_000);
  assert.equal(clock.check(60_000 + 8 * 60 * minute, true), 0);

  const idle = createReadingClock(0);
  let total = 0;
  for (let at = 15_000; at <= 10 * minute; at += 15_000) total += idle.check(at, true);
  assert.equal(total, idleAfter);
  idle.activity(10 * minute);
  assert.equal(idle.check(10 * minute + 15_000, true), 15_000);
  assert.equal(idle.check(10 * minute, true), 0);
});

test("reading time adds up per local day and summarizes days of at least a minute", async () => {
  await Promise.all([log.addReadingTime("2026-12-02", 40_000), log.addReadingTime("2026-12-02", 40_000), log.addReadingTime("2026-12-03", 1_000)]);
  await log.addReadingTime("2026-12-04", 0);
  const days = await log.getReadingDays();
  assert.deepEqual(days.map(({ day }) => day), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.deepEqual(summarizeReading(days), { minutes: 2, days: 2 });
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.deepEqual([readableMinutes(59), readableMinutes(125)], ["59 min", "2 hr 5 min"]);
});
