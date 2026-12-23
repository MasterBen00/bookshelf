"use client";

import dynamic from "next/dynamic";
import { BookOpen, Compass, LibraryBig, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { BookDetails } from "@/components/book-details";
import { Discover } from "@/components/discover";
import { ReadingNow } from "@/components/reading-now";
import { ShelfList, type ShelfView } from "@/components/shelf-list";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import type { Book } from "@/lib/catalog";
import { getNavigation, initialNavigation, readerBookId, subscribeNavigation } from "@/lib/navigation";
import {
  completeBook, getBookmarks, getReadingCopy, getSavedBooks, getShelf, removeBookmark, reuseFinishedDownload,
  saveBookmark, saveBookmarkNote, saveDownload, saveProgress, setBookSaved, shelfUpgradeBlockedEvent, type ReadingBookmark, type ShelfEntry,
} from "@/lib/shelf";
import { addHighlights, getHighlights, removeHighlight, type ReadingHighlight } from "@/lib/reading-log";
import { useColorMode } from "@/lib/theme";
import type { ShelfBackup } from "@/lib/shelf-backup";

const BookReader = dynamic(() => import("@/components/reader/book-reader"), {
  ssr: false,
  loading: () => <p role="status" className="reader-loading">Opening book…</p>,
});

type ReadingCopy = { id: string; copy?: { entry: ShelfEntry; file: Blob }; bookmark?: ReadingBookmark };
type BookmarkInput = Omit<ReadingBookmark, "createdAt">;

const navigation = [
  { id: "discover", label: "Discover", icon: Compass },
  { id: "reading-now", label: "Reading Now", icon: BookOpen },
  { id: "shelf", label: "My Shelf", icon: LibraryBig },
] as const;

const noBookmarks: ReadingBookmark[] = [];
const noHighlights: ReadingHighlight[] = [];

function notifyShelfChange() {
  if (!("BroadcastChannel" in window)) return;
  const updates = new BroadcastChannel("bookshelf-changes");
  updates.postMessage("changed");
  updates.close();
}

function waitForOfflineShell() {
  if (!("serviceWorker" in navigator)) return Promise.resolve(false);
  const workers = navigator.serviceWorker;
  if (workers.controller) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const timeout = window.setTimeout(() => finish(false), 12_000);
    function finish(ready: boolean) {
      window.clearTimeout(timeout);
      workers.removeEventListener("controllerchange", onChange);
      resolve(ready);
    }
    function onChange() {
      if (workers.controller) finish(true);
    }
    workers.addEventListener("controllerchange", onChange);
    onChange();
  });
}

export function Bookshelf() {
  const hash = useSyncExternalStore(subscribeNavigation, getNavigation, initialNavigation);
  const shelfView: ShelfView = hash === "#shelf=saved" ? "saved" : hash === "#shelf=finished" ? "finished" : hash === "#shelf=needs-download" ? "needs-download" : "downloaded";
  const view = hash === "#reading-now" ? "reading-now" : /^#shelf(?:=saved|=finished|=needs-download)?$/.test(hash) ? "shelf" : "discover";
  const readingId = readerBookId(hash);
  const theme = useColorMode();
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = useRef(false);
  const downloads = useRef(new Set<string>());
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const initialBookmark = useRef<ReadingBookmark>(undefined);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [shelf, setShelf] = useState<{ entries: ShelfEntry[]; saved: Book[] }>();
  const [reading, setReading] = useState<ReadingCopy>();
  const [detail, setDetail] = useState<Book>();
  const [bookmarks, setBookmarks] = useState(new Map<string, ReadingBookmark[]>());
  const [highlights, setHighlights] = useState(new Map<string, ReadingHighlight[]>());
  const bookmarkBookId = readingId ?? detail?.id;

  const refreshShelf = useCallback(() => Promise.all([getShelf(), getSavedBooks()]).then(
    ([entries, saved]) => {
      setShelf({ entries, saved });
      toast.dismiss(shelfUpgradeBlockedEvent);
    },
    () => {
      setShelf({ entries: [], saved: [] });
      toast.error("This browser could not open your shelf.", { id: "shelf-error" });
    },
  ), []);

  const refreshBookmarks = useCallback(async (bookId: string) => {
    const items = await getBookmarks(bookId);
    setBookmarks((stored) => new Map(stored).set(bookId, items));
  }, []);

  const refreshHighlights = useCallback(async (bookId: string) => {
    const items = await getHighlights(bookId);
    setHighlights((stored) => new Map(stored).set(bookId, items));
  }, []);

  useEffect(() => {
    function showUpgradeNotice() {
      toast.info("Close older Bookshelf tabs to open your updated shelf.", { id: shelfUpgradeBlockedEvent, duration: Infinity });
    }
    window.addEventListener(shelfUpgradeBlockedEvent, showUpgradeNotice);
    return () => window.removeEventListener(shelfUpgradeBlockedEvent, showUpgradeNotice);
  }, []);

  useEffect(() => {
    if (!readingId) void refreshShelf();
  }, [readingId, refreshShelf]);

  useEffect(() => {
    let active = true;
    async function loadBookmarks() {
      if (!bookmarkBookId) return;
      try {
        const items = await getBookmarks(bookmarkBookId);
        if (active) setBookmarks((stored) => new Map(stored).set(bookmarkBookId, items));
      } catch {
        if (active) toast.error("Your bookmarks couldn’t be opened.", { id: "bookmark-error" });
      }
    }
    async function loadHighlights() {
      if (!bookmarkBookId) return;
      try {
        const items = await getHighlights(bookmarkBookId);
        if (active) setHighlights((stored) => new Map(stored).set(bookmarkBookId, items));
      } catch {
        if (active) toast.error("Your highlights couldn’t be opened.", { id: "highlight-error" });
      }
    }
    function refresh() {
      void refreshShelf();
      void loadBookmarks();
      void loadHighlights();
    }
    void loadBookmarks();
    void loadHighlights();
    const updates = "BroadcastChannel" in window ? new BroadcastChannel("bookshelf-changes") : undefined;
    updates?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      updates?.close();
      window.removeEventListener("focus", refresh);
    };
  }, [bookmarkBookId, refreshShelf]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        toast.error("The offline reader could not be prepared. Reload the page to retry.");
      });
    }
  }, []);

  useEffect(() => {
    if (view === "discover" && !readingId && focusSearch.current) {
      focusSearch.current = false;
      searchRef.current?.focus();
    }
  }, [view, readingId]);

  useEffect(() => {
    if (!readingId) return;
    let active = true;
    const bookmark = initialBookmark.current?.bookId === readingId ? initialBookmark.current : undefined;
    getReadingCopy(readingId).then((copy) => {
      if (!active) return;
      toast.dismiss(shelfUpgradeBlockedEvent);
      initialBookmark.current = undefined;
      setReading({ id: readingId, copy, bookmark });
    }).catch(() => {
      if (!active) return;
      initialBookmark.current = undefined;
      setReading({ id: readingId });
    });
    return () => { active = false; };
  }, [readingId]);

  useEffect(() => subscribeNavigation(() => {
    setReading(undefined);
    setDetail(undefined);
  }), []);

  const activeCopy = reading?.id === readingId ? reading?.copy : undefined;
  const marks = bookmarkBookId ? bookmarks.get(bookmarkBookId) : undefined;
  const bookHighlights = bookmarkBookId ? highlights.get(bookmarkBookId) : undefined;

  async function download(book: Book) {
    if (downloads.current.has(book.id)) return false;
    downloads.current.add(book.id);
    setPending(new Set(downloads.current));
    const controller = new AbortController();
    let downloadTimeout: number | undefined;
    try {
      if (await reuseFinishedDownload(book.id)) {
        await refreshShelf();
        notifyShelfChange();
        return true;
      }
      const shellReady = waitForOfflineShell();
      downloadTimeout = window.setTimeout(() => controller.abort(), 30_000);
      const response = await fetch("/api/download?" + new URLSearchParams({ id: book.id }), {
        signal: controller.signal,
        cache: "no-store",
      });
      window.clearTimeout(downloadTimeout);
      if (!response.ok) throw new Error("Download request failed");
      downloadTimeout = window.setTimeout(() => controller.abort(), 10 * 60_000);
      const file = await response.blob();
      const prefix = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      if (prefix.length !== 4 || prefix[0] !== 80 || prefix[1] !== 75 || prefix[2] !== 3 || prefix[3] !== 4) {
        throw new Error("Invalid EPUB download");
      }
      const canReadOffline = await shellReady;
      await saveDownload(book, file);
      await refreshShelf();
      notifyShelfChange();
      if (canReadOffline) {
        toast.success("Download saved for offline reading");
      } else {
        toast.success("Download saved", { description: "Reopen Bookshelf while connected to prepare the offline reader." });
      }
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "QuotaExceededError") {
        toast.error("This device is out of browser storage.");
      } else {
        toast.error(navigator.onLine ? "The book couldn’t be downloaded. Please try again." : "Connect to the internet to download this book.");
      }
      return false;
    } finally {
      window.clearTimeout(downloadTimeout);
      downloads.current.delete(book.id);
      setPending(new Set(downloads.current));
    }
  }

  async function setSaved(book: Book, saved: boolean) {
    try {
      await setBookSaved(book, saved);
      await refreshShelf();
      notifyShelfChange();
      toast.success(saved ? "Book saved to My Shelf" : "Book removed from Saved");
    } catch {
      toast.error("The saved shelf couldn’t be updated.");
    }
  }

  const setBookmark = useCallback(async (mark: BookmarkInput, saved: boolean) => {
    if (saved) await saveBookmark(mark);
    else await removeBookmark(mark.bookId, mark.locator, mark.positionFingerprint);
    await refreshBookmarks(mark.bookId);
    notifyShelfChange();
  }, [refreshBookmarks]);

  const setHighlight = useCallback(async (highlight: ReadingHighlight, saved: boolean) => {
    if (saved) await addHighlights([highlight]);
    else await removeHighlight(highlight);
    await refreshHighlights(highlight.bookId);
    notifyShelfChange();
  }, [refreshHighlights]);

  function showDetails(book: Book, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger;
    setDetail(book);
  }

  function onShelfRestored(backup: ShelfBackup) {
    void refreshShelf();
    notifyShelfChange();
    if (backup.reading.some(({ status }) => status === "reading")) window.location.hash = "shelf=needs-download";
    else if (backup.reading.length) window.location.hash = "shelf=finished";
    else if (backup.saved.length) window.location.hash = "shelf=saved";
  }

  function openBook(book: Book, bookmark?: ReadingBookmark) {
    initialBookmark.current = bookmark;
    setDetail(undefined);
    setReading(undefined);
    window.location.hash = "read=" + book.id;
    window.scrollTo(0, 0);
  }

  async function retryDownload() {
    if (!activeCopy) return;
    const book = activeCopy.entry.book;
    if (await download(book) && readerBookId(window.location.hash) === book.id) {
      try {
        setReading({ id: book.id, copy: await getReadingCopy(book.id), bookmark: reading?.bookmark });
      } catch {
        toast.error("The replacement download couldn’t be opened.");
      }
    }
  }

  const goToShelf = useCallback(() => {
    setReading(undefined);
    window.location.hash = "shelf";
    window.scrollTo(0, 0);
  }, []);

  function openSearch() {
    if (view === "discover") {
      searchRef.current?.focus();
    } else {
      focusSearch.current = true;
      window.location.hash = "discover";
      window.scrollTo(0, 0);
    }
  }

  const updateProgress = useCallback((locator: string, percentage: number) => {
    if (!activeCopy) return;
    const { book, revision } = activeCopy.entry;
    void saveProgress(book.id, locator, percentage, revision).then(notifyShelfChange, () => {
      toast.error("Your reading position couldn’t be saved.", { id: "progress-error" });
    });
  }, [activeCopy]);

  const finish = useCallback(async () => {
    if (!activeCopy) return;
    const removed = await completeBook(activeCopy.entry.book.id, activeCopy.entry.revision);
    await refreshShelf();
    setReading(undefined);
    window.location.hash = removed ? "shelf=finished" : "shelf";
    window.scrollTo(0, 0);
    notifyShelfChange();
    if (removed) {
      toast.success("Book finished", { description: "The download was removed from this device." });
    } else {
      toast.info("This download changed in another tab.");
    }
  }, [activeCopy, refreshShelf]);

  const list = shelf?.entries ?? [];
  const saved = shelf?.saved ?? [];
  const downloaded = new Set(list.filter(({ status }) => status === "downloaded").map(({ book }) => book.id));
  const retained = new Set(list.filter(({ status, size }) => status === "finished" && size > 0).map(({ book }) => book.id));
  const savedIds = new Set(saved.map(({ id }) => id));

  return (
    <>
      {readingId ? (
        activeCopy ? (
          <BookReader
            key={activeCopy.entry.revision}
            book={activeCopy.entry.book}
            file={activeCopy.file}
            locator={activeCopy.entry.locator}
            bookmarks={marks ?? noBookmarks}
            highlights={bookHighlights ?? noHighlights}
            initialBookmark={reading?.bookmark}
            onSetBookmark={setBookmark}
            onSetHighlight={setHighlight}
            onProgress={updateProgress}
            onFinish={finish}
            onBack={goToShelf}
            onRetry={retryDownload}
            retrying={pending.has(activeCopy.entry.book.id)}
          />
        ) : reading?.id === readingId ? (
          <main className="reader-loading">
            <h1>Download needed</h1>
            <p>This book’s offline copy is unavailable on this device.</p>
            <Button onClick={goToShelf}>Return to My Shelf</Button>
          </main>
        ) : (
          <p role="status" className="reader-loading">Opening book…</p>
        )
      ) : (
        <div className="site-frame">
          <a href="#main" className="skip-link" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
          <header className="site-header">
            <div className="site-header-content">
              <a href="#discover" className="wordmark" aria-label="Bookshelf home"><BookOpen strokeWidth={1.65} /> Bookshelf</a>
              <nav aria-label="Main navigation" className="primary-nav">
                {navigation.map(({ id, label, icon: Icon }) => (
                  <a href={"#" + id} key={id} aria-current={view === id ? "page" : undefined} onClick={() => window.scrollTo(0, 0)}>
                    <Icon aria-hidden="true" /> {label}
                  </a>
                ))}
              </nav>
              <Button variant="ghost" className="header-search" onClick={openSearch}><Search aria-hidden="true" /> Find a book</Button>
              <ThemeToggle />
            </div>
          </header>

          <div className="site-content">
            {view === "shelf" ? (
              <ShelfList entries={list} saved={saved} view={shelfView} busy={!shelf} pending={pending} onRead={openBook} onDownload={download} onDetails={showDetails} onRestored={onShelfRestored} />
            ) : view === "reading-now" ? (
              <ReadingNow entries={list} busy={!shelf} onRead={openBook} />
            ) : (
              <Discover
                searchRef={searchRef}
                hasDownload={(id) => downloaded.has(id)}
                hasSaved={(id) => savedIds.has(id)}
                pending={pending}
                onDownload={download}
                onRead={openBook}
                onSetSaved={setSaved}
                onDetails={showDetails}
              />
            )}

            <footer className="site-footer">
              <div>
                <p>Books from <a href="https://www.gutenberg.org/" target="_blank" rel="noreferrer">Project Gutenberg</a> and <a href="https://bn.wikisource.org/" target="_blank" rel="noreferrer">Bengali Wikisource</a>.</p>
              </div>
            </footer>
          </div>

          <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetail(undefined); }}>
            {detail && (
              <BookDetails
                book={detail}
                downloaded={downloaded.has(detail.id)}
                retained={retained.has(detail.id)}
                saved={savedIds.has(detail.id)}
                pending={pending.has(detail.id)}
                marks={marks}
                highlights={bookHighlights}
                onRestoreFocus={(event) => {
                  event.preventDefault();
                  if (detailTrigger.current?.isConnected) detailTrigger.current.focus();
                  else document.getElementById("main")?.focus();
                }}
                onRead={openBook}
                onDownload={download}
                onSetSaved={setSaved}
                onSaveBookmarkNote={async (mark, note) => {
                  await saveBookmarkNote(mark, note);
                  await refreshBookmarks(mark.bookId);
                  notifyShelfChange();
                }}
                onRemoveHighlight={(highlight) => {
                  void setHighlight(highlight, false).catch(() => toast.error("The highlight couldn’t be removed."));
                }}
                onRemoveBookmark={(mark) => {
                  void setBookmark(mark, false).catch(() => toast.error("The bookmark couldn’t be removed."));
                }}
              />
            )}
          </Dialog>
        </div>
      )}
      <Toaster theme={theme} position="bottom-center" />
    </>
  );
}
