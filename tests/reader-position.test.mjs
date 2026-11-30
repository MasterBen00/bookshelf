import assert from "node:assert/strict";
import test from "node:test";
import epubCfiModule from "epubjs/lib/epubcfi.js";
import * as positions from "../src/components/reader/reader-position.ts";

const { default: EpubCFI } = epubCfiModule;
const { readPagePosition } = positions;

function page(index, number, total) {
  return { index, displayed: { page: number, total } };
}

test("keeps Finish hidden until the final page of the last readable section", () => {
  const readableSpine = [0, 2, 3];

  assert.equal(readPagePosition(page(3, 1, 3), page(3, 1, 3), readableSpine).atEnd, false);
  assert.equal(readPagePosition(page(3, 2, 3), page(3, 2, 3), readableSpine).atEnd, false);
  assert.equal(readPagePosition(page(3, 3, 3), page(3, 3, 3), readableSpine).atEnd, true);
});

test("opening an auxiliary document does not enable Finish", () => {
  const position = readPagePosition(page(4, 1, 1), page(4, 1, 1), [0, 2, 3]);

  assert.equal(position.atEnd, false);
  assert.equal(position.percentage, null);
});

test("progress runs from 0 to 100 without rounding an unfinished page to 100", () => {
  assert.deepEqual(readPagePosition(page(2, 1, 300), page(2, 1, 300), [2]), {
    atStart: true,
    atEnd: false,
    percentage: 0,
  });
  assert.equal(readPagePosition(page(2, 150, 300), page(2, 150, 300), [2]).percentage, 50);
  assert.equal(readPagePosition(page(2, 299, 300), page(2, 299, 300), [2]).percentage, 99);
  assert.equal(readPagePosition(page(2, 300, 300), page(2, 300, 300), [2]).percentage, 100);
});

test("a one-page book is ready to finish as soon as it opens", () => {
  const location = page(0, 1, 1);

  assert.deepEqual(readPagePosition(location, location, [0]), {
    atStart: true,
    atEnd: true,
    percentage: 100,
  });
});

test("an EPUB bookmark refuses a section that changed identity in a replacement edition", async () => {
  const epub = {
    section: () => ({ cfiBase: "/6/8[new-chapter]" }),
    getRange: () => { throw new Error("The old chapter must not be loaded"); },
  };
  assert.equal(await positions.canOpenBookmark(epub, "epubcfi(/6/8[old-chapter]!/4/2/1:8)"), false);
});

test("an EPUB bookmark needs a resolvable position inside its chapter", async () => {
  const locator = "epubcfi(/6/8[chapter]!/4/2/1:8)";
  const section = { cfiBase: "/6/8[chapter]" };
  assert.equal(await positions.canOpenBookmark({ section: () => section, getRange: async () => null }, locator), false);
  assert.equal(await positions.canOpenBookmark({
    section: () => section,
    getRange: async () => ({ startContainer: {} }),
  }, locator), true);
});

test("a bookmark inside a reflowed page counts as bookmarked until its next page boundary", () => {
  const cfi = new EpubCFI();
  const pageStart = "epubcfi(/6/8[chapter]!/4/2/1:0)";
  const pageEnd = "epubcfi(/6/8[chapter]!/4/2/1:10)";
  assert.equal(positions.isBookmarkOnPage("epubcfi(/6/8[chapter]!/4/2/1:8)", pageStart, pageEnd, cfi.compare), true);
  assert.equal(positions.isBookmarkOnPage(pageEnd, pageStart, pageEnd, cfi.compare), false);
  assert.equal(positions.isBookmarkOnPage("epubcfi(/6/8[replacement]!/4/2/1:8)", pageStart, pageEnd, cfi.compare), false);
});

test("a replacement EPUB cannot open a bookmark whose CFI resolves to different text", async () => {
  const locator = "epubcfi(/6/8[chapter]!/4/2/1:8)";
  const section = { cfiBase: "/6/8[chapter]" };
  const range = (textContent) => ({ startContainer: { nodeType: 3, parentElement: { closest: () => ({ textContent }) } } });
  const savedFingerprint = positions.fingerprintBookmarkPosition(range("The bookmarked passage."));
  const inEdition = (text) => ({ section: () => section, getRange: async () => range(text) });
  assert.ok(savedFingerprint);
  assert.equal(await positions.canOpenBookmark(inEdition("The bookmarked\n passage."), locator, savedFingerprint), true);
  assert.equal(await positions.canOpenBookmark(inEdition("A newly inserted passage."), locator, savedFingerprint), false);
  assert.equal(await positions.canOpenBookmark(inEdition("A newly inserted passage."), locator), true);
});
