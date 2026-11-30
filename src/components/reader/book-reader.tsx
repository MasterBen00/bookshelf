"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { NavItem } from "epubjs";
import {
  ArrowLeft, ArrowRight, Check, ChevronLeft, List, Minus, Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import type { Book } from "@/lib/catalog";
import { openReader, readerThemes } from "./reader-epub";
import type { ReaderPreferences, ReaderTheme } from "./reader-epub";
import styles from "./book-reader.module.css";

type ReaderProps = {
  book: Book;
  file: Blob;
  locator: string | undefined;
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

export default function BookReader({ book, file, locator, onProgress, onFinish, onBack, onRetry, retrying }: ReaderProps) {
  const { language, title } = book;
  const pageHost = useRef<HTMLDivElement>(null);
  const reader = useRef<ReturnType<typeof openReader> | null>(null);
  const isFinishing = useRef(false);
  const [preferences, setPreferences] = useState(getPreferences);
  const [dialog, setDialog] = useState<"contents" | "typography" | null>(null);
  const [toc, setToc] = useState<NavItem[]>([]);
  const [page, setPage] = useState<{ atStart: boolean; atEnd: boolean; href: string }>();
  const [percentage, setPercentage] = useState(0);
  const [fatalError, setFatalError] = useState("");
  const [actionError, setActionError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const currentPreferences = useEffectEvent(() => ({ locator, preferences }));
  const navigationDisabled = useEffectEvent(() => dialog !== null || isFinishing.current);
  const saveProgress = useEffectEvent(onProgress);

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
      onPage(position, cfi) {
        setPage(position);
        setActionError("");
        if (position.percentage !== null && !isFinishing.current) {
          setPercentage(position.percentage);
          saveProgress(cfi, position.percentage);
        }
      },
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

  return (
    <main className={styles.reader} data-theme={preferences.theme} style={themeStyle} aria-label="Book reader">
      <header className={styles.toolbar}>
        <Button variant="ghost" className={styles.library} onClick={onBack} disabled={finishing}>
          <ChevronLeft aria-hidden="true" />
          <span>Library</span>
        </Button>
        <h1 className={styles.title} lang={language} title={title}>{title}</h1>
        <div className={styles.tools}>
          <Dialog open={dialog === "contents"} onOpenChange={(open) => setDialog(open ? "contents" : null)}>
            <DialogTrigger asChild>
              <Button variant="ghost" className={styles.tool} aria-label="Contents" disabled={!isReady || finishing}>
                <List aria-hidden="true" />
                <span>Contents</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog}>
              <DialogHeader>
                <DialogTitle className={styles.dialogTitle}>Contents</DialogTitle>
                <DialogDescription>Jump to a section of the book.</DialogDescription>
              </DialogHeader>
              {toc.length ? (
                <nav className={styles.contents} lang={language} aria-label="Table of contents">
                  <ContentsList
                    items={toc}
                    currentHref={page?.href}
                    onSelect={(href) => {
                      reader.current?.goTo(href);
                      setDialog(null);
                    }}
                  />
                </nav>
              ) : <p className={styles.emptyContents}>This edition has no table of contents.</p>}
            </DialogContent>
          </Dialog>
          <Dialog open={dialog === "typography"} onOpenChange={(open) => setDialog(open ? "typography" : null)}>
            <DialogTrigger asChild>
              <Button variant="ghost" className={styles.tool} aria-label="Typography" disabled={!isReady || finishing}>
                <span aria-hidden="true" className={styles.typeIcon}>Aa</span>
                <span>Typography</span>
              </Button>
            </DialogTrigger>
            <DialogContent className={styles.dialog}>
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
        <div className={styles.pageControls} role="group" aria-label="Reading controls">
          <Button
            variant="outline"
            className={styles.previous}
            disabled={!isReady || page?.atStart || finishing}
            onClick={() => reader.current?.turnPage("prev")}
          >
            <ArrowLeft aria-hidden="true" />
            Previous
          </Button>
          <div className={styles.progress}>
            <span aria-hidden="true">{isReady ? `${percentage}%` : "—"}</span>
            <progress aria-label="Reading progress" max={100} value={isReady ? percentage : 0} />
          </div>
          {page?.atEnd ? (
            <Button
              className={styles.next}
              disabled={finishing}
              aria-describedby="finish-book-help"
              onClick={() => void finish()}
            >
              <Check aria-hidden="true" />
              {finishing ? "Finishing…" : "Finish book"}
            </Button>
          ) : (
            <Button
              className={styles.next}
              disabled={!isReady}
              onClick={() => reader.current?.turnPage("next")}
            >
              Next
              <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className={styles.footerMessage}>
          {actionError ? <p role="alert">{actionError}</p> : page?.atEnd && (
            <p id="finish-book-help">Finishing removes the download and saves the book in your finished history.</p>
          )}
        </div>
      </footer>
    </main>
  );
}
