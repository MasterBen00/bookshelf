import type { Book, Contents, EpubCFI, Location, NavItem, Rendition } from "epubjs";
import type Section from "epubjs/types/section";
import type { ReadingBookmark } from "@/lib/shelf";
import { canOpenBookmark, fingerprintBookmarkPosition, isBookmarkOnPage, readPagePosition } from "./reader-position";

export const readerThemes = {
  light: { label: "Light", paper: "#f8f6f0", ink: "#242820", link: "#37614c" },
  sepia: { label: "Sepia", paper: "#efdfc8", ink: "#3f2d22", link: "#71502d" },
  dark: { label: "Dark", paper: "#202822", ink: "#e8e3d7", link: "#a6ceb3" },
};

export type ReaderTheme = keyof typeof readerThemes;
export type ReaderPreferences = { fontSize: number; theme: ReaderTheme };
type BookmarkPosition = Pick<ReadingBookmark, "locator" | "positionFingerprint">;

export type ReaderPage = ReturnType<typeof readPagePosition> & {
  href: string;
  locator: string;
  chapter?: NavItem;
  containsBookmark: (locator: string) => boolean;
  fingerprintBookmark: (locator: string) => string | undefined;
};

type ReaderOptions = {
  host: HTMLElement;
  file: Blob;
  title: string;
  language: string;
  locator: string | undefined;
  bookmark?: BookmarkPosition;
  preferences: ReaderPreferences;
  hasOpenDialog: () => boolean;
  onPage: (page: ReaderPage) => void;
  onContents: (items: NavItem[]) => void;
  onBookmarkUnavailable: () => void;
  onError: (message: string, fatal: boolean) => void;
};

const themeStyleId = "bookshelf-reading-style";
const bengaliFontPath = "/fonts/noto-serif-bengali.woff2";
const interactive = "a[href], button, input, select, textarea, [contenteditable=true]";
const keyboardControls = "input, select, textarea, [contenteditable=true], [role=slider], [role=combobox]";

function isolatePageResources(document: Document) {
  const head = document.querySelector("head");
  if (!head) return;
  const meta = document.createElementNS("http://www.w3.org/1999/xhtml", "meta");
  const fontUrl = new URL(bengaliFontPath, window.location.origin).href;
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", [
    "default-src 'none'",
    "img-src blob: data:",
    "media-src blob: data:",
    "style-src 'unsafe-inline' blob: data:",
    `font-src ${fontUrl} blob: data:`,
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; "));
  head.prepend(meta);
}

function updatePageStyle(document: Document, language: string, preferences: ReaderPreferences) {
  const colors = readerThemes[preferences.theme];
  let style = document.getElementById(themeStyleId);

  if (!style) {
    style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
    style.id = themeStyleId;
    document.querySelector("head")?.append(style);
  }

  const family = language.startsWith("bn")
    ? '"Noto Serif Bengali", "Nirmala UI", Vrinda, Georgia, serif'
    : 'Georgia, "Noto Serif Bengali", serif';
  const fontUrl = new URL(bengaliFontPath, window.location.origin).href;

  style.textContent = `
    @font-face {
      font-family: 'Noto Serif Bengali';
      src: url('${fontUrl}') format('woff2');
      font-weight: 100 900;
      font-display: swap;
      unicode-range: U+0951-0952, U+0964-0965, U+0980-09FF, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A8F1;
    }
    html, body {
      color: ${colors.ink} !important;
      color-scheme: ${preferences.theme === "dark" ? "dark" : "light"};
    }
    html { background: ${colors.paper} !important; }
    body {
      background: transparent !important;
      font-family: ${family} !important;
      font-size: ${preferences.fontSize}px !important;
      line-height: 1.68 !important;
      text-align: start;
      overflow-wrap: break-word;
      touch-action: pan-y pinch-zoom;
    }
    body :where(p, li, blockquote, dd, dt, h1, h2, h3, h4, h5, h6) {
      font-family: inherit !important;
      color: inherit !important;
    }
    body :where(p, li, blockquote, dd, dt) { font-size: 1em !important; }
    body :where(p, li, blockquote, dd) { line-height: inherit !important; }
    body :where(h1, h2, h3, h4, h5, h6) {
      line-height: 1.25 !important;
      break-after: avoid;
    }
    body :where(a:link, a:visited) { color: ${colors.link} !important; }
    body :where(pre) { white-space: pre-wrap; }
    body :where(img, svg, video) { max-width: 100%; }
    @media (max-width: 480px) { body { line-height: 1.62 !important; } }
  `;
}

async function getReadableSpine(book: Book) {
  const chapters: Section[] = [];
  book.spine.each((section: Section) => {
    if (section.linear) chapters.push(section);
  });

  // Some EPUBs put an empty document after the last page of the book.
  while (chapters.length) {
    const chapter = chapters[chapters.length - 1];
    await chapter.load(book.load.bind(book));
    const body = chapter.document.querySelector("body")?.cloneNode(true) as Element | undefined;
    body?.querySelectorAll("script, style, template, [hidden]").forEach((element) => element.remove());
    if (body?.textContent?.trim() || body?.querySelector("img, svg, math, audio, video, object")) break;
    chapter.unload();
    chapters.pop();
  }

  return chapters.map((chapter) => chapter.index);
}

function nextFrame() {
  return new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
}

function display(rendition: Rendition, target: string | number) {
  let reportDisplayError: (error: unknown) => void;
  const failed = new Promise<never>((_, reject) => {
    reportDisplayError = reject;
    rendition.on("displayError", reportDisplayError);
  });
  const displayed = typeof target === "string" ? rendition.display(target) : rendition.display(target);

  return Promise.race([displayed, failed]).finally(() => {
    rendition.off("displayError", reportDisplayError);
  });
}

function indexChapters(book: Book, items: NavItem[], bySection: Map<number, NavItem[]>) {
  for (const item of items) {
    const section = item.href && item.label.trim() ? book.section(item.href) : null;
    if (section) {
      const chapters = bySection.get(section.index) ?? [];
      chapters.push(item);
      bySection.set(section.index, chapters);
    }
    if (item.subitems?.length) indexChapters(book, item.subitems, bySection);
  }
}

function anchorElement(document: Document, fragment: string) {
  try {
    return document.getElementById(decodeURIComponent(fragment));
  } catch {
    return document.getElementById(fragment);
  }
}

export function openReader(options: ReaderOptions) {
  const { host, title, language, hasOpenDialog, onPage, onContents, onError } = options;
  const preferences = { ...options.preferences };
  let epub: Book | undefined;
  let rendition: Rendition | undefined;
  let parseCfi: typeof EpubCFI | undefined;
  let opened: Promise<unknown> | undefined;
  let canceled = false;
  let ready = false;
  let current: Location | undefined;
  let readingLocator = options.locator;
  let readableSpine: number[] = [];
  const chaptersBySection = new Map<number, NavItem[]>();
  let observer: ResizeObserver | undefined;
  let action = Promise.resolve(false);
  let touchStart: { x: number; y: number } | undefined;
  let lastReport: { locator: string; end: string; chapter?: NavItem; percentage: number | null } | undefined;

  const mount = document.createElement("div");
  host.append(mount);

  function enqueue(operation: (view: Rendition) => Promise<void>, reportError = true) {
    if (!ready || canceled) return Promise.resolve(false);
    action = action.then(async () => {
      if (canceled || !rendition) return false;
      await operation(rendition);
      await nextFrame();
      return !canceled;
    }).catch(() => {
      if (!canceled && reportError) onError("This page could not be displayed. Try again.", false);
      return false;
    });
    return action;
  }

  function currentChapter(view: Rendition, start: Location["start"]) {
    const chapters = chaptersBySection.get(start.index);
    if (!chapters) return undefined;
    const section = view.book.section(start.index);
    let chapter: NavItem | undefined;
    let chapterLocator: string | undefined;
    for (const item of chapters) {
      const fragment = item.href.split("#")[1];
      const anchor = fragment && section.document && anchorElement(section.document, fragment);
      if (!anchor) {
        chapter ??= item;
        continue;
      }
      const anchorLocator = section.cfiFromElement(anchor);
      if (view.epubcfi.compare(anchorLocator, start.cfi) <= 0 &&
          (!chapterLocator || view.epubcfi.compare(anchorLocator, chapterLocator) >= 0)) {
        chapter = item;
        chapterLocator = anchorLocator;
      }
    }
    return chapter;
  }

  function reportLocation(location: Location) {
    if (canceled || !rendition || !location.start?.cfi || !location.end) return;
    current = location;
    const position = readPagePosition(location.start, location.end, readableSpine);
    const locator = location.start.cfi;
    const end = location.end.cfi;
    if (position.percentage !== null) readingLocator = locator;

    const view = rendition;
    const chapter = currentChapter(view, location.start);
    if (lastReport?.locator === locator && lastReport.end === end &&
        lastReport.percentage === position.percentage && lastReport.chapter === chapter) return;
    lastReport = { locator, end, chapter, percentage: position.percentage };
    const pageDocument = view.book.section(location.start.index).document;
    const cache = new Map<string, string | undefined>();
    ready = true;
    onPage({
      ...position,
      href: location.start.href,
      locator,
      chapter,
      containsBookmark: (bookmark) => isBookmarkOnPage(bookmark, locator, end, view.epubcfi.compare),
      fingerprintBookmark(bookmark) {
        if (!pageDocument || !parseCfi) return undefined;
        if (!cache.has(bookmark)) {
          try {
            cache.set(bookmark, fingerprintBookmarkPosition(new parseCfi(bookmark).toRange(pageDocument)));
          } catch {
            cache.set(bookmark, undefined);
          }
        }
        return cache.get(bookmark);
      },
    });
  }

  function turnPage(direction: "next" | "prev") {
    enqueue(async (view) => {
      if (!current) return;
      const { atStart, atEnd, percentage } = readPagePosition(current.start, current.end, readableSpine);
      if ((direction === "prev" && atStart) || (direction === "next" && atEnd)) return;

      const fromSupplement = percentage === null && readingLocator;
      const { page, total } = current.start.displayed;
      const onBoundary = direction === "next" ? page >= total : page === 1;
      if (fromSupplement && onBoundary) {
        await display(view, fromSupplement);
      } else {
        await view[direction]();
      }
    });
  }

  function handleKey(event: KeyboardEvent) {
    if (!ready || hasOpenDialog() || event.defaultPrevented || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || event.repeat ||
        (event.target as Element | null)?.closest?.(keyboardControls)) return;
    if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      turnPage("next");
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      turnPage("prev");
    }
  }

  function handleTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    touchStart = event.touches.length === 1 && touch && !(event.target as Element | null)?.closest?.(interactive)
      ? { x: touch.clientX, y: touch.clientY }
      : undefined;
  }

  function handleTouchEnd(event: TouchEvent, contents: Contents) {
    const start = touchStart;
    touchStart = undefined;
    const touch = event.changedTouches[0];
    if (!start || !touch || event.touches.length || hasOpenDialog() ||
        contents.document.getSelection()?.isCollapsed === false) return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (Math.abs(x) >= 50 && Math.abs(x) > Math.abs(y) * 1.5) turnPage(x < 0 ? "next" : "prev");
  }

  async function displayBookmark(view: Rendition, { locator, positionFingerprint }: BookmarkPosition) {
    if (!(await canOpenBookmark(view.book, locator, positionFingerprint))) throw new Error("Bookmark position is unavailable");
    if (!canceled) await display(view, locator);
  }

  async function showInitialPage(view: Rendition, start: number) {
    if (options.bookmark) {
      try {
        await displayBookmark(view, options.bookmark);
        return;
      } catch {
        if (canceled) return;
        options.onBookmarkUnavailable();
      }
    }
    try {
      await display(view, options.locator?.startsWith("epubcfi(") ? options.locator : start);
    } catch (error) {
      if (!options.locator || canceled) throw error;
      await display(view, start);
    }
  }

  async function launch() {
    const [{ default: createBook, EpubCFI }, data] = await Promise.all([import("epubjs"), options.file.arrayBuffer()]);
    if (canceled) return;
    parseCfi = EpubCFI;
    epub = createBook();
    opened = epub.open(data, "binary").then(() => epub?.opened);
    await opened;
    if (canceled || !epub) return;
    readableSpine = await getReadableSpine(epub);
    if (canceled) return;
    if (!readableSpine.length) throw new Error("No readable pages");

    const preparePage = (document: Document) => {
      isolatePageResources(document);
      updatePageStyle(document, language, preferences);
    };
    epub.spine.hooks.content.register(preparePage);
    epub.spine.each((section: Section) => {
      if (section.document) preparePage(section.document);
    });

    let width = host.clientWidth;
    let height = host.clientHeight;
    rendition = epub.renderTo(mount, {
      width,
      height,
      layout: "reflowable",
      flow: "paginated",
      spread: "none",
      resizeOnOrientationChange: false,
      allowScriptedContent: false,
    });
    rendition.hooks.content.register((contents: Contents) => {
      const frame = contents.window.frameElement;
      frame?.setAttribute("title", title);
      frame?.setAttribute("lang", language);
    });
    rendition.on("relocated", reportLocation);
    rendition.on("keydown", handleKey);
    rendition.on("touchstart", handleTouchStart);
    rendition.on("touchend", handleTouchEnd);
    window.addEventListener("keydown", handleKey);

    const book = epub;
    void book.loaded.navigation.then((navigation) => {
      if (canceled) return;
      indexChapters(book, navigation.toc, chaptersBySection);
      onContents(navigation.toc);
      if (current) reportLocation(current);
    });

    await showInitialPage(rendition, readableSpine[0]);

    if (canceled) return;
    observer = new ResizeObserver(() => {
      const nextWidth = host.clientWidth;
      const nextHeight = host.clientHeight;
      if (!nextWidth || !nextHeight || (width === nextWidth && height === nextHeight)) return;
      width = nextWidth;
      height = nextHeight;
      enqueue(async (view) => view.resize(width, height));
    });
    observer.observe(host);
  }

  const loading = launch().catch(() => {
    if (!canceled) onError("This EPUB could not be opened. Try opening it again from your shelf.", true);
  });

  function updateStyle(newPreferences: ReaderPreferences) {
    const fontSizeChanged = newPreferences.fontSize !== preferences.fontSize;
    Object.assign(preferences, newPreferences);
    epub?.spine.each((section: Section) => {
      if (section.document) updatePageStyle(section.document, language, preferences);
    });
    mount.querySelectorAll("iframe").forEach(({ contentDocument }) => {
      if (contentDocument) updatePageStyle(contentDocument, language, preferences);
    });

    if (fontSizeChanged) {
      enqueue(async (view) => {
        const locator = current?.start.cfi;
        if (!locator) return;
        view.clear();
        await display(view, locator);
      });
    }
  }

  return {
    turnPage,
    goTo(href: string) {
      enqueue(async (view) => {
        await display(view, href);
      });
    },
    goToBookmark(bookmark: BookmarkPosition) {
      return enqueue((view) => displayBookmark(view, bookmark), false);
    },
    updateStyle,
    close() {
      if (canceled) return;
      canceled = true;
      observer?.disconnect();
      window.removeEventListener("keydown", handleKey);
      rendition?.off("relocated", reportLocation);
      rendition?.off("keydown", handleKey);
      rendition?.off("touchstart", handleTouchStart);
      rendition?.off("touchend", handleTouchEnd);

      // EPUB.js keeps reporting locations until its pending render and animation frame settle.
      const settled = Promise.allSettled([loading, action]);
      void (opened ?? Promise.resolve()).catch(() => undefined).then(async () => {
        let timeout: number | undefined;
        await Promise.race([settled, new Promise<void>((resolve) => {
          timeout = window.setTimeout(resolve, 250);
        })]);
        window.clearTimeout(timeout);
        window.setTimeout(() => {
          epub?.destroy();
          mount.remove();
        }, 50);
      });
    },
  };
}
