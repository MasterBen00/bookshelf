import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export interface ReadingHighlight {
  bookId: string;
  // An EPUB CFI range.
  locator: string;
  text: string;
  percentage: number;
  label?: string;
  positionFingerprint?: string;
  createdAt: number;
}

export interface ReadingDay {
  day: string;
  milliseconds: number;
}

interface ReadingLog extends DBSchema {
  highlights: {
    key: [string, string, string];
    value: ReadingHighlight;
    indexes: { bookId: string };
  };
  days: { key: string; value: ReadingDay };
}

export const maxHighlightText = 2000;

let connection: Promise<IDBPDatabase<ReadingLog>> | undefined;

// Kept apart from the "bookshelf" database, so existing shelves, files and bookmarks need no upgrade.
function database() {
  connection ??= openDB<ReadingLog>("bookshelf-reading-log", 1, {
    upgrade(db) {
      db.createObjectStore("highlights").createIndex("bookId", "bookId");
      db.createObjectStore("days", { keyPath: "day" });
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

function highlightKey({ bookId, locator, positionFingerprint }: Pick<ReadingHighlight, "bookId" | "locator" | "positionFingerprint">): [string, string, string] {
  return [bookId, locator, positionFingerprint ?? ""];
}

export async function getHighlights(bookId: string): Promise<ReadingHighlight[]> {
  const items = await (await database()).getAllFromIndex("highlights", "bookId", bookId);
  return items.sort((left, right) => right.createdAt - left.createdAt);
}

export async function getAllHighlights(): Promise<ReadingHighlight[]> {
  return (await database()).getAll("highlights");
}

// Adds highlights that are not stored yet and keeps the ones that are.
export async function addHighlights(items: ReadingHighlight[]): Promise<void> {
  if (!items.length) return;
  const transaction = (await database()).transaction("highlights", "readwrite");
  await Promise.all([
    ...items.map(async (item) => {
      const key = highlightKey(item);
      if (await transaction.store.getKey(key) === undefined) await transaction.store.add(item, key);
    }),
    transaction.done,
  ]);
}

export async function removeHighlight(item: Pick<ReadingHighlight, "bookId" | "locator" | "positionFingerprint">): Promise<void> {
  await (await database()).delete("highlights", highlightKey(item));
}

export async function addReadingTime(day: string, milliseconds: number): Promise<void> {
  if (!(milliseconds > 0)) return;
  const transaction = (await database()).transaction("days", "readwrite");
  const existing = await transaction.store.get(day);
  await Promise.all([
    transaction.store.put({ day, milliseconds: (existing?.milliseconds ?? 0) + milliseconds }),
    transaction.done,
  ]);
}

export async function getReadingDays(): Promise<ReadingDay[]> {
  return (await database()).getAll("days");
}
