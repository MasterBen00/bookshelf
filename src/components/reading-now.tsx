"use client";

import { ArrowRight, BookOpen, LibraryBig } from "lucide-react";
import { BookCover } from "@/components/book-cover";
import { ReadingStats } from "@/components/reading-stats";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { Book } from "@/lib/catalog";
import type { ShelfEntry } from "@/lib/shelf";

export function ReadingNow({ entries, busy, onRead }: {
  entries: ShelfEntry[];
  busy: boolean;
  onRead: (book: Book) => void;
}) {
  const reading = entries.filter(({ status }) => status === "downloaded").sort((left, right) => {
    const lastRead = (entry: ShelfEntry) => entry.lastReadAt ?? (entry.locator ? entry.updatedAt : 0);
    return lastRead(right) - lastRead(left);
  });
  const [current, ...queue] = reading;

  return (
    <main className="site-main reading-page" id="main" tabIndex={-1}>
      <header className="discover-heading">
        <h1>Reading Now</h1>
        <p>Pick up where you left off.</p>
      </header>

      {busy ? (
        <p className="catalog-empty" role="status">Opening your shelf…</p>
      ) : current ? (
        <section className="resume-panel" aria-labelledby="resume-title">
          <BookCover book={current.book} priority />
          <div className="resume-copy">
            <p className="resume-label">{current.locator ? "Continue reading" : "Ready to read"}</p>
            <h2 id="resume-title" lang={current.book.language}>{current.book.title}</h2>
            {current.book.author && <p className="resume-author" lang={current.book.language}>{current.book.author}</p>}
            <div className="shelf-progress resume-progress">
              <Progress value={current.progress} aria-label="Reading progress" />
              <span>{current.progress}%</span>
            </div>
            <Button onClick={() => onRead(current.book)}>
              <BookOpen data-icon="inline-start" /> {current.locator ? "Resume reading" : "Start reading"}
            </Button>
          </div>
        </section>
      ) : (
        <div className="shelf-empty">
          <LibraryBig size={32} aria-hidden="true" />
          <h2>Start with a book</h2>
          <p>Download a book and it will be ready here, even offline.</p>
          <Button asChild><a href="#discover">Discover books <ArrowRight data-icon="inline-end" /></a></Button>
        </div>
      )}

      {queue.length > 0 && (
        <section className="book-results" aria-labelledby="queue-heading">
          <div className="section-bar"><h2 id="queue-heading">On your device</h2></div>
          <ul className="book-grid">
            {queue.map(({ book, locator, progress }) => (
              <li className="book-card" key={book.id}>
                <button type="button" className="cover-trigger" onClick={() => onRead(book)} aria-label={(locator ? "Resume " : "Read ") + book.title}>
                  <BookCover book={book} />
                </button>
                <div className="book-meta" lang={book.language}>
                  <h3 className="book-title">{book.title}</h3>
                  {book.author && <p>{book.author}</p>}
                </div>
                {locator && <div className="shelf-progress card-progress"><Progress value={progress} aria-label="Reading progress" /><span>{progress}%</span></div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!busy && <ReadingStats finished={entries.filter(({ status }) => status === "finished").length} />}
    </main>
  );
}
