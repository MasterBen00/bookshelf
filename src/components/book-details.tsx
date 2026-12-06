"use client";

import { ArrowDownToLine, Bookmark, BookOpen, ExternalLink, Trash2 } from "lucide-react";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Book } from "@/lib/catalog";
import { bookmarkIdentity, type ReadingBookmark } from "@/lib/shelf";

export function BookDetails({
  book, downloaded, retained, saved, pending, marks, onRestoreFocus, onRead, onDownload, onSetSaved, onRemoveBookmark,
}: {
  book: Book;
  downloaded: boolean;
  retained: boolean;
  saved: boolean;
  pending: boolean;
  marks?: ReadingBookmark[];
  onRestoreFocus: (event: Event) => void;
  onRead: (book: Book, mark?: ReadingBookmark) => void;
  onDownload: (book: Book) => Promise<boolean>;
  onSetSaved: (book: Book, saved: boolean) => void;
  onRemoveBookmark: (mark: ReadingBookmark) => void;
}) {
  return (
    <DialogContent className="book-dialog" onCloseAutoFocus={onRestoreFocus}>
      <div className="book-dialog-layout">
        <BookCover book={book} />
        <div className="book-dialog-copy">
          <DialogHeader>
            <DialogTitle lang={book.language}>{book.title}</DialogTitle>
            <DialogDescription lang={book.language}>{book.author || "Author unlisted"}</DialogDescription>
          </DialogHeader>
          {book.description && <p className="book-description" lang={book.language}>{book.description}</p>}
          <div className="detail-actions">
            {downloaded ? (
              <Button onClick={() => onRead(book)}><BookOpen data-icon="inline-start" /> Read</Button>
            ) : retained ? (
              <Button disabled={pending} onClick={async () => { if (await onDownload(book)) onRead(book); }}>
                <BookOpen data-icon="inline-start" /> Read again
              </Button>
            ) : (
              <Button disabled={pending} onClick={() => onDownload(book)}>
                <ArrowDownToLine data-icon="inline-start" /> {pending ? "Saving…" : "Download EPUB"}
              </Button>
            )}
            <Button variant="outline" onClick={() => onSetSaved(book, !saved)} aria-pressed={saved}>
              <Bookmark data-icon="inline-start" fill={saved ? "currentColor" : "none"} /> Saved book
            </Button>
          </div>
          <a className="source-link" href={book.sourceUrl} target="_blank" rel="noreferrer">View source edition <ExternalLink size={14} /></a>
          <a className="source-link detail-rights" href={book.rights} target="_blank" rel="noreferrer">License information <ExternalLink size={14} /></a>
        </div>
      </div>
      {marks && marks.length > 0 && (
        <section className="detail-bookmarks" aria-labelledby="bookmark-heading">
          <h3 id="bookmark-heading">Bookmarks</h3>
          {!downloaded && !retained && <p>Download this book to open a bookmarked page.</p>}
          <ul>
            {marks.map((mark, index) => (
              <li key={bookmarkIdentity(mark)}>
                <span className="bookmark-caption">
                  <Bookmark size={15} aria-hidden="true" />
                  <span>{mark.label && <span className="bookmark-detail-label">{mark.label}</span>}<small>{mark.percentage}% through</small></span>
                </span>
                {downloaded && <Button variant="outline" size="sm" aria-label={"Open bookmark " + (index + 1)} onClick={() => onRead(book, mark)}>Open</Button>}
                {retained && <Button variant="outline" size="sm" disabled={pending} aria-label={"Open bookmark " + (index + 1)} onClick={async () => { if (await onDownload(book)) onRead(book, mark); }}>Open</Button>}
                <Button variant="ghost" size="icon" aria-label={"Remove bookmark " + (index + 1)} onClick={() => onRemoveBookmark(mark)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </DialogContent>
  );
}
