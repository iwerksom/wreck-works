import test from "node:test";
import assert from "node:assert/strict";
import { answering, keepsSpace } from "../lib/space.js";

const player = (name, group = name) => ({ name, group, el: () => name });
const names = (all, win) => answering(all, win, p => p.group).map(p => p.name);

test("the last player answers, with the others in its group", () => {
  assert.deepEqual(names([player("a"), player("b")]), ["b"]);
  assert.deepEqual(names([player("a"), player("l", "pair"), player("r", "pair")]), ["l", "r"]);
  assert.deepEqual(names([]), []);
});

test("only a player in the open window answers", () => {
  const win = { contains: el => el === "in" };
  assert.deepEqual(names([player("in"), player("behind")], win), ["in"]);
  assert.deepEqual(names([player("behind")], win), []);
});

test("a field you type in, and a button reached with Tab, keep Space", () => {
  const el = (...yes) => ({ matches: s => yes.some(y => s.split(", ").includes(y)) });
  assert.ok(keepsSpace(el("textarea"), false));
  assert.ok(keepsSpace(el("button"), true));
  assert.ok(!keepsSpace(el("button"), false));
  assert.ok(!keepsSpace(null, true));
});
