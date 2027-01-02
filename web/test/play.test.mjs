import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cellOf, frameAt, marksOf, sheetProblem, viewProblem, inStep } from "../lib/play.js";
import { readPicture } from "../lib/picture.js";

const view = { kind: "sheet", file: "a.png", cell: [10, 20], columns: 4, frames: 6, fps: 10, loop: true, marks: { hit: [5, 2], land: [3] } };

test("a view that can't be played says why", () => {
  assert.equal(viewProblem(view), null);
  for (const [change, why] of [
    [{ kind: "video" }, /video/], [{ file: "" }, /file/], [{ cell: [10] }, /cell/], [{ columns: 0 }, /columns/],
    [{ frames: 1.5 }, /frames/], [{ fps: 0 }, /speed/], [{ fps: undefined }, /speed/],
  ]) assert.match(viewProblem({ ...view, ...change }), why);
  assert.match(viewProblem(undefined), /no picture/);
});

test("a sheet too small for its frames is refused", () => {
  assert.equal(sheetProblem(view, 40, 40), null);
  assert.match(sheetProblem(view, 40, 20), /need 40 × 40/);
  assert.match(sheetProblem(view, 30, 40), /need 40 × 40/);
});

test("frames follow the game's speed", () => {
  assert.deepEqual([0, 99, 100, 550, 600].map(ms => frameAt(view, ms)), [0, 0, 1, 5, 0]);
  const once = { ...view, loop: false };
  assert.deepEqual([550, 600, 1399, 1400].map(ms => frameAt(once, ms)), [5, 5, 5, 0]);
});

test("frames are read left to right, then down", () => {
  assert.deepEqual([0, 3, 4, 5].map(f => cellOf(view, f)), [[0, 0], [30, 0], [0, 20], [10, 20]]);
});

test("marks come in playing order, without impossible ones", () => {
  assert.deepEqual(marksOf({ ...view, marks: { ...view.marks, bad: [6, -1, "x"], odd: 3 } }).map(m => m.name + m.frame), ["hit2", "land3", "hit5"]);
  assert.deepEqual(marksOf({ ...view, marks: undefined }), []);
});

test("only a real picture inside the game's folder is read", t => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "ww-picture-"));
  t.after(() => fs.rmSync(top, { recursive: true }));
  const root = path.join(top, "game");
  fs.mkdirSync(root);
  const png = Buffer.from("\x89PNG\r\n\x1a\nrest", "latin1");
  fs.writeFileSync(path.join(root, "ok.png"), png);
  fs.writeFileSync(path.join(root, "secret.png"), "KEY=1");
  fs.writeFileSync(path.join(top, "out.png"), png);
  fs.symlinkSync(path.join(top, "out.png"), path.join(root, "link.png"));
  assert.equal(readPicture(root, "ok.png").type, "image/png");
  for (const [file, why] of [
    ["../out.png", /outside/], [path.join(top, "out.png"), /outside/], ["link.png", /outside/], [".", /outside/],
    ["secret.png", /not a PNG/], ["gone.png", /does not exist/], [undefined, /no picture/],
  ]) assert.throws(() => readPicture(root, file), why);
});

test("an order picks frames from a larger sheet", () => {
  const v = { kind: "sheet", file: "x.jpg", cell: [10, 20], columns: 3, frames: 2, fps: 12, loop: true, order: [1, 4] };
  assert.equal(viewProblem(v), null);
  assert.deepEqual([cellOf(v, 0), cellOf(v, 1)], [[10, 0], [10, 20]]);
  assert.equal(sheetProblem(v, 30, 40), null);
  assert.match(sheetProblem(v, 30, 20), /need/);
  for (const order of [[1], [1, -1], "x"]) assert.match(viewProblem({ ...v, order }), /order/);
});

test("two versions move together only with the same frames, speed and loop", () => {
  const v = { kind: "sheet", file: "a.png", cell: [10, 10], columns: 4, frames: 8, fps: 12, loop: true };
  assert.ok(inStep(v, { ...v, file: "b.png" }));
  for (const other of [{ frames: 7 }, { fps: 24 }, { loop: false }, { cell: null }]) assert.ok(!inStep(v, { ...v, ...other }));
});
