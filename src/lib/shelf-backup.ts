import type { Book } from "./catalog";
import type { ReadingHighlight } from "./reading-log";
import type { ReadingBookmark, ShelfEntry } from "./shelf";

type ReadingMetadata = Pick<ShelfEntry, "book" | "progress" | "locator" | "updatedAt" | "lastReadAt"> & {
  status: "reading" | "finished";
};

export type ShelfBackup = {
  format: "bookshelf-backup";
  version: 1;
  reading: ReadingMetadata[];
  saved: Book[];
  bookmarks: ReadingBookmark[];
  // Missing from backups made before highlights existed.
  highlights?: ReadingHighlight[];
};

const idPattern = /^(?:g|bn)-[1-9]\d{0,8}$/;
const invalidBackup = "Choose a valid Bookshelf backup file.";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function url(value: unknown, local = false) {
  if (typeof value !== "string") return false;
  if (local && /^\/covers\/[\w.-]+$/.test(value)) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function book(value: unknown): Book {
  if (!record(value)) throw new Error(invalidBackup);
  const { id, title, author, language, source, sourceUrl, rights, cover, description, subjects } = value;
  if (typeof id !== "string" || !idPattern.test(id) || typeof title !== "string" || !title.trim() ||
      typeof author !== "string" || typeof language !== "string" || !language.trim() ||
      (source !== "gutenberg" && source !== "wikisource") ||
      source !== (id.startsWith("g-") ? "gutenberg" : "wikisource") ||
      typeof sourceUrl !== "string" || !url(sourceUrl) || typeof rights !== "string" || !url(rights) ||
      (cover !== undefined && (typeof cover !== "string" || !url(cover, true))) ||
      (description !== undefined && typeof description !== "string") ||
      (subjects !== undefined && (!Array.isArray(subjects) || !subjects.every((subject) => typeof subject === "string")))) {
    throw new Error(invalidBackup);
  }
  return { id, title, author, language, source, sourceUrl, rights, cover, description, subjects };
}

function date(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function percentage(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function locator(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("epubcfi(") && value.endsWith(")");
}

function reading(value: unknown): ReadingMetadata {
  if (!record(value)) throw new Error(invalidBackup);
  const { status, progress, updatedAt, lastReadAt } = value;
  if ((status !== "reading" && status !== "finished") || !percentage(progress) || !date(updatedAt) ||
      (lastReadAt !== undefined && !date(lastReadAt)) ||
      (value.locator !== undefined && !locator(value.locator)) || (status === "finished" && progress !== 100)) {
    throw new Error(invalidBackup);
  }
  return { book: book(value.book), status, progress, locator: value.locator, updatedAt, lastReadAt };
}

function bookmark(value: unknown): ReadingBookmark {
  if (!record(value)) throw new Error(invalidBackup);
  const { bookId, locator: position, percentage: progress, label, note, positionFingerprint, createdAt } = value;
  if (typeof bookId !== "string" || !idPattern.test(bookId) || !locator(position) || !percentage(progress) ||
      !date(createdAt) || (label !== undefined && typeof label !== "string") ||
      (note !== undefined && (typeof note !== "string" || note.length > 500)) ||
      (positionFingerprint !== undefined && (typeof positionFingerprint !== "string" || !positionFingerprint))) {
    throw new Error(invalidBackup);
  }
  return { bookId, locator: position, percentage: progress, label, ...(note === undefined ? {} : { note }), positionFingerprint, createdAt };
}

function highlight(value: unknown): ReadingHighlight {
  if (!record(value)) throw new Error(invalidBackup);
  const { bookId, locator: position, text, percentage: progress, label, positionFingerprint, createdAt } = value;
  if (typeof bookId !== "string" || !idPattern.test(bookId) || !locator(position) || !percentage(progress) || !date(createdAt) ||
      typeof text !== "string" || !text.trim() || text.length > 2000 || (label !== undefined && typeof label !== "string") ||
      (positionFingerprint !== undefined && (typeof positionFingerprint !== "string" || !positionFingerprint))) {
    throw new Error(invalidBackup);
  }
  return { bookId, locator: position, text, percentage: progress, label, positionFingerprint, createdAt };
}

function readUnique<T>(array: unknown, parse: (value: unknown) => T, key: (value: T) => string) {
  if (!Array.isArray(array)) throw new Error(invalidBackup);
  const entries = array.map(parse);
  if (new Set(entries.map(key)).size !== entries.length) throw new Error(invalidBackup);
  return entries;
}

export function parseShelfBackup(raw: string): ShelfBackup {
  const value: unknown = JSON.parse(raw);
  if (!record(value) || value.format !== "bookshelf-backup" || value.version !== 1) throw new Error(invalidBackup);
  return {
    format: value.format,
    version: value.version,
    reading: readUnique(value.reading, reading, item => item.book.id),
    saved: readUnique(value.saved, book, item => item.id),
    bookmarks: readUnique(value.bookmarks, bookmark, item => JSON.stringify([item.bookId, item.locator, item.positionFingerprint ?? ""])),
    ...(value.highlights === undefined ? {} : {
      highlights: readUnique(value.highlights, highlight, item => JSON.stringify([item.bookId, item.locator, item.positionFingerprint ?? ""])),
    }),
  };
}
