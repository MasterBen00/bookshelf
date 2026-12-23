"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { NavItem } from "epubjs";
import {
  ArrowLeft, ArrowRight, BookBookmark, Bookmark, BookOpen, Check, ChevronLeft, Highlighter, List, Minus, Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import type { Book } from "@/lib/catalog";
import { maxHighlightText, type ReadingHighlight } from "@/lib/reading-log";
import { bookmarkIdentity, type ReadingBookmark } from "@/lib/shelf";
import { openReader, readerThemes } from "./reader-epub";
import type { ReaderPage, ReaderPreferences, ReaderSelection, ReaderTheme } from "./reader-epub";
import { useReadingTime } from "./use-reading-time";
import styles from "./book-reader.module.css";

type ReaderProps = {
  book: Book;
  file: Blob;
  locator: string | undefined;
  bookmarks: ReadingBookmark[];
  highlights: ReadingHighlight[];
  initialBookmark?: ReadingBookmark;
  onSetBookmark: (mark: Omit<ReadingBookmark, "createdAt">, saved: boolean) => Promise<void>;
  onSetHighlight: (highlight: ReadingHighlight, saved: boolean) => Promise<void>;
  onProgress: (locator: string, percentage: number) => void;
  onFinish: () => Promise<void>;
  onBack: () => void;
  onRetry: () => Promise<void>;
  retrying: boolean;
};

const settingsKey = "bookshelf:reading-preferences";
const fontMin = 14;
const fontMax = 34;
const initialPreferences: ReaderPreferences = { fontSize: 20, theme: "light" };
const themeNames = Object.keys(readerThemes) as ReaderTheme[];
const bookmarkUnavailable = "This bookmark’s position could not be opened in this edition.";
const highlightUnavailable = "This highlight’s position could not be opened in this edition.";

function getPreferences(): ReaderPreferences {
  try {
    const preferences = JSON.parse(localStorage.getItem(settingsKey) ?? "null") as Partial<ReaderPreferences> | null;
    const fontSize = preferences?.fontSize;
    const theme = preferences?.theme;
    return {
      fontSize: typeof fontSize === "number" && fontSize >= fontMin && fontSize <= fontMax
        ? fontSize
        : initialPreferences.fontSize,
      theme: theme && Object.hasOwn(readerThemes, theme) ? theme : initialPreferences.theme,
    };
  } catch {
    return initialPreferences;
  }
}

function ContentsList({
  items, currentHref, onSelect,
}: {
  items: NavItem[];
  currentHref?: string;
  onSelect: (href: string) => void;
}) {
  return (
    <ul className={styles.chapterList}>
      {items.map((item, index) => (
        <li key={`${item.id}-${index}`}>
          {item.href ? (
            <button
              type="button"
              className={styles.chapter}
              aria-current={item.href === currentHref ? "location" : undefined}
              onClick={() => onSelect(item.href)}
            >
              {item.label.trim() || "Untitled section"}
            </button>
          ) : <span className={styles.chapter}>{item.label.trim()}</span>}
          {item.subitems?.length ? (
            <ContentsList items={item.subitems} currentHref={currentHref} onSelect={onSelect} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function BookReader({
  book, file, locator, bookmarks, highlights, initialBookmark, onSetBookmark, onSetHighlight, onProgress, onFinish, onBack, onRetry, retrying,
}: ReaderProps) {
  const { language, title } = book;
  const pageHost = useRef<HTMLDivElement>(null);
  const reader = useRef<ReturnType<typeof openReader> | null>(null);
  const bookmarkHeading = useRef<HTMLHeadingElement>(null);
  const isFinishing = useRef(false);
  const isUpdatingBookmark = useRef(false);
  const [preferences, setPreferences] = useState(getPreferences);
  const [dialog, setDialog] = useState<"contents" | "bookmarks" | "typography" | null>(null);
  const [toc, setToc] = useState<NavItem[]>([]);
  const [page, setPage] = useState<ReaderPage>();
  const [percentage, setPercentage] = useState(initialBookmark?.percentage ?? 0);
  const [fatalError, setFatalError] = useState("");
  const [actionError, setActionError] = useState("");
  const [bookmarkError, setBookmarkError] = useState("");
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [selection, setSelection] = useState<ReaderSelection>();
  const [highlightStatus, setHighlightStatus] = useState("");
  const currentPreferences = useEffectEvent(() => ({ locator, bookmark: initialBookmark, preferences }));
  const navigationDisabled = useEffectEvent(() => dialog !== null || isFinishing.current);
  const saveProgress = useEffectEvent(onProgress);
  const markActivity = useReadingTime(Boolean(page) && !fatalError);
  const reportActivity = useEffectEvent(() => markActivity());

  useEffect(() => {
    const host = pageHost.current;
    if (!host) return;

    const session = openReader({
      host,
      file,
      title,
      language,
      ...currentPreferences(),
      hasOpenDialog: () => navigationDisabled(),
      onContents: setToc,
      onPage(position) {
        setPage(position);
        setActionError("");
        if (position.percentage !== null && !isFinishing.current) {
          setPercentage(position.percentage);
          saveProgress(position.locator, position.percentage);
        }
      },
      onSelection: setSelection,
      onActivity: () => reportActivity(),
      onBookmarkUnavailable: () => setBookmarkError(bookmarkUnavailable),
      onError(message, fatal) {
        if (fatal) setFatalError(message);
        else setActionError(message);
      },
    });
    reader.current = session;

    return () => {
      reader.current = null;
      session.close();
    };
  }, [file, language, title]);

  useEffect(() => {
    reader.current?.setHighlights(highlights);
  }, [highlights, file, language, title]);

  function changePreferences(update: Partial<ReaderPreferences>) {
    const next = { ...preferences, ...update };
    setPreferences(next);
    reader.current?.updateStyle(next);
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next));
    } catch {
      // Apply settings for this reading session when browser storage is unavailable.
    }
  }

  async function finish() {
    if (isFinishing.current || !page?.atEnd) return;
    isFinishing.current = true;
    setFinishing(true);
    setActionError("");

    try {
      await onFinish();
    } catch {
      isFinishing.current = false;
      setFinishing(false);
      setActionError("The book could not be marked as finished. Try again.");
    }
  }

  const palette = readerThemes[preferences.theme];
  const themeStyle = { "--reader-paper": palette.paper, "--reader-ink": palette.ink } as CSSProperties;
  const isReady = Boolean(page) && !fatalError;
  function matchesPosition(mark: ReadingBookmark) {
    return Boolean(page?.containsBookmark(mark.locator) &&
      (!mark.positionFingerprint || mark.positionFingerprint === page.fingerprintBookmark(mark.locator)));
  }
  const currentBookmark = bookmarks.find((mark) => mark.locator === page?.locator && matchesPosition(mark)) ??
    bookmarks.find(matchesPosition);
  const chapterLabel = page?.chapter?.label.trim();
  const footerError = actionError || (dialog !== "bookmarks" ? bookmarkError : "");

  async function runBookmarkAction(action: () => Promise<void>) {
    if (isUpdatingBookmark.current) return;
    isUpdatingBookmark.current = true;
    setBookmarkBusy(true);
    setBookmarkError("");
    try {
      await action();
    } finally {
      isUpdatingBookmark.current = false;
      setBookmarkBusy(false);
    }
  }

  async function updateBookmark(mark: Omit<ReadingBookmark, "createdAt">, saved: boolean, fromList = false) {
    await runBookmarkAction(async () => {
      try {
        await onSetBookmark(mark, saved);
        if (fromList) bookmarkHeading.current?.focus();
      } catch {
        setBookmarkError(saved ? "The bookmark could not be saved. Try again." : "The bookmark could not be removed. Try again.");
      }
    });
  }

  function toggleBookmark() {
    if (!page) return;
    if (currentBookmark) {
      void updateBookmark(currentBookmark, false);
    } else {
      void updateBookmark({
        bookId: book.id,
        locator: page.locator,
        percentage,
        label: chapterLabel,
        positionFingerprint: page.fingerprintBookmark(page.locator),
      }, true);
    }
  }

  async function openBookmark(mark: ReadingBookmark, unavailable = bookmarkUnavailable) {
    await runBookmarkAction(async () => {
      const session = reader.current;
      const opened = await session?.goToBookmark(mark);
      if (reader.current !== session) return;
      if (opened) setDialog((value) => value === "bookmarks" ? null : value);
      else setBookmarkError(unavailable);
    });
  }

  async function highlightSelection() {
    if (!selection) return;
    await runBookmarkAction(async () => {
      setActionError("");
      setHighlightStatus("");
      try {
        await onSetHighlight({
          bookId: book.id,
          locator: selection.locator,
          text: selection.text.slice(0, maxHighlightText),
          percentage,
          label: chapterLabel,
          positionFingerprint: selection.positionFingerprint,
          createdAt: Date.now(),
        }, true);
        reader.current?.clearSelection();
        setSelection(undefined);
        setHighlightStatus("Highlight saved.");
      } catch {
        setActionError("The highlight could not be saved. Try again.");
      }
    });
  }

  async function deleteHighlight(highlight: ReadingHighlight) {
    await runBookmarkAction(async () => {
      try {
        await onSetHighlight(highlight, false);
        bookmarkHeading.current?.focus();
      } catch {
        setBookmarkError("The highlight could not be removed. Try again.");
      }
    });
  }

  return (
    <main className={styles.reader} data-theme={preferences.theme} style={themeStyle} aria-label="Book reader">
      <header className={styles.toolbar}>
        <Button variant="ghost" className={styles.library} aria-label="Library" title="Library" onClick={onBack} disabled={finishing}>
          <span className={styles.libraryMark} aria-hidden="true"><BookOpen /></span>
          <ChevronLeft aria-hidden="true" />
          <span className={styles.toolbarLabel}>Library</span>
        </Button>
        <h1 className={styles.title} lang={language} title={title}>{title}</h1>
        <div className={styles.tools}>
          <Dialog open={dialog === "contents"} onOpenChange={(open) => setDialog(open ? "contents" : null)}>
            <DialogTrigger asChild>
              <Button variant="ghost" className={styles.tool} aria-label="Contents" title="Contents" disabled={!isReady || finishing}>
                <List aria-hidden="true" />
                <span className={styles.toolbarLabel}>Contents</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog} style={themeStyle}>
              <DialogHeader>
                <DialogTitle className={styles.dialogTitle}>Contents</DialogTitle>
                <DialogDescription>Jump to a section of the book.</DialogDescription>
              </DialogHeader>
              {toc.length ? (
                <nav className={styles.contents} lang={language} aria-label="Table of contents">
                  <ContentsList
                    items={toc}
                    currentHref={page?.chapter?.href ?? page?.href}
                    onSelect={(href) => {
                      reader.current?.goTo(href);
                      setDialog(null);
                    }}
                  />
                </nav>
              ) : <p className={styles.emptyContents}>This edition has no table of contents.</p>}
            </DialogContent>
          </Dialog>
          <Button
            type="button"
            variant="ghost"
            className={styles.tool}
            aria-label="Bookmark this page"
            aria-pressed={Boolean(currentBookmark)}
            aria-disabled={bookmarkBusy}
            title={currentBookmark ? "Remove bookmark from this page" : "Bookmark this page"}
            disabled={!isReady || finishing}
            onClick={toggleBookmark}
          >
            <Bookmark aria-hidden="true" fill={currentBookmark ? "currentColor" : "none"} />
          </Button>
          <Dialog open={dialog === "bookmarks"} onOpenChange={(open) => {
            setBookmarkError("");
            setDialog(open ? "bookmarks" : null);
          }}>
            <DialogTrigger asChild>
              <Button variant="ghost" className={styles.tool} aria-label="Bookmarks" title="Bookmarks" disabled={!isReady || finishing}>
                <BookBookmark aria-hidden="true" />
                <span className={styles.toolbarLabel}>Bookmarks</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog} style={themeStyle}>
              <DialogHeader>
                <DialogTitle ref={bookmarkHeading} tabIndex={-1} className={styles.dialogTitle}>Bookmarks</DialogTitle>
                <DialogDescription>Jump to a saved page or highlight, or remove it.</DialogDescription>
              </DialogHeader>
              <div className={styles.contents}>
                {bookmarkError && <p className={styles.bookmarkError} role="alert">{bookmarkError}</p>}
                {bookmarks.length ? (
                  <ul className={styles.bookmarkList} role="list" aria-label="Saved pages">
                    {bookmarks.map((mark) => (
                      <li className={styles.bookmarkRow} key={bookmarkIdentity(mark)}>
                        <button
                          type="button"
                          className={styles.bookmarkJump}
                          aria-current={mark === currentBookmark ? "location" : undefined}
                          aria-disabled={bookmarkBusy}
                          onClick={() => void openBookmark(mark)}
                        >
                          {mark.label && <span lang={language}>{mark.label}</span>}
                          <span className={styles.bookmarkPosition}>{mark.percentage}% through the book</span>
                        </button>
                        <Button variant="ghost" className={styles.bookmarkRemove} aria-disabled={bookmarkBusy} onClick={() => void updateBookmark(mark, false, true)}>
                          Remove<span className="sr-only"> bookmark at {mark.percentage}%</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : <p className={styles.emptyContents}>No bookmarks yet.</p>}
                <h3 className={styles.highlightHeading}>Highlights</h3>
                {highlights.length ? (
                  <ul className={styles.bookmarkList} role="list" aria-label="Highlights">
                    {highlights.map((highlight) => (
                      <li className={styles.bookmarkRow} key={bookmarkIdentity(highlight)}>
                        <button
                          type="button"
                          className={styles.bookmarkJump}
                          aria-disabled={bookmarkBusy}
                          onClick={() => void openBookmark(highlight, highlightUnavailable)}
                        >
                          <span className={styles.highlightText} lang={language}>{highlight.text}</span>
                          <span className={styles.bookmarkPosition}>{highlight.percentage}% through the book</span>
                        </button>
                        <Button variant="ghost" className={styles.bookmarkRemove} aria-disabled={bookmarkBusy} onClick={() => void deleteHighlight(highlight)}>
                          Remove<span className="sr-only"> highlight: {highlight.text.slice(0, 60)}</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : <p className={styles.emptyContents}>No highlights yet. Select text on a page to highlight it.</p>}
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={dialog === "typography"} onOpenChange={(open) => setDialog(open ? "typography" : null)}>
            <DialogTrigger asChild>
              <Button variant="ghost" className={styles.tool} aria-label="Typography" title="Typography" disabled={!isReady || finishing}>
                <span aria-hidden="true" className={styles.typeIcon}>Aa</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog} style={themeStyle}>
              <DialogHeader>
                <DialogTitle className={styles.dialogTitle}>Typography</DialogTitle>
                <DialogDescription>Adjust the text size and page color.</DialogDescription>
              </DialogHeader>
              <fieldset className={styles.settings}>
                <legend>Text size</legend>
                <div className={styles.sizeControl}>
                  <Button
                    variant="outline"
                    size="icon"
                    type="button"
                    aria-label="Decrease text size"
                    disabled={preferences.fontSize <= fontMin}
                    onClick={() => changePreferences({ fontSize: Math.max(fontMin, preferences.fontSize - 2) })}
                  >
                    <Minus aria-hidden="true" />
                  </Button>
                  <output aria-live="polite">{preferences.fontSize} px</output>
                  <Button
                    variant="outline"
                    size="icon"
                    type="button"
                    aria-label="Increase text size"
                    disabled={preferences.fontSize >= fontMax}
                    onClick={() => changePreferences({ fontSize: Math.min(fontMax, preferences.fontSize + 2) })}
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                </div>
              </fieldset>
              <fieldset className={styles.settings}>
                <legend>Page color</legend>
                <div className={styles.themeControl}>
                  {themeNames.map((theme) => (
                    <label
                      className={styles.themeChoice}
                      style={{ backgroundColor: readerThemes[theme].paper, color: readerThemes[theme].ink }}
                      key={theme}
                    >
                      <input
                        type="radio"
                        name="reading-theme"
                        value={theme}
                        checked={theme === preferences.theme}
                        onChange={() => changePreferences({ theme })}
                      />
                      <span>{readerThemes[theme].label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </DialogContent>
          </Dialog>
        </div>
      </header>

      <div className={styles.pageArea} aria-busy={!isReady && !fatalError}>
        <div ref={pageHost} className={styles.pages} />
        {selection && isReady && (
          <Button
            type="button"
            className={styles.highlightAction}
            aria-disabled={bookmarkBusy}
            disabled={finishing}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => void highlightSelection()}
          >
            <Highlighter aria-hidden="true" /> Highlight
          </Button>
        )}
        <span className="sr-only" role="status">{selection ? "Text selected. A Highlight button is available after the page." : highlightStatus}</span>
        {fatalError ? (
          <div className={styles.message} role="alert">
            <p>{fatalError}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button disabled={retrying} onClick={() => void onRetry()}>{retrying ? "Downloading…" : "Download again"}</Button>
              <Button variant="outline" onClick={onBack}>Return to My Shelf</Button>
            </div>
          </div>
        ) : !isReady && <p className={styles.message} role="status">Opening book…</p>}
      </div>

      <footer className={styles.footer}>
        <div className={styles.pageControls} data-last-page={page?.atEnd || undefined} role="group" aria-label="Reading controls">
          <Button
            variant="ghost"
            className={styles.previous}
            aria-label="Previous page"
            disabled={!isReady || page?.atStart || finishing}
            onClick={() => reader.current?.turnPage("prev")}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <div className={styles.progress}>
            {chapterLabel && <span className={styles.chapterLabel} lang={language} title={chapterLabel}>{chapterLabel}</span>}
            <progress aria-label="Reading progress" max={100} value={isReady ? percentage : 0} />
            <span aria-hidden="true">{isReady ? `${percentage}%` : "—"}</span>
          </div>
          {page?.atEnd ? (
            <Button
              className={styles.finish}
              disabled={finishing}
              aria-describedby={footerError ? undefined : "finish-book-help"}
              onClick={() => void finish()}
            >
              <Check aria-hidden="true" />
              {finishing ? "Finishing…" : "Finish book"}
            </Button>
          ) : (
            <Button
              variant="ghost"
              className={styles.next}
              aria-label="Next page"
              disabled={!isReady}
              onClick={() => reader.current?.turnPage("next")}
            >
              <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className={styles.footerMessage}>
          {footerError ? <p role="alert">{footerError}</p> : page?.atEnd && (
            <p id="finish-book-help">Finishing removes the download and saves the book in your finished history.</p>
          )}
        </div>
      </footer>
    </main>
  );
}
