import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openDB } from "idb";
import { getBookmarks } from "../src/lib/shelf.ts";

test("opening a version-two shelf migrates both legacy bookmarks and edition fingerprints", async () => {
  const old = await openDB("bookshelf", 2, {
    upgrade(db) {
      db.createObjectStore("shelf");
      db.createObjectStore("files");
      db.createObjectStore("saved");
      db.createObjectStore("bookmarks", { keyPath: ["bookId", "locator"] }).createIndex("bookId", "bookId");
    },
  });
  const legacy = { bookId: "g-84", locator: "epubcfi(/6/2)", percentage: 10, createdAt: 10 };
  const editionAware = { ...legacy, locator: "epubcfi(/6/4)", positionFingerprint: "first", createdAt: 20 };
  await old.add("bookmarks", legacy);
  await old.add("bookmarks", editionAware);
  old.close();

  assert.deepEqual(await getBookmarks(legacy.bookId), [editionAware, legacy]);
  const upgraded = await openDB("bookshelf");
  try {
    assert.equal(upgraded.version, 3);
    assert.ok(!upgraded.objectStoreNames.contains("bookmarks"));
  } finally {
    upgraded.close();
  }
});
