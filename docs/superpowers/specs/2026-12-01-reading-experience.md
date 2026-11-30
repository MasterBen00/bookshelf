# Bookshelf reading experience

## Goal

Make it easier to start reading, pick up an interrupted book, and return to a marked page. The user chose Reading Now, saved books, and bookmarks over adding discovery-only features.

## Experience

Keep Discover as the public starting page and add a prominent Reading Now destination alongside Discover and My Shelf. Reading Now shows the most recently read downloaded book with its cover, progress, and a one-tap resume action. Books waiting on the device appear below. Keep Bengali discovery and the full catalog filter and download controls.

Give the app its own warm, bookshop visual style. Use an ivory background, forest-green controls, editorial typography, generous shelf spacing, and restrained reader controls. Treat Apple Books as a reference for focus and readability. Design Discover, Reading Now, the shelf, and the reader as parts of the same product at desktop and phone widths. Add a recognizable book icon to the browser tab and an app-wide dark mode that follows the system on first visit and remembers an explicit choice. The reader keeps its independent paper-color preferences.

My Shelf includes Downloaded, Saved, and Finished views. A save toggle on book details and discovery cards stores the book for later, even before downloading it. Saving is independent of downloads. Each saved title can be downloaded or removed from Saved.

The reader has a bookmark control for the current EPUB position and a list for jumping back to or removing bookmarks. Show a chapter name when available. Bookmark state, saved books, and finished history live on the device, remain accessible offline, and are preserved when a reader finishes a book. Finishing still deletes the downloaded EPUB file. Saved, Finished, and Downloaded book details can show and remove bookmarks while the device is offline. Jumping to a bookmark requires a download. If a replacement EPUB has a different layout and cannot open the old position, keep the bookmark and show that it cannot be opened. A finished book moves back to Downloaded when it is downloaded again, while its saved flag and bookmarks persist.

## Implementation and checks

Extend the IndexedDB stores while preserving existing shelves, progress, and downloads. Keep the Cloudflare API, D1 catalog, and master deployment flow in use. Use shadcn/ui primitives where they fit. The portfolio gets a separate English-book image, with the current live link.

Check an upgrade from the old storage schema, save and remove, opening a bookmark after a reload, normal and offline resume from Reading Now, finish and physical blob deletion while bookmarks survive, and a phone-width layout. Run the app tests and build before integrating. Use the existing release workflow for the deployed project.
