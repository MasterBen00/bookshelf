# Reading Experience Implementation Plan

> Use independent implementation tasks with focused checks, then review the integrated app.

**Goal** Improve reading continuity and add a polished responsive shelf with bookmark management, dark mode, and a tab icon.

**Architecture** Keep the current Next.js app and Cloudflare catalog API. Add independent save and bookmark stores to IndexedDB, and extend the current reader controller and client navigation. The site shell owns display theme and the reader owns paper color.

**Spec** [Reading experience](../specs/2026-12-01-reading-experience.md)

- [x] Extend local storage and test upgrades from version one, bookmark uniqueness, and retention after completion.
- [x] Add reader bookmark controls with relocation-aware state and inaccessible-position handling.
- [x] Implement responsive Discover, Reading Now, and My Shelf layouts, book details actions, dark mode, and a favicon.
- [x] Verify the app on desktop and mobile, including offline resume and deleting the EPUB while retaining reading marks.
- [x] Publish and verify the portfolio's English cover.
- [ ] Verify the production Bookshelf deployment after pushing.
