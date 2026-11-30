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
}

interface ShelfDatabase extends DBSchema {
  shelf: { key: string; value: ShelfEntry };
  files: { key: string; value: Blob };
}

let connection: Promise<IDBPDatabase<ShelfDatabase>> | undefined;

function database() {
  connection ??= openDB<ShelfDatabase>("bookshelf", 1, {
    upgrade(db) {
      db.createObjectStore("shelf");
      db.createObjectStore("files");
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
  const previous = await shelf.get(book.id);
  const entry: ShelfEntry = {
    book,
    status: "downloaded",
    progress: previous?.status === "downloaded" ? previous.progress : 0,
    locator: previous?.status === "downloaded" ? previous.locator : undefined,
    size: file.size,
    revision: crypto.randomUUID(),
    updatedAt: Date.now(),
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
    await transaction.store.put({
      ...entry,
      locator,
      progress: Number.isFinite(progress) ? Math.min(100, Math.max(0, Math.round(progress))) : entry.progress,
      updatedAt: Date.now(),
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
      shelf.put({ ...entry, status: "finished", progress: 100, size: 0, locator: undefined, updatedAt: Date.now() }, id),
      transaction.objectStore("files").delete(id),
      transaction.done,
    ]);
    return true;
  }
  await transaction.done;
  return false;
}
