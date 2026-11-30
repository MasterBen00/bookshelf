"use client";

import { ArrowDownToLine, ArrowRight, BookOpen, Check, CloudOff } from "lucide-react";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { Book } from "@/lib/catalog";
import type { ShelfEntry } from "@/lib/shelf";

function readableSize(bytes: number) {
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export function ShelfList({
  entries, busy, pending, onRead, onDownload,
}: {
  entries: ShelfEntry[];
  busy: boolean;
  pending: ReadonlySet<string>;
  onRead: (book: Book) => void;
  onDownload: (book: Book) => void;
}) {
  const downloaded = entries.filter((entry) => entry.status === "downloaded");
  const finished = entries.filter((entry) => entry.status === "finished");

  return (
    <main className="site-main shelf-page" id="main" tabIndex={-1}>
      <header className="discover-heading">
        <h1>My Shelf</h1>
        <p>Your downloaded books, ready to read anytime.</p>
      </header>
      <section className="shelf-section" aria-labelledby="downloaded-heading" aria-busy={busy}>
        <div className="section-bar">
          <h2 id="downloaded-heading">Downloaded</h2>
          {!!downloaded.length && <span className="shelf-size">{readableSize(downloaded.reduce((total, entry) => total + entry.size, 0))} on this device</span>}
        </div>
        {busy ? (
          <p className="catalog-empty" role="status">Opening your shelf…</p>
        ) : downloaded.length ? (
          <ul className="shelf-list">
            {downloaded.map(({ book, progress }) => (
              <li key={book.id} className="shelf-entry">
                <BookCover book={book} />
                <div className="shelf-info">
                  <h3 lang={book.language}>{book.title}</h3>
                  <p lang={book.language}>{book.author}</p>
                  <div className="shelf-progress"><Progress value={progress} aria-label={`Reading progress for ${book.title}`} /><span>{progress}%</span></div>
                </div>
                <Button onClick={() => onRead(book)} aria-label={`Read ${book.title}`}><BookOpen data-icon="inline-start" /> Read</Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="shelf-empty">
            <BookOpen size={35} aria-hidden="true" />
            <h3>Your shelf is empty</h3>
            <p>Download a book to read it here, even when you’re offline.</p>
            <Button asChild><a href="#discover">Explore the catalog <ArrowRight data-icon="inline-end" /></a></Button>
          </div>
        )}
        <p className="shelf-note"><CloudOff size={16} aria-hidden="true" /> Downloaded books stay on this device until you finish them.</p>
      </section>
      {finished.length > 0 && (
        <section className="shelf-section" aria-labelledby="finished-heading">
          <div className="section-bar">
            <div><h2 id="finished-heading">Finished</h2><p>Downloads are removed automatically when you finish a book.</p></div>
          </div>
          <ul className="shelf-list">
            {finished.map(({ book }) => (
              <li key={book.id} className="shelf-entry">
                <BookCover book={book} />
                <div className="shelf-info">
                  <h3 lang={book.language}>{book.title}</h3>
                  <p lang={book.language}>{book.author}</p>
                  <span className="finished-status"><Check size={15} aria-hidden="true" /> Download removed</span>
                </div>
                <Button variant="outline" disabled={pending.has(book.id)} onClick={() => onDownload(book)} aria-label={`Download again: ${book.title}`}>
                  <ArrowDownToLine data-icon="inline-start" /> {pending.has(book.id) ? "Saving…" : "Download again"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
