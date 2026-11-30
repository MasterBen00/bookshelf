import assert from "node:assert/strict";
import test from "node:test";
import { readPagePosition } from "../src/components/reader/reader-position.ts";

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
