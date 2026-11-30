# Bookshelf design

## Goal

Build a portfolio-ready ebook library in a new `bookshelf` project beside Burnrate under `C:/Users/maste/Desktop/Portfolio Projects`. Readers can discover downloadable public-domain or openly licensed ebooks in Bengali and other languages, save them to their device, and read offline. When they finish, the app frees the space used by the ebook.

## Catalog approach

The user selected a unified search across the full eligible Project Gutenberg and Bengali Wikisource catalogs. The alternative was to start with a hand-picked collection. A featured shelf can introduce new readers to both catalogs, and search and pagination expose the wider collection.

Use Project Gutenberg’s official machine-readable metadata and Bengali Wikisource’s API and its reader-ready book index (পাঠকের জন্য প্রস্তুত). Use the source’s published rights and export metadata to determine eligibility, and include a source and rights link on each book. Search the source catalogs by title or author in their native scripts with language and source filters. Keep books without a usable export out of the download path. Retain the last successful catalog data through temporary outages and give readers a retry when an individual export is unavailable. Use the Project Gutenberg Literary Archive Foundation mirror if the primary host is unavailable. For Bengali books, try Wikisource's EPUB export first. When that service is unavailable, generate a reflowable EPUB from eligible Wikisource text with a source revision and license attribution. The collection covers the two connected sources. The source adapters leave room to add other collections later.

## Reading experience

Build the discover page, book details, personal shelf, and reader with Next.js and shadcn/ui. Give the app an original visual design with cover-led browsing, large Bengali-friendly typography, and a quiet reader. Include a table of contents, keyboard and touch page navigation, a progress display, and adjustable text size and light, sepia, and dark reading themes. Use reflowable EPUB for the initial reader.

“Download” saves a copy to the browser’s app storage. The app shell and previously downloaded books are usable offline, including after reload. The app remembers reading positions on the same browser. Reaching the final page shows a “Finish book” action, and activating it automatically deletes the offline copy. Keep a small finished-history entry so the reader can find and re-download the book. Explain this behavior in the app before the first completion.

## Implementation and verification

Keep shelf data and EPUB files on the device using IndexedDB, and cache the reader shell with a service worker. Use a server catalog and download layer for the provider integrations. Restrict remote fetches to provider-controlled destinations and render book contents with scripts disabled. Exact project dependencies, indexing implementation, test framework, and visual tokens are builder decisions.

Exercise discovery and title search in both sources, download English and Bengali EPUBs, verify the reader restores its position after an offline reload, finish a book and confirm the actual file is gone, and re-download from history. Check keyboard navigation, mobile layout, empty results, unavailable exports, and the behavior during a source outage.
