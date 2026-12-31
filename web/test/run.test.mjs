import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { lookAtInputs, outOfDate } from "../lib/inputs.js";
import { claimJob, finishJob, queueRun, queueStepGate, queueUnitList, resetStep, runsOf, signOff } from "../lib/jobs.js";
import { stepStatus } from "../lib/units.js";

function game(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "run-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
  for (const [f, text] of Object.entries(files)) write(f, text);
  return { root, write, project: { id: "p", root }, db: { steps: {}, jobs: [], nextJobId: 1 } };
}
const step = { id: "sheet", inputs: ["art/walk.png"], run: { cmd: "make-it" }, gate: { cmd: "check-it" } };

// Runs one job, the oldest. `during` is what happens while it runs.
function one(g, exitCode = 0, during = () => {}, output = "") {
  const job = claimJob(g.db, g.project);
  during();
  finishJob(g.db, job, { status: exitCode ? "failed" : "done", exitCode, output });
  return job;
}
const gate = (g, exitCode, during) => { queueStepGate(g.db, g.project, step); return one(g, exitCode, during); };
const status = (g, s = step) => (outOfDate(g.root, s, g.db.steps[s.id] || {}) ? "outdated" : (g.db.steps[s.id] || {}).status || "todo");

test("a run that finishes never marks the step as passed", t => {
  const g = game(t, { "art/walk.png": "a" });
  queueRun(g.db, g.project, step);
  assert.equal(one(g).status, "done");
  assert.equal(status(g), "todo");
  gate(g, 1);
  queueRun(g.db, g.project, step);
  one(g);
  assert.notEqual(status(g), "passed");
});

test("a run puts an earlier pass out of date, also when it fails, and the gate clears it", t => {
  const g = game(t, { "art/walk.png": "a" });
  for (const exitCode of [0, 1]) {
    gate(g, 0);
    assert.equal(status(g), "passed");
    queueRun(g.db, g.project, step);
    assert.equal(status(g), "passed", "nothing has run yet");
    one(g, exitCode);
    assert.equal(status(g), "outdated");
  }
  gate(g, 0);
  assert.equal(status(g), "passed");
});

test("a tool that starts while the gate runs leaves the result out of date", t => {
  const g = game(t, { "art/walk.png": "a" });
  gate(g, 0, () => { queueRun(g.db, g.project, step); claimJob(g.db, g.project); });
  assert.equal(status(g), "outdated");
});

test("runs have their own history, and one at a time", t => {
  const g = game(t, {});
  queueRun(g.db, g.project, step);
  assert.throws(() => queueRun(g.db, g.project, step), /already/);
  assert.throws(() => signOff(g.db, g.project, step, { passed: true, note: "" }), /still at work/);
  one(g, 127);
  gate(g, 0);
  assert.deepEqual(runsOf(g.db, "sheet", null, "run").map(r => r.status), ["norun"]);
  assert.deepEqual(runsOf(g.db, "sheet").map(r => r.kind), ["gate"]);
  queueRun(g.db, g.project, step);
  claimJob(g.db, g.project);              // the worker stops here
  resetStep(g.db, step);
  queueRun(g.db, g.project, step);
});

test("in a step with units, a run reads the list again and judges nothing", t => {
  const g = game(t, {});
  const many = { ...step, units: "list", gate: { unit_cmd: "check {x}" } };
  const list = version => JSON.stringify({ format: 1, units: [{ id: "a", status: "made", version }] });
  queueUnitList(g.db, g.project, many);
  one(g, 0, undefined, list("1"));
  g.db.unitResults = { sheet: { a: { status: "passed", version: "1" } } };
  assert.equal(stepStatus(many, g.db), "passed");
  queueRun(g.db, g.project, many);
  one(g);
  one(g, 0, undefined, list("2"));
  assert.equal(stepStatus(many, g.db), "outdated");
  assert.equal(claimJob(g.db, g.project), null);
});

test("a replaced input puts the step out of date and names it; the gate clears it", t => {
  const g = game(t, { "art/walk.png": "a" });
  for (const exitCode of [0, 1]) {
    g.write("art/walk.png", "a");
    gate(g, exitCode);
    const before = status(g);
    g.write("art/walk.png", "b");
    assert.equal(status(g), "outdated");
    assert.deepEqual(outOfDate(g.root, step, g.db.steps.sheet), { inputs: ["art/walk.png"], remade: false });
    g.write("art/walk.png", "a");
    assert.equal(status(g), before, "the same contents again");
  }
  g.write("art/walk.png", "b");
  gate(g, 0);
  assert.equal(status(g), "passed");
  fs.rmSync(path.join(g.root, "art/walk.png"));
  assert.equal(status(g), "outdated");
});

test("an input replaced while the gate runs is not passed", t => {
  const g = game(t, { "art/walk.png": "a" });
  gate(g, 0, () => g.write("art/walk.png", "b"));
  assert.equal(status(g), "outdated");
});

test("a sign-off belongs to the inputs it was given for", t => {
  const g = game(t, { "art/walk.png": "a" });
  signOff(g.db, g.project, step, { passed: true, note: "Ann" });
  assert.equal(status(g), "passed");
  g.write("art/walk.png", "b");
  assert.equal(status(g), "outdated");
});

test("a result from before inputs were remembered stays", t => {
  const g = game(t, { "art/walk.png": "a" });
  g.db.steps.sheet = { status: "passed" };
  assert.equal(status(g), "passed");
});

test("inputs can be a pattern or a folder, and prose is never a change", t => {
  const g = game(t, { "data/a.json": "1", "data/b.txt": "1", "data/deep/c.json": "1" });
  const inputs = ["data/*.json", "data", "built game", "art/<name>.png"];
  const changed = () => { const now = lookAtInputs(g.root, inputs); const out = inputs.filter(i => now[i] !== was[i]); was = now; return out; };
  let was = lookAtInputs(g.root, inputs);
  assert.deepEqual(changed(), []);
  g.write("data/b.txt", "2");
  assert.deepEqual(changed(), ["data"]);
  g.write("data/new.json", "1");
  assert.deepEqual(changed(), ["data/*.json", "data"]);
  g.write("data/deep/c.json", "2");
  assert.deepEqual(changed(), []);
});

test("an input outside the game's folder is not read", t => {
  const g = game(t, { "x": "1" });
  fs.symlinkSync("/etc/hostname", path.join(g.root, "link"));
  assert.deepEqual(lookAtInputs(g.root, ["../*", "link", "/etc/hostname"]), { "../*": "absent", link: "absent", "/etc/hostname": "absent" });
});
