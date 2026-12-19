"use client";

import { useState } from "react";
import { ArrowDownToLine, Bookmark, BookOpen, ExternalLink, Trash2 } from "lucide-react";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Book } from "@/lib/catalog";
import { bookmarkIdentity, type ReadingBookmark } from "@/lib/shelf";

export function BookDetails({
  book, downloaded, retained, saved, pending, marks, onRestoreFocus, onRead, onDownload, onSetSaved, onRemoveBookmark, onSaveBookmarkNote,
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
  onSaveBookmarkNote: (mark: ReadingBookmark, note: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<string>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [noteError, setNoteError] = useState(false);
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
                  <span>
                    {mark.label && <span className="bookmark-detail-label">{mark.label}</span>}
                    <small>{mark.percentage}% through</small>
                    {mark.note && <span className="bookmark-note">{mark.note}</span>}
                  </span>
                </span>
                {downloaded && <Button variant="outline" size="sm" aria-label={"Open bookmark " + (index + 1)} onClick={() => onRead(book, mark)}>Open</Button>}
                {retained && <Button variant="outline" size="sm" disabled={pending} aria-label={"Open bookmark " + (index + 1)} onClick={async () => { if (await onDownload(book)) onRead(book, mark); }}>Open</Button>}
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                  setEditing(bookmarkIdentity(mark));
                  setNote(mark.note ?? "");
                  setNoteError(false);
                }}>{mark.note ? "Edit note" : "Add note"}</Button>
                <Button variant="ghost" size="icon" aria-label={"Remove bookmark " + (index + 1)} onClick={() => onRemoveBookmark(mark)}><Trash2 /></Button>
                {editing === bookmarkIdentity(mark) && (
                  <form className="bookmark-note-form" onSubmit={async (event) => {
                    event.preventDefault();
                    setBusy(true);
                    setNoteError(false);
                    try {
                      await onSaveBookmarkNote(mark, note);
                      setEditing(undefined);
                    } catch {
                      setNoteError(true);
                    } finally {
                      setBusy(false);
                    }
                  }}>
                    <label>Bookmark note <textarea value={note} disabled={busy} maxLength={500} onChange={event => setNote(event.target.value)} /></label>
                    <Button size="sm" type="submit" disabled={busy}>Save note</Button>
                    <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</Button>
                    {noteError && <p role="alert">The note couldn’t be saved.</p>}
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </DialogContent>
  );
}
