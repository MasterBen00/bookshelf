import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Book } from "./catalog";

export interface ShelfEntry {
  book: Book;
  status: "downloaded" | "finished";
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
}

let connection: Promise<IDBPDatabase<ShelfDatabase>> | undefined;

export const shelfUpgradeBlockedEvent = "bookshelf-upgrade-blocked";

function database() {
  connection ??= openDB<ShelfDatabase>("bookshelf", 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore("shelf");
        db.createObjectStore("files");
      }
      if (oldVersion < 2) {
        db.createObjectStore("saved");
        const bookmarks = db.createObjectStore("bookmarks", { keyPath: ["bookId", "locator"] });
        bookmarks.createIndex("bookId", "bookId");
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

export async function getShelf() {
  const db = await database();
  return (await db.getAll("shelf")).sort((left, right) => right.updatedAt - left.updatedAt);
}

export async function getSavedBooks(): Promise<Book[]> {
  return (await database()).getAll("saved");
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
  const bookmarks = await db.getAllFromIndex("bookmarks", "bookId", bookId);
  return bookmarks.sort((left, right) => right.createdAt - left.createdAt);
}

export async function saveBookmark(mark: Omit<ReadingBookmark, "createdAt">): Promise<void> {
  const db = await database();
  const transaction = db.transaction("bookmarks", "readwrite");
  const existing = await transaction.store.get([mark.bookId, mark.locator]);
  if (existing) {
    await transaction.done;
    return;
  }
  await Promise.all([
    transaction.store.add({ ...mark, createdAt: Date.now() }),
    transaction.done,
  ]);
}

export async function removeBookmark(bookId: string, locator: string): Promise<void> {
  const db = await database();
  await db.delete("bookmarks", [bookId, locator]);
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

export async function saveDownload(book: Book, file: Blob) {
  const db = await database();
  const transaction = db.transaction(["shelf", "files"], "readwrite");
  const shelf = transaction.objectStore("shelf");
  const existing = await shelf.get(book.id);
  const previous = existing?.status === "downloaded" ? existing : undefined;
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
