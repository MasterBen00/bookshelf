"use client";

import { ArrowDownToLine, ArrowRight, Bookmark, BookOpen, Check, CloudOff } from "lucide-react";
import { useState } from "react";
import { BookCover } from "@/components/book-cover";
import { ShelfBackupDialog } from "@/components/shelf-backup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { Book } from "@/lib/catalog";
import type { ShelfEntry } from "@/lib/shelf";
import type { ShelfBackup } from "@/lib/shelf-backup";

export type ShelfView = "downloaded" | "needs-download" | "saved" | "finished";

const views = [
  { id: "downloaded", label: "Downloaded" },
  { id: "needs-download", label: "Needs download" },
  { id: "saved", label: "Saved" },
  { id: "finished", label: "Finished" },
] as const;

const empty = {
  downloaded: { title: "No downloads yet", description: "Download a book to read it on this device, even offline.", icon: CloudOff },
  "needs-download": { title: "No books need downloading", description: "Books restored from a backup appear here until you download them.", icon: CloudOff },
  saved: { title: "Nothing saved yet", description: "Use the bookmark icon on a book to save it for later.", icon: Bookmark },
  finished: { title: "No finished books yet", description: "Books you finish appear here with their bookmarks.", icon: Check },
};

function readableSize(bytes: number) {
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export function ShelfList({
  entries, saved, view, busy, pending, onRead, onDownload, onDetails, onRestored,
}: {
  entries: ShelfEntry[];
  saved: Book[];
  view: ShelfView;
  busy: boolean;
  pending: ReadonlySet<string>;
  onRead: (book: Book) => void;
  onDownload: (book: Book) => Promise<boolean>;
  onDetails: (book: Book, trigger: HTMLButtonElement) => void;
  onRestored: (backup: ShelfBackup) => void;
}) {
  const [search, setSearch] = useState("");
  const entriesByBook = new Map(entries.map((entry) => [entry.book.id, entry]));
  const books = view === "saved" ? saved : entries.filter(({ status }) => status === view).map(({ book }) => book);
  const normalize = (value: string) => value.normalize("NFC").toLocaleLowerCase();
  const words = normalize(search.trim()).split(/\s+/).filter(Boolean);
  const visibleBooks = books.filter(({ title, author }) => {
    const text = normalize(title + " " + author);
    return words.every((word) => text.includes(word));
  });
  const visibleViews = views.filter(({ id }) => id !== "needs-download" || view === id || entries.some(({ status }) => status === id));
  const bytes = view === "downloaded" ? entries.reduce((size, entry) => size + entry.size, 0) : 0;
  const EmptyIcon = empty[view].icon;

  return (
    <main className="site-main shelf-page" id="main" tabIndex={-1}>
      <header className="discover-heading">
        <h1>My Shelf</h1>
        <p>Your downloads, saved books, and finished reads.</p>
        <ShelfBackupDialog busy={busy} onRestored={onRestored} />
      </header>
      <nav className="shelf-tabs" aria-label="Shelf views">
        {visibleViews.map(({ id, label }) => (
          <a href={id === "downloaded" ? "#shelf" : "#shelf=" + id} key={id} aria-current={view === id ? "page" : undefined}>{label}</a>
        ))}
      </nav>
      <section className="shelf-section" aria-label={views.find(({ id }) => id === view)?.label} aria-busy={busy}>
        <div className="shelf-search">
          <label htmlFor="shelf-search">Search this shelf</label>
          <div>
            <Input id="shelf-search" type="search" placeholder="Title or author" value={search} onChange={(event) => setSearch(event.target.value)} />
            {search && <Button type="button" variant="outline" onClick={() => setSearch("")}>Clear search</Button>}
          </div>
          {!busy && words.length > 0 && books.length > 0 && <p role="status" className="shelf-size">Showing {visibleBooks.length} of {books.length} books</p>}
        </div>
        {!!bytes && <p className="shelf-size">{readableSize(bytes)} stored on this device</p>}
        {busy ? (
          <p className="catalog-empty" role="status">Opening your shelf…</p>
        ) : visibleBooks.length ? (
          <ul className="book-grid">
            {visibleBooks.map((book) => {
              const entry = entriesByBook.get(book.id);
              const downloaded = entry?.status === "downloaded";
              const retained = entry?.status === "finished" && entry.size > 0;
              return (
                <li key={book.id} className="book-card">
                  <button type="button" className="cover-trigger" onClick={(event) => onDetails(book, event.currentTarget)} aria-label={"Details for " + book.title}>
                    <BookCover book={book} />
                  </button>
                  <div className="book-meta" lang={book.language}>
                    <button type="button" className="book-title" onClick={(event) => onDetails(book, event.currentTarget)}>{book.title}</button>
                    {book.author && <p>{book.author}</p>}
                  </div>
                  {entry && entry.status !== "finished" && <div className="shelf-progress card-progress"><Progress value={entry.progress} aria-label={"Reading progress for " + book.title} /><span>{entry.progress}%</span></div>}
                  {view === "finished" && <p className="finished-status"><Check size={15} aria-hidden="true" /> {retained ? "Download on this device" : "Finished"}</p>}
                  {downloaded ? (
                    <Button size="sm" onClick={() => onRead(book)} aria-label={"Read " + book.title}><BookOpen data-icon="inline-start" /> {entry.locator ? "Resume" : "Read"}</Button>
                  ) : retained ? (
                    <Button size="sm" disabled={pending.has(book.id)} onClick={async () => { if (await onDownload(book)) onRead(book); }}>
                      <BookOpen data-icon="inline-start" /> Read again
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" disabled={pending.has(book.id)} onClick={() => onDownload(book)} aria-label={(view === "finished" ? "Download again: " : "Download ") + book.title}>
                      <ArrowDownToLine data-icon="inline-start" /> {pending.has(book.id) ? "Saving…" : view === "finished" ? "Download again" : "Download"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : books.length ? (
          <p className="catalog-empty">No books match your search.</p>
        ) : (
          <div className="shelf-empty">
            <EmptyIcon size={33} aria-hidden="true" />
            <h2>{empty[view].title}</h2>
            <p>{empty[view].description}</p>
            <Button asChild><a href="#discover">Discover books <ArrowRight data-icon="inline-end" /></a></Button>
          </div>
        )}
      </section>
    </main>
  );
}
