# Bookshelf

Bookshelf brings together public-domain and openly licensed ebooks from Project Gutenberg and Bengali Wikisource. Download EPUBs in My Shelf, save books for later, and use Reading Now to resume. The reader works offline with adjustable typography, page bookmarks, and light, sepia, or dark paper. Bookshelf also has an app-wide dark mode. At the last page, **Finish book** clears the downloaded file and keeps the title, bookmarks, and highlights in My Shelf.

Select text on a page and choose **Highlight** to save the passage. Open or remove highlights from **Bookmarks** in the reader, or from the book’s details. They are included in the shelf backup. **Reading Now** shows reading time, days read, and books finished. Time counts only while a book is visible and in use, and stops after three minutes without activity. A day counts after one minute of reading. These statistics stay on the device and are not in the backup. Highlights and reading time use their own IndexedDB database, `bookshelf-reading-log`, so the existing shelf database is unchanged.

## Run locally

Use Node.js 22.18 or newer. Catalog preparation and its tests also need Python 3.10 or newer.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Open http://localhost:8787. The migrations seed a featured collection. To open the wider catalog, prepare a fresh source snapshot and import it into the local D1 database. The first Gutenberg refresh downloads its official RDF archive, so allow time and temporary disk space.

```sh
npm run catalog:sync -- --source all
npm run catalog:load -- --local
```

For a Bengali-only refresh, use `--source wikisource`. For an existing Gutenberg archive, add `--gutenberg-file path/to/rdf-files.tar.bz2`. By default each import adds records and updates changed entries. For an incremental refresh, move the last applied snapshot aside and pass its parent folder with `--previous`. To prepare more Bengali text-only EPUB fallbacks, use `--wiki-assets all` and rebuild before deploying.

### Gutenberg snapshot fallback

If the live RDF archive is unavailable, Bookshelf can prepare a provisional Gutenberg catalog by matching EPUB format records from the March 9, 2026 SQLite snapshot with publication rights from the June 25, 2026 rOpenSci export. The app indicates when the catalog contains a provisional snapshot. Run the regular catalog sync when the official archive is available again. [SQLite archive release](https://github.com/GnikDroy/gutenberg_api/releases/tag/1.0.2%2Bdb) · [rOpenSci rights export](https://ropensci.r-universe.dev/gutenbergr/data/gutenberg_metadata/csv)

```sh
npm run catalog:sync -- --source gutenberg --gutenberg-snapshot .catalog/gutenberg-2026-03-09.sqlite3.xz --gutenberg-rights .catalog/gutenberg-rights-2026-06-25.csv
npm run catalog:load -- --local --source gutenberg
```

## Production on Cloudflare Workers Free

Bookshelf runs at [bookshelf.baniamin.com](https://bookshelf.baniamin.com/). The production Worker and its D1 catalog binding are configured in `wrangler.jsonc`.

Cloudflare Workers Builds watches `MasterBen00/bookshelf` on `master`. It runs `npm run build` and then `npx wrangler deploy` on production pushes. Branch previews are disabled. Catalog data and migrations are managed separately from application deployments.

To deploy manually from a clean checkout, run `npm ci` and `npm run deploy`. Apply database migrations separately with `npm run db:migrate:remote` when a release includes a schema change.

To refresh catalog data, run `npm run catalog:sync -- --source all` and then `npm run catalog:load -- --remote`. The loader resumes from its local checkpoint and pauses after two data batches by default. Use `--max-batches 1` when the account has room for only one batch.

The design serves a static Next.js export via Workers Static Assets. A separate, small Worker handles `/api/books` and `/api/download`, while D1 stores search records. IndexedDB stores EPUBs and reading progress on the reader’s device, and a service worker caches the app shell. The Worker streams provider EPUBs and serves pre-generated fallbacks where available. Catalog preparation runs outside the Worker.

D1’s free daily allowance applies across the Cloudflare account. A full first import plus search-index writes can take multiple daily batches. The featured library is available during import. Future syncs update changed records. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

## Checks

```sh
npm test
npm run lint
npm run typecheck
npm run build
npm run deploy:check
```

To check offline reading, open the built app while connected and download a book. Once its service worker is active, disconnect your browser, reload the app, and resume from Reading Now. Bookmark a page, turn the page, and use the bookmark to return. At the last page, use **Finish book** and open the book from Finished to check that its bookmarks are still listed. Reconnect to download it again.

## Book sources

The catalog uses the [Project Gutenberg official metadata feed](https://www.gutenberg.org/ebooks/offline_catalogs.html) and [Bengali Wikisource’s reader-ready category](https://bn.wikisource.org/wiki/বিষয়শ্রেণী:পাঠকের_জন্য_প্রস্তুত). Each entry links to its source edition and rights information. When a provider temporarily cannot supply an edition, Bookshelf offers a retry. The bundled Pride and Prejudice and Jane Eyre EPUBs preserve the complete Project Gutenberg transcriptions and their license statements using GITenberg copies. Cover artwork for featured editions was generated for Bookshelf.

## Licence

The code is open source under the [MIT licence](LICENSE). The books and covers are not part of this licence and keep the terms of their sources.
