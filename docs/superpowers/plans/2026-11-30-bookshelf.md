# Bookshelf Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development for independent tasks and verify each integration before handoff.

**Goal:** Build a Cloudflare Free-ready bilingual ebook library with offline reading and automatic file removal on completion.

**Architecture:** A Next.js static export serves the app shell, client routes, and assets. A small Cloudflare Worker serves catalog and download APIs, and a Node sync command prepares provider metadata and EPUB fallbacks. The browser stores downloaded files and reading state in IndexedDB, and a build-generated service worker precaches the app.

**Tech Stack:** Next.js, React, TypeScript, shadcn/ui, Cloudflare Workers Static Assets, D1, IndexedDB, EPUB.js, Wrangler.

**Spec:** [Bookshelf design](../specs/2026-11-30-bookshelf-design.md)

## Global constraints

- Include the eligible Project Gutenberg and Bengali Wikisource catalogs with source and rights links.
- Keep EPUB processing out of the request path where feasible. Static assets bypass Worker CPU limits.
- Finish is available from the last readable page, removes the blob, and retains the history entry.
- Reading and finishing must work offline after reloading the app.

## Review focus

- Bengali multi-byte searches and names, provider failures, stale or missing downloads, partial completion writes, and service worker activation.

## Tasks

- [x] Catalog and distribution. Provide typed catalog data, paginated D1 search, safe download routing and an import command for both sources. Test eligibility, Bengali title search, and a real EPUB response.
- [x] Reflowable reader. Provide page turns, progress, location restore, themes, chapter navigation, and completion. Verify a Bengali and English book and the finish boundary.
- [x] Shelf and application. Prove IndexedDB completion atomically removes content and saves history. Implement catalog, details, downloads, user shelf, history, and the offline shell. Build and test desktop and mobile through the Worker.
- [x] Deployment. Run the build, local D1 migration and smoke tests, and Wrangler dry run. Document production database setup and deploy commands.

The official Gutenberg archive returned maintenance responses during implementation. The local catalog uses the documented dated metadata fallback alongside the verified Bengali source import.
