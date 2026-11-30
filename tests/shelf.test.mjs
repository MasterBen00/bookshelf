import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { completeBook, getDownload, getReadingCopy, getShelf, saveDownload, saveProgress } from "../src/lib/shelf.ts";

const book = {
  id: "test-bn",
  title: "বাংলা বই",
  author: "লেখক",
  language: "bn",
  source: "wikisource",
  sourceUrl: "https://bn.wikisource.org/",
  rights: "CC BY-SA",
};

test("finishing removes the file and preserves a history entry", async () => {
  const file = new Blob(["epub"], { type: "application/epub+zip" });
  await saveDownload(book, file);
  assert.equal((await getDownload(book.id))?.size, 4);
  await saveProgress(book.id, "epubcfi(/6/2)", 44);
  assert.equal((await getShelf())[0].progress, 44);
  const beforeFinish = await getReadingCopy(book.id);
  assert.ok(beforeFinish);
  assert.equal(await completeBook(book.id, beforeFinish.entry.revision), true);
  assert.equal(await getDownload(book.id), undefined);
  const entry = (await getShelf())[0];
  assert.equal(entry.status, "finished");
  assert.equal(entry.progress, 100);
  assert.equal(entry.book.title, book.title);
  await saveProgress(book.id, "epubcfi(/6/2)", 20);
  assert.equal((await getShelf())[0].status, "finished");
  await saveDownload(book, file);
  assert.equal((await getShelf())[0].status, "downloaded");
  assert.equal((await getShelf())[0].progress, 0);
  assert.equal(await completeBook(book.id, beforeFinish.entry.revision), false);
  assert.equal((await getDownload(book.id))?.size, 4);
});
