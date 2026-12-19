import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Book } from "./catalog";
import type { ShelfBackup } from "./shelf-backup";

export interface ShelfEntry {
  book: Book;
  status: "downloaded" | "finished" | "needs-download";
  progress: number;
  locator?: string;
  size: number;
  revision: string;
  updatedAt: number;
  lastReadAt?: number;
}

export interface ReadingBookmark {
  bookId: string;
  locator: string;
  percentage: number;
  label?: string;
  note?: string;
  positionFingerprint?: string;
  createdAt: number;
}

interface ShelfDatabase extends DBSchema {
  shelf: { key: string; value: ShelfEntry };
  files: { key: string; value: Blob };
  saved: { key: string; value: Book };
  bookmarks: {
    key: [string, string];
    value: ReadingBookmark;
    indexes: { bookId: string };
  };
  editionBookmarks: {
    key: [string, string, string];
    value: ReadingBookmark;
    indexes: { bookId: string };
  };
}

let connection: Promise<IDBPDatabase<ShelfDatabase>> | undefined;

export const shelfUpgradeBlockedEvent = "bookshelf-upgrade-blocked";

function database() {
  connection ??= openDB<ShelfDatabase>("bookshelf", 3, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        db.createObjectStore("shelf");
        db.createObjectStore("files");
      }
      if (oldVersion < 2) {
        db.createObjectStore("saved");
      }
      if (oldVersion < 3) {
        const bookmarks = db.createObjectStore("editionBookmarks");
        bookmarks.createIndex("bookId", "bookId");
        if (oldVersion === 2) {
          void transaction.objectStore("bookmarks").getAll().then((previous) => Promise.all(
            previous.map(mark => bookmarks.add(mark, bookmarkKey(mark))),
          )).then(() => db.deleteObjectStore("bookmarks")).catch(() => {
            try { transaction.abort(); } catch { /* A failed write may already have aborted the upgrade. */ }
          });
        }
      }
    },
    blocked() {
      if (typeof window !== "undefined") window.dispatchEvent(new Event(shelfUpgradeBlockedEvent));
    },
    blocking(_currentVersion, _blockedVersion, event) {
      (event.target as IDBDatabase).close();
      connection = undefined;
    },
    terminated() {
      connection = undefined;
    },
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

function bookmarkKey({ bookId, locator, positionFingerprint }: Pick<ReadingBookmark, "bookId" | "locator" | "positionFingerprint">): [string, string, string] {
  return [bookId, locator, positionFingerprint ?? ""];
}

export function bookmarkIdentity(mark: Pick<ReadingBookmark, "bookId" | "locator" | "positionFingerprint">) {
  return JSON.stringify(bookmarkKey(mark));
}

export async function getShelf() {
  const db = await database();
  return (await db.getAll("shelf")).sort((left, right) => right.updatedAt - left.updatedAt);
}

export async function getSavedBooks(): Promise<Book[]> {
  return (await database()).getAll("saved");
}

export async function readShelfBackup(): Promise<ShelfBackup> {
  const db = await database();
  const transaction = db.transaction(["shelf", "saved", "editionBookmarks"]);
  const [entries, saved, bookmarks] = await Promise.all([
    transaction.objectStore("shelf").getAll(),
    transaction.objectStore("saved").getAll(),
    transaction.objectStore("editionBookmarks").getAll(),
    transaction.done,
  ]);
  return {
    format: "bookshelf-backup",
    version: 1,
    reading: entries.map(({ book, status, progress, locator, updatedAt, lastReadAt }) => ({
      book, status: status === "finished" ? "finished" : "reading", progress, locator, updatedAt, lastReadAt,
    })),
    saved,
    bookmarks,
  };
}

export async function restoreShelfBackup(backup: ShelfBackup) {
  const db = await database();
  const transaction = db.transaction(["shelf", "saved", "editionBookmarks"], "readwrite");
  const shelf = transaction.objectStore("shelf");
  const saved = transaction.objectStore("saved");
  const bookmarks = transaction.objectStore("editionBookmarks");
  await Promise.all([
    ...backup.reading.map(async ({ status, ...metadata }) => {
      const id = metadata.book.id;
      const existing = await shelf.get(id);
      if (!existing) {
        await shelf.add({
          ...metadata,
          status: status === "finished" ? "finished" : "needs-download",
          size: 0,
          revision: crypto.randomUUID(),
        }, id);
      } else if (status === "finished" && metadata.updatedAt > (existing.status === "finished" ? existing.updatedAt : readingTime(existing))) {
        await shelf.put({
          ...existing,
          status: "finished",
          progress: 100,
          locator: undefined,
          updatedAt: metadata.updatedAt,
          lastReadAt: undefined,
          revision: crypto.randomUUID(),
        }, id);
      } else if (status === "reading" && readingTime(metadata) > (existing.status === "finished" ? existing.updatedAt : readingTime(existing))) {
        await shelf.put({
          ...existing,
          status: existing.status === "finished" ? (existing.size > 0 ? "downloaded" : "needs-download") : existing.status,
          progress: metadata.progress,
          locator: metadata.locator,
          updatedAt: Math.max(existing.updatedAt, metadata.updatedAt),
          lastReadAt: readingTime(metadata),
          revision: crypto.randomUUID(),
        }, id);
      }
    }),
    ...backup.saved.map(async (book) => {
      if (await saved.getKey(book.id) === undefined) await saved.add(book, book.id);
    }),
    ...backup.bookmarks.map(async (mark) => {
      const key = bookmarkKey(mark);
      if (await bookmarks.getKey(key) === undefined) await bookmarks.add(mark, key);
    }),
    transaction.done,
  ]);
}

function readingTime(entry: Pick<ShelfEntry, "lastReadAt" | "locator" | "updatedAt">) {
  return entry.lastReadAt ?? (entry.locator ? entry.updatedAt : 0);
}

export async function setBookSaved(book: Book, saved: boolean): Promise<void> {
  const db = await database();
  if (saved) {
    await db.put("saved", book, book.id);
  } else {
    await db.delete("saved", book.id);
  }
}

export async function getBookmarks(bookId: string): Promise<ReadingBookmark[]> {
  const db = await database();
  const bookmarks = await db.getAllFromIndex("editionBookmarks", "bookId", bookId);
  return bookmarks.sort((left, right) => right.createdAt - left.createdAt);
}

export async function saveBookmark(mark: Omit<ReadingBookmark, "createdAt">): Promise<void> {
  const db = await database();
  const transaction = db.transaction("editionBookmarks", "readwrite");
  const key = bookmarkKey(mark);
  const existing = await transaction.store.getKey(key);
  if (existing) {
    await transaction.done;
    return;
  }
  await Promise.all([
    transaction.store.add({ ...mark, createdAt: Date.now() }, key),
    transaction.done,
  ]);
}

export async function saveBookmarkNote(mark: ReadingBookmark, note: string): Promise<void> {
  const db = await database();
  const transaction = db.transaction("editionBookmarks", "readwrite");
  const key = bookmarkKey(mark);
  const existing = await transaction.store.get(key);
  if (!existing) throw new Error("Bookmark was removed");
  await Promise.all([
    transaction.store.put({ ...existing, note: note.trim().slice(0, 500) || undefined }, key),
    transaction.done,
  ]);
}

export async function removeBookmark(bookId: string, locator: string, positionFingerprint?: string): Promise<void> {
  const db = await database();
  await db.delete("editionBookmarks", bookmarkKey({ bookId, locator, positionFingerprint }));
}

export async function getDownload(id: string) {
  return (await database()).get("files", id);
}

export async function getReadingCopy(id: string) {
  const db = await database();
  const transaction = db.transaction(["shelf", "files"]);
  const [entry, file] = await Promise.all([
    transaction.objectStore("shelf").get(id),
    transaction.objectStore("files").get(id),
  ]);
  return entry?.status === "downloaded" && file ? { entry, file } : undefined;
}

export async function reuseFinishedDownload(id: string) {
  const db = await database();
  const transaction = db.transaction(["shelf", "files"], "readwrite");
  const shelf = transaction.objectStore("shelf");
  const entry = await shelf.get(id);
  const file = entry?.status === "finished" ? await transaction.objectStore("files").get(id) : undefined;
  if (entry && file) {
    await shelf.put({
      ...entry,
      status: "downloaded",
      progress: 0,
      size: file.size,
      updatedAt: Date.now(),
      revision: crypto.randomUUID(),
    }, id);
  }
  await transaction.done;
  return Boolean(file);
}

export async function saveDownload(book: Book, file: Blob) {
  const db = await database();
  const transaction = db.transaction(["shelf", "files"], "readwrite");
  const shelf = transaction.objectStore("shelf");
  const existing = await shelf.get(book.id);
  const previous = existing?.status !== "finished" ? existing : undefined;
  const entry: ShelfEntry = {
    book,
    status: "downloaded",
    progress: previous?.progress ?? 0,
    locator: previous?.locator,
    size: file.size,
    revision: crypto.randomUUID(),
    updatedAt: Date.now(),
    // Version-one entries can have a saved position without a reading timestamp.
    lastReadAt: previous?.lastReadAt ?? (previous?.locator ? previous.updatedAt : undefined),
  };
  await Promise.all([
    shelf.put(entry, book.id),
    transaction.objectStore("files").put(file, book.id),
    transaction.done,
  ]);
}

export async function saveProgress(id: string, locator: string, progress: number, revision?: string) {
  const db = await database();
  const transaction = db.transaction("shelf", "readwrite");
  const entry = await transaction.store.get(id);
  if (entry?.status === "downloaded" && (revision === undefined || revision === entry.revision)) {
    const timestamp = Date.now();
    await transaction.store.put({
      ...entry,
      locator,
      progress: Number.isFinite(progress) ? Math.min(100, Math.max(0, Math.round(progress))) : entry.progress,
      updatedAt: timestamp,
      lastReadAt: timestamp,
    }, id);
  }
  await transaction.done;
}

export async function completeBook(id: string, revision?: string) {
  const db = await database();
  const transaction = db.transaction(["shelf", "files"], "readwrite");
  const shelf = transaction.objectStore("shelf");
  const entry = await shelf.get(id);
  if (entry?.status === "downloaded" && (revision === undefined || revision === entry.revision)) {
    await Promise.all([
      shelf.put({
        ...entry,
        status: "finished",
        progress: 100,
        size: 0,
        locator: undefined,
        updatedAt: Date.now(),
        lastReadAt: undefined,
      }, id),
      transaction.objectStore("files").delete(id),
      transaction.done,
    ]);
    return true;
  }
  await transaction.done;
  return false;
}
