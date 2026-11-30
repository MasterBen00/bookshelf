"use client";

import dynamic from "next/dynamic";
import { ArrowDownToLine, BookOpen, ExternalLink, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { BookCover } from "@/components/book-cover";
import { Discover } from "@/components/discover";
import { ShelfList } from "@/components/shelf-list";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import type { Book } from "@/lib/catalog";
import { getNavigation, initialNavigation, readerBookId, subscribeNavigation } from "@/lib/navigation";
import { completeBook, getReadingCopy, getShelf, saveDownload, saveProgress, type ShelfEntry } from "@/lib/shelf";

const BookReader = dynamic(() => import("@/components/reader/book-reader"), {
  ssr: false,
  loading: () => <p role="status" className="reader-loading">Opening book…</p>,
});

type ReadingCopy = { id: string; copy?: { entry: ShelfEntry; file: Blob } };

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
  const shelfVisible = hash === "#shelf";
  const readingId = readerBookId(hash);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = useRef(false);
  const downloads = useRef(new Set<string>());
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [entries, setEntries] = useState<ShelfEntry[]>();
  const [reading, setReading] = useState<ReadingCopy>();
  const [detail, setDetail] = useState<Book>();

  const refreshShelf = useCallback(() => getShelf().then(setEntries, () => {
    setEntries([]);
    toast.error("This browser could not open your shelf.");
  }), []);

  useEffect(() => {
    void refreshShelf();
    const update = new BroadcastChannel("bookshelf-changes");
    update.addEventListener("message", refreshShelf);
    window.addEventListener("focus", refreshShelf);
    return () => {
      update.close();
      window.removeEventListener("focus", refreshShelf);
    };
  }, [refreshShelf]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        toast.error("The offline reader could not be prepared. Reload the page to retry.");
      });
    }
  }, []);

  useEffect(() => {
    if (!shelfVisible && !readingId && focusSearch.current) {
      focusSearch.current = false;
      searchRef.current?.focus();
    }
  }, [shelfVisible, readingId]);

  useEffect(() => {
    if (!readingId) return;
    let active = true;
    getReadingCopy(readingId).then((copy) => {
      if (active) setReading({ id: readingId, copy });
    }).catch(() => {
      if (active) setReading({ id: readingId });
    });
    return () => { active = false; };
  }, [readingId]);

  useEffect(() => subscribeNavigation(() => setReading(undefined)), []);

  const activeCopy = reading?.id === readingId ? reading?.copy : undefined;

  function notifyShelfChange() {
    const update = new BroadcastChannel("bookshelf-changes");
    update.postMessage("changed");
    update.close();
  }

  async function download(book: Book) {
    if (downloads.current.has(book.id)) return false;
    downloads.current.add(book.id);
    setPending(new Set(downloads.current));
    const shellReady = waitForOfflineShell();
    const controller = new AbortController();
    let downloadTimeout = window.setTimeout(() => controller.abort(), 30_000);
    try {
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

  function openBook(book: Book) {
    setDetail(undefined);
    setReading(undefined);
    window.location.hash = "read=" + book.id;
    window.scrollTo(0, 0);
  }

  async function retryDownload() {
    if (!activeCopy) return;
    const book = activeCopy.entry.book;
    if (await download(book)) {
      try {
        setReading({ id: book.id, copy: await getReadingCopy(book.id) });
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
    if (shelfVisible) {
      focusSearch.current = true;
      window.location.hash = "discover";
      window.scrollTo(0, 0);
    } else {
      searchRef.current?.focus();
    }
  }

  const updateProgress = useCallback((locator: string, percentage: number) => {
    if (!activeCopy) return;
    const { book, revision } = activeCopy.entry;
    void saveProgress(book.id, locator, percentage, revision).catch(() => {
      toast.error("Your reading position couldn’t be saved.", { id: "progress-error" });
    });
  }, [activeCopy]);

  const finish = useCallback(async () => {
    if (!activeCopy) return;
    const removed = await completeBook(activeCopy.entry.book.id, activeCopy.entry.revision);
    await refreshShelf();
    notifyShelfChange();
    if (removed) {
      toast.success("Book finished", { description: "The download was removed from this device." });
    } else {
      toast.info("This download changed in another tab.");
    }
    goToShelf();
  }, [activeCopy, goToShelf, refreshShelf]);

  const list = entries ?? [];
  const downloaded = new Set(list.filter(({ status }) => status === "downloaded").map(({ book }) => book.id));

  if (readingId) {
    return (
      <>
        <Toaster theme="light" position="bottom-center" />
        {activeCopy ? (
          <BookReader
            key={activeCopy.entry.revision}
            book={activeCopy.entry.book}
            file={activeCopy.file}
            locator={activeCopy.entry.locator}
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
        )}
      </>
    );
  }

  return (
    <div className="site-frame">
      <a href="#main" className="skip-link" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <header className="site-header">
        <div className="site-header-content">
          <a href="#discover" className="wordmark" aria-label="Bookshelf home"><BookOpen strokeWidth={1.5} /> Bookshelf</a>
          <nav aria-label="Main navigation" className="primary-nav">
            <a href="#discover" aria-current={!shelfVisible ? "page" : undefined}>Discover</a>
            <a href="#shelf" aria-current={shelfVisible ? "page" : undefined}>My Shelf</a>
          </nav>
          <Button variant="ghost" size="icon" className="header-search" aria-label="Focus catalog search" onClick={openSearch}><Search /></Button>
        </div>
      </header>

      {shelfVisible ? (
        <ShelfList entries={list} busy={entries === undefined} pending={pending} onRead={openBook} onDownload={download} />
      ) : (
        <Discover
          searchRef={searchRef}
          hasDownload={(id) => downloaded.has(id)}
          pending={pending}
          onDownload={download}
          onRead={openBook}
          onDetails={(book, trigger) => {
            detailTrigger.current = trigger;
            setDetail(book);
          }}
        />
      )}

      <footer className="site-footer">
        <div>
          <span><BookOpen size={18} /> Bookshelf</span>
          <p>Books from <a href="https://www.gutenberg.org/" target="_blank" rel="noreferrer">Project Gutenberg</a> and <a href="https://bn.wikisource.org/" target="_blank" rel="noreferrer">Bengali Wikisource</a>.</p>
        </div>
      </footer>

      <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetail(undefined); }}>
        {detail && (
          <DialogContent className="book-dialog" onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (detailTrigger.current?.isConnected) detailTrigger.current.focus();
          }}>
            <div className="book-dialog-layout">
              <BookCover book={detail} />
              <div className="book-dialog-copy">
                <DialogHeader>
                  <DialogTitle lang={detail.language}>{detail.title}</DialogTitle>
                  <DialogDescription lang={detail.language}>{detail.author || "Author unlisted"}</DialogDescription>
                </DialogHeader>
                {detail.description && <p className="book-description" lang={detail.language}>{detail.description}</p>}
                <a className="source-link detail-rights" href={detail.rights} target="_blank" rel="noreferrer">License information <ExternalLink size={14} /></a>
                <a className="source-link" href={detail.sourceUrl} target="_blank" rel="noreferrer">View source edition <ExternalLink size={14} /></a>
                {downloaded.has(detail.id) ? (
                  <Button onClick={() => openBook(detail)}><BookOpen data-icon="inline-start" /> Read</Button>
                ) : (
                  <Button disabled={pending.has(detail.id)} onClick={() => download(detail)}>
                    <ArrowDownToLine data-icon="inline-start" /> {pending.has(detail.id) ? "Saving…" : "Download EPUB"}
                  </Button>
                )}
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
      <Toaster theme="light" position="bottom-center" />
    </div>
  );
}
