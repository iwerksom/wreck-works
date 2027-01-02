import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { costText, costToMake } from "../lib/cost.js";
import { approvedEntries, filesToApprove, lapsed, readSignoffs, withSignoff, writeSignoff } from "../lib/signoff.js";

const step = { id: "look", inputs: ["docs/plan.md"], outputs: ["art/*.png", "<date>.md"], gate: { kind: "review" } };
function game(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sign-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
  write("docs/plan.md", "plan");
  write("art/a.png", "a");
  const status = (st = {}) => { const s = withSignoff(root, step, st); return lapsed(root, step, s) ? "outdated" : s.status || "todo"; };
  return { root, write, status };
}

test("a sign-off is kept in the repo with a name, a date and what was approved", t => {
  const g = game(t);
  assert.deepEqual(filesToApprove(g.root, step), ["docs/plan.md", "art/*.png"]);
  writeSignoff(g.root, step, { passed: false, by: "Ann", note: "too dark" });
  writeSignoff(g.root, step, { passed: true, by: " Ann\n", note: "All of them" }, Date.UTC(2027, 0, 2));
  const kept = JSON.parse(fs.readFileSync(path.join(g.root, "signoffs/look.json"), "utf8"));
  assert.equal(kept.length, 2);
  assert.deepEqual([kept[1].by, kept[1].at, kept[1].passed, Object.keys(kept[1].files)], ["Ann", "2027-01-02T00:00:00.000Z", true, approvedEntries(step)]);
  assert.equal(g.status(), "passed", "also on a board that never saw it");
});

test("it lapses when an approved file changes, and comes back with the file", t => {
  const g = game(t);
  writeSignoff(g.root, step, { passed: true, by: "Ann", note: "ok" });
  g.write("art/a.png", "b");
  assert.equal(g.status(), "outdated");
  g.write("art/a.png", "a");
  assert.equal(g.status(), "passed");
  g.write("art/new.png", "n");
  assert.equal(g.status(), "outdated");
});

test("without a name or a reason nothing is saved", t => {
  const g = game(t);
  assert.throws(() => writeSignoff(g.root, step, { passed: true, by: " ", note: "x" }), /who/);
  assert.throws(() => writeSignoff(g.root, step, { passed: true, by: "Ann", note: "" }), /what you checked/);
  assert.ok(!fs.existsSync(path.join(g.root, "signoffs")));
});

test("a reset, an action and a missing or broken file", t => {
  const g = game(t);
  assert.equal(g.status({ status: "passed" }), "passed", "one from before they were kept in the repo");
  assert.equal(g.status({ status: "passed", signed: true }), "todo", "its file is not on this branch");
  writeSignoff(g.root, step, { passed: true, by: "Ann", note: "ok" }, 1000);
  assert.equal(g.status({ status: "todo", resetAt: 2000 }), "todo");
  assert.equal(g.status({ remade: true, remadeAt: 2000 }), "outdated");
  assert.equal(g.status({ remade: true, remadeAt: 500 }), "passed");
  g.write("signoffs/look.json", "[{");
  assert.throws(() => readSignoffs(g.root, step), /not valid JSON/);
  assert.equal(g.status(), "failed");
  assert.throws(() => writeSignoff(g.root, step, { passed: true, by: "Ann", note: "ok" }), /not valid JSON/, "never written over");
});

test("a cost is a text, or an amount that can be added up", () => {
  assert.equal(costText({ amount: 1350, unit: "Krea units" }), "1,350 Krea units");
  assert.equal(costText("about a day"), "about a day");
  for (const none of [undefined, null, {}, { amount: "3", unit: "x" }, { amount: 3 }]) assert.equal(costText(none), "");
  const unit = (status, cost) => ({ status, cost });
  const k = amount => ({ amount, unit: "Krea units" });
  assert.deepEqual(costToMake([unit("missing", k(300)), unit("missing", k(450)), unit("made", k(300)), unit("missing", "a lot")]), { text: "750 Krea units", units: 2, unsaid: 1 });
  assert.equal(costToMake([unit("missing")]), null);
});
