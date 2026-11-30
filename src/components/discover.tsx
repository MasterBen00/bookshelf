"use client";

import { ArrowDownToLine, ArrowRight, Bookmark, BookOpen, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { BookCover } from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Book, BooksPage } from "@/lib/catalog";
import { featuredBooks } from "@/lib/featured";

type Language = "all" | "bn" | "en" | "other";
type Source = "all" | Book["source"];
type RequestState = { key: string; listing?: BooksPage; failed?: true };

const languages: { value: Language; name: string }[] = [
  { value: "all", name: "All books" },
  { value: "bn", name: "বাংলা" },
  { value: "en", name: "English" },
  { value: "other", name: "Other" },
];

export function Discover({
  searchRef,
  hasDownload,
  hasSaved,
  pending,
  onDownload,
  onRead,
  onSetSaved,
  onDetails,
}: {
  searchRef: RefObject<HTMLInputElement | null>;
  hasDownload: (id: string) => boolean;
  hasSaved: (id: string) => boolean;
  pending: ReadonlySet<string>;
  onDownload: (book: Book) => void;
  onRead: (book: Book) => void;
  onSetSaved: (book: Book, saved: boolean) => void;
  onDetails: (book: Book, trigger: HTMLButtonElement) => void;
}) {
  const [search, setSearch] = useState("");
  const [language, setLanguage] = useState<Language>("all");
  const [source, setSource] = useState<Source>("all");
  const [browse, setBrowse] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<RequestState>();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const query = search.trim();
  const isListing = browse || query !== "" || language !== "all" || source !== "all";
  const key = JSON.stringify([query, language, source, page, revision]);
  const current = response?.key === key ? response : undefined;
  const loading = isListing && !current;

  useEffect(() => {
    if (!isListing) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const values = new URLSearchParams({ q: query, language, source, page: String(page) });
        const result = await fetch("/api/books?" + values, { signal: controller.signal });
        if (!result.ok) throw new Error("Catalog unavailable");
        const data: BooksPage = await result.json();
        setResponse({ key, listing: data });
      } catch {
        if (!controller.signal.aborted) setResponse({ key, failed: true });
      }
    }, query ? 230 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isListing, key, language, page, query, source]);

  const fallback = featuredBooks.filter((book) =>
    (language === "all" || (language === "other" ? !["bn", "en"].includes(book.language) : book.language === language)) &&
    (source === "all" || book.source === source) &&
    (book.title + " " + book.author).normalize("NFC").toLocaleLowerCase().includes(query.normalize("NFC").toLocaleLowerCase()),
  );
  const books = !isListing ? featuredBooks : current?.listing?.books ?? (current?.failed ? fallback : []);

  function selectLanguage(candidate: string) {
    if (!languages.some(({ value }) => value === candidate)) return;
    setLanguage(candidate as Language);
    setPage(1);
    if (!isListing && candidate === "all") setBrowse(true);
  }

  function browseBengali() {
    setSearch("");
    setSource("all");
    selectLanguage("bn");
    window.requestAnimationFrame(() => headingRef.current?.scrollIntoView({ block: "nearest" }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!query) setBrowse(true);
  }

  function setResultPage(nextPage: number) {
    setPage(nextPage);
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: "start" });
  }

  return (
    <main className="site-main discover" id="main" tabIndex={-1}>
      <header className="discover-heading">
        <h1>Discover</h1>
        <p>Find your next read in Bengali, English, and beyond.</p>
      </header>

      <div className="search-controls">
        <form className="search-form" onSubmit={submit} role="search">
          <label className="sr-only" htmlFor="catalog-search">Search the catalog</label>
          <Search className="search-field-icon" aria-hidden="true" />
          <Input
            name="q"
            id="catalog-search"
            ref={searchRef}
            value={search}
            maxLength={120}
            placeholder="Search books or authors"
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          />
        </form>
        <ToggleGroup className="language-filter" type="single" value={language} onValueChange={selectLanguage} aria-label="Book language">
          {languages.map(({ value, name }) => (
            <ToggleGroupItem value={value} key={value} lang={value === "bn" ? "bn" : undefined}>{name}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {!isListing && (
        <section className="bengali-feature" aria-labelledby="bengali-heading">
          <div className="feature-copy">
            <p className="feature-label">Read in Bengali</p>
            <h2 id="bengali-heading" lang="bn">বাংলা সাহিত্যের<br />অমর ক্লাসিকগুলি পড়ুন।</h2>
            <Button variant="secondary" className="feature-button" onClick={browseBengali}>
              Explore Bengali books <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
          <div className="feature-art" aria-hidden="true" />
        </section>
      )}

      <section aria-labelledby="result-heading" className="book-results" aria-busy={loading}>
        <div className="section-bar">
          <div>
            <h2 id="result-heading" ref={headingRef} tabIndex={-1}>{isListing ? "Catalog" : "Featured books"}</h2>
            {current?.listing && isListing && (
              <p aria-live="polite">{current.listing.total.toLocaleString()} {current.listing.total === 1 ? "book" : "books"}</p>
            )}
          </div>
          {isListing ? (
            <label className="source-filter">
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span className="sr-only">Catalog source</span>
              <select value={source} onChange={(event) => { setSource(event.target.value as Source); setPage(1); }}>
                <option value="all">All sources</option>
                <option value="gutenberg">Project Gutenberg</option>
                <option value="wikisource">Bengali Wikisource</option>
              </select>
            </label>
          ) : (
            <Button variant="ghost" className="browse-button" onClick={() => setBrowse(true)}>
              Browse catalog <ArrowRight data-icon="inline-end" />
            </Button>
          )}
        </div>

        {current?.failed && isListing && (
          <div className="catalog-notice" role="status">
            <p>The catalog is temporarily unavailable. You can still open any downloaded books in My Shelf.</p>
            <Button variant="outline" size="sm" onClick={() => setRevision((count) => count + 1)}>Retry</Button>
          </div>
        )}
        {current?.listing?.limited && isListing && (
          <p className="catalog-notice">Some sources use a saved catalog. Newer titles may be missing.</p>
        )}
        {loading ? (
          <p className="catalog-empty" role="status">Searching the catalog…</p>
        ) : books.length > 0 ? (
          <ul className="book-grid">
            {books.map((book, index) => (
              <li className="book-card" key={book.id}>
                <button type="button" className="cover-trigger" onClick={(event) => onDetails(book, event.currentTarget)} aria-label={`Details for ${book.title}`}>
                  <BookCover book={book} priority={!isListing && index < 5} />
                </button>
                <div className="book-meta" lang={book.language}>
                  <button type="button" className="book-title" onClick={(event) => onDetails(book, event.currentTarget)}>{book.title}</button>
                  {book.author && <p>{book.author}</p>}
                </div>
                <div className="book-card-actions">
                  {hasDownload(book.id) ? (
                    <Button size="sm" onClick={() => onRead(book)} aria-label={`Read ${book.title}`}>
                      <BookOpen data-icon="inline-start" /> Read
                    </Button>
                  ) : (
                    <Button size="sm" disabled={pending.has(book.id)} onClick={() => onDownload(book)} aria-label={`Download ${book.title}`}>
                      <ArrowDownToLine data-icon="inline-start" /> {pending.has(book.id) ? "Saving…" : "Download"}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="book-save"
                    aria-label={"Save book " + book.title}
                    aria-pressed={hasSaved(book.id)}
                    title={hasSaved(book.id) ? "Remove from Saved" : "Save for later"}
                    onClick={() => onSetSaved(book, !hasSaved(book.id))}
                  >
                    <Bookmark fill={hasSaved(book.id) ? "currentColor" : "none"} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="catalog-empty">
            <BookOpen size={27} aria-hidden="true" />
            <p>{current?.failed ? "No matching books in the featured collection." : "No books match your search."}</p>
            {query && <Button variant="outline" onClick={() => { setSearch(""); setPage(1); }}>Clear search</Button>}
          </div>
        )}
        {isListing && (page > 1 || current?.listing?.hasMore) && (
          <nav className="pagination-nav" aria-label="Catalog pages">
            <Button variant="outline" disabled={page <= 1 || loading} onClick={() => setResultPage(page - 1)}><ChevronLeft data-icon="inline-start" /> Previous</Button>
            <span>Page {page}</span>
            <Button variant="outline" disabled={!current?.listing?.hasMore || loading} onClick={() => setResultPage(page + 1)}>Next <ChevronRight data-icon="inline-end" /></Button>
          </nav>
        )}
      </section>
    </main>
  );
}
