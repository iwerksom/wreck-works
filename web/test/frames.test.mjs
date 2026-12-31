import test from "node:test";
import assert from "node:assert/strict";
import { pickProblem, rangeOf, speedOf, takeRange, toggleFrame, toggleMark, viewOfPick } from "../lib/frames.js";
import { fileOf } from "../lib/picture.js";
import { parseUnits } from "../lib/units.js";
import { marksOf, viewProblem } from "../lib/play.js";

const pick = { frames: [2, 4, 6], marks: { hit: [4] }, fps: 12, loop: false };
const sheet = { kind: "sheet", file: "tiles.jpg", cell: [24, 13], columns: 10, frames: 20, speed: { once: { 12: 24 } } };

test("a click keeps a frame or leaves it out, with its marks", () => {
  assert.deepEqual(toggleFrame(pick, 3).frames, [2, 3, 4, 6]);
  assert.deepEqual(toggleFrame(pick, 10).frames, [2, 4, 6, 10]);
  assert.deepEqual(toggleFrame(pick, 4), { ...pick, frames: [2, 6], marks: { hit: [] } });
  assert.equal(toggleFrame({ ...pick, frames: [2, 4] }, 4, 2).frames.length, 2, "two have to stay");
  assert.deepEqual(toggleFrame(undefined, 3).frames, [3]);
});

test("a mark goes on and off, and keeps its frame", () => {
  assert.deepEqual(toggleMark(pick, "hit", 5), { ...pick, frames: [2, 4, 5, 6], marks: { hit: [4, 5] } });
  assert.deepEqual(toggleMark(pick, "hit", 4), { ...pick, marks: { hit: [] } });
  assert.deepEqual(toggleMark(pick, "land", 6).marks, { hit: [4], land: [6] });
});

test("a mark stays on its picture when an earlier frame is left out", () => {
  const before = viewOfPick(sheet, pick);
  const after = viewOfPick(sheet, toggleFrame(pick, 2));
  assert.deepEqual([before.marks.hit, after.marks.hit], [[1], [0]]);
  assert.equal(after.order[after.marks.hit[0]], 4);
});

test("a range takes every nth frame and moves the marks to the nearest", () => {
  assert.deepEqual(takeRange(pick, { first: 0, last: 9, every: 3 }, 20), { ...pick, frames: [0, 3, 6, 9], marks: { hit: [3] } });
  assert.deepEqual(takeRange({ ...pick, marks: { hit: [4, 5] } }, { first: 0, last: 5, every: 5 }, 20).marks.hit, [5]);
  assert.deepEqual(takeRange(pick, { first: 16, last: 99, every: 1 }, 20).frames, [16, 17, 18, 19], "never past the clip");
  for (const wrong of [{ first: 9, last: 0, every: 1 }, { first: 0, last: 9, every: 0 }, { first: NaN, last: 9, every: 1 }, { first: 5, last: 5, every: 1 }]) {
    assert.equal(takeRange(pick, wrong, 20, 2), pick);
  }
  assert.deepEqual([rangeOf(pick, 20), rangeOf({}, 20)], [{ first: 2, last: 6, every: 2 }, { first: 0, last: 19, every: 1 }]);
});

test("a pick plays at its speed in the game", () => {
  assert.equal(speedOf(sheet, pick), 24);
  assert.equal(speedOf(sheet, { ...pick, loop: true }), 12, "without a number of its own, the chosen speed");
  const view = viewOfPick(sheet, pick);
  assert.equal(viewProblem(view), null);
  assert.deepEqual([view.order, view.frames, view.fps, marksOf(view)], [[2, 4, 6], 3, 24, [{ name: "hit", frame: 1 }]]);
  assert.match(viewProblem(viewOfPick(sheet, {})), /frames/);
  assert.equal(pickProblem(sheet), null);
  for (const [bad, why] of [[null, /no picture/], [{ ...sheet, columns: 0 }, /columns/], [{ ...sheet, order: [1] }, /order/]]) assert.match(pickProblem(bad), why);
});

test("a request names one of the unit's sheets, never a file", () => {
  const unit = { view: { file: "now.png" }, next: { view: { file: "next.jpg" } }, sheets: { clip: { file: "tiles.jpg" } } };
  assert.deepEqual([{}, { which: "next" }, { sheet: "clip" }].map(ask => fileOf(unit, ask)), ["now.png", "next.jpg", "tiles.jpg"]);
  for (const sheet of ["tiles.jpg", "../secret.png", "constructor", "__proto__"]) assert.equal(fileOf(unit, { sheet }), undefined);
  assert.equal(fileOf({}, { sheet: "clip" }), undefined);
  assert.throws(() => parseUnits(JSON.stringify({ format: 1, units: [{ id: "a", status: "missing", sheets: [] }] })), /sheets/);
});
