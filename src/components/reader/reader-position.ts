import type { Book, EpubCFI } from "epubjs";

interface PageEdge {
  index: number;
  displayed: { page: number; total: number };
}

export function readPagePosition(start: PageEdge, end: PageEdge, readableSpine: readonly number[]) {
  const startSection = readableSpine.indexOf(start.index);
  const atStart = startSection === 0 && start.displayed.page === 1;
  const atEnd =
    end.index === readableSpine.at(-1) &&
    end.displayed.total > 0 &&
    end.displayed.page >= end.displayed.total;

  if (startSection === -1) return { atStart, atEnd, percentage: null };

  const sectionProgress = (start.displayed.page - 1) / Math.max(1, start.displayed.total);
  const progress = ((startSection + sectionProgress) / readableSpine.length) * 100;
  const percentage = atEnd ? 100 : Math.min(99, Math.max(0, Math.round(progress)));

  return { atStart, atEnd, percentage };
}

export function fingerprintBookmarkPosition(range: Range | null | undefined) {
  if (!range) return undefined;
  const anchor = range.startContainer;
  const element = anchor.nodeType === 1 ? anchor as Element : anchor.parentElement;
  const block = element?.closest("p, li, blockquote, dd, dt, td, th, figcaption, h1, h2, h3, h4, h5, h6") ?? element;
  const text = block?.textContent?.replace(/\s+/g, " ").trim();
  const content = text || block?.outerHTML;
  if (!content) return undefined;

  // A local checksum lets us recognize the passage even when a replacement edition reuses this CFI.
  let checksum = 2166136261;
  for (let index = 0; index < content.length; index++) {
    checksum = Math.imul(checksum ^ content.charCodeAt(index), 16777619);
  }
  return `${content.length}:${(checksum >>> 0).toString(16)}`;
}

export async function canOpenBookmark(book: Pick<Book, "section" | "getRange">, locator: string, fingerprint?: string) {
  if (!locator.startsWith("epubcfi(") || !locator.endsWith(")")) return false;
  try {
    const section = book.section(locator);
    // EPUB.js looks up a chapter by spine index, which can refer to another chapter in a replacement file.
    if (!section || !locator.startsWith(`epubcfi(${section.cfiBase}!`)) return false;
    const range = await book.getRange(locator);
    return Boolean(range && (!fingerprint || fingerprintBookmarkPosition(range) === fingerprint));
  } catch {
    return false;
  }
}

export function isBookmarkOnPage(locator: string, start: string, end: string, compare: EpubCFI["compare"]) {
  if (locator === start) return true;
  const chapter = start.slice(0, start.indexOf("!") + 1);
  if (!chapter || !locator.startsWith(chapter) || !locator.endsWith(")")) return false;
  try {
    return compare(locator, start) >= 0 && compare(locator, end) < 0;
  } catch {
    return false;
  }
}
