import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { lookAtInputs, outOfDate } from "../lib/inputs.js";
import { claimJob, finishJob, queueAction, queueStepGate, queueUnitList, resetStep, runsOf, signOff } from "../lib/jobs.js";
import { buttonsFor, choicesFor, stepsAfter } from "../lib/offers.js";
import { stepStatus, unitStates } from "../lib/units.js";

function game(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "run-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
  for (const [f, text] of Object.entries(files)) write(f, text);
  return { root, write, project: { id: "p", root }, db: { steps: {}, jobs: [], nextJobId: 1 } };
}
const step = { id: "sheet", inputs: ["art/walk.png"], actions: [{ id: "make", title: "Make it", cmd: "make-it" }], gate: { cmd: "check-it" } };

const act = (g, s = step, ask = {}) => queueAction(g.db, g.project, s, { actionId: "make", ...ask });

// Runs one job, the oldest. `during` is what happens while it runs.
function one(g, exitCode = 0, during = () => {}, output = "") {
  const job = claimJob(g.db, g.project);
  during();
  finishJob(g.db, job, { status: exitCode ? "failed" : "done", exitCode, output });
  return job;
}
const gate = (g, exitCode, during) => { queueStepGate(g.db, g.project, step); return one(g, exitCode, during); };
const status = (g, s = step) => (outOfDate(g.root, s, g.db.steps[s.id] || {}) ? "outdated" : (g.db.steps[s.id] || {}).status || "todo");

test("an action that finishes never marks the step as passed", t => {
  const g = game(t, { "art/walk.png": "a" });
  act(g);
  assert.equal(one(g).status, "done");
  assert.equal(status(g), "todo");
  gate(g, 1);
  act(g);
  one(g);
  assert.notEqual(status(g), "passed");
});

test("an action puts an earlier pass out of date, also when it fails, and the gate clears it", t => {
  const g = game(t, { "art/walk.png": "a" });
  for (const exitCode of [0, 1]) {
    gate(g, 0);
    assert.equal(status(g), "passed");
    act(g);
    assert.equal(status(g), "passed", "nothing has run yet");
    one(g, exitCode);
    assert.equal(status(g), "outdated");
  }
  gate(g, 0);
  assert.equal(status(g), "passed");
});

test("an action waits for the gate of its step, and then puts the result out of date", t => {
  const g = game(t, { "art/walk.png": "a" });
  gate(g, 0, () => { act(g); assert.equal(claimJob(g.db, g.project), null); });
  assert.equal(status(g), "passed");
  one(g);
  assert.equal(status(g), "outdated");
});

test("actions have their own history, and one at a time", t => {
  const g = game(t, {});
  act(g);
  assert.throws(() => act(g), /already/);
  assert.throws(() => signOff(g.db, g.project, step, { passed: true, note: "" }), /still at work/);
  one(g, 127);
  gate(g, 0);
  assert.deepEqual(runsOf(g.db, "sheet", null, "action").map(r => r.status), ["norun"]);
  assert.deepEqual(runsOf(g.db, "sheet").map(r => r.kind), ["gate"]);
  act(g);
  claimJob(g.db, g.project);              // the worker stops here
  resetStep(g.db, step);
  act(g);
});

const many = {
  id: "clips", units: "list", gate: { unit_cmd: "check {who}" },
  actions: [
    { id: "use", title: "Use the new one", cmd: "take {who} --use" },
    { id: "tune", cmd: "tune {who}", input: { type: "object", required: ["fps"], properties: { fps: { enum: [12, 24] }, note: { type: "string", maxLength: 20 } } } },
    { id: "sync", cmd: "sync-all", for: "step" },
  ],
};
const one1 = extra => JSON.stringify({ format: 1, units: [{ id: "a", status: "made", version: "1", labels: { who: "lee" }, actions: ["use", "tune"], next: { version: "n1" }, ...extra }] });
function listed(t, list = one1()) {
  const g = game(t, {});
  queueUnitList(g.db, g.project, many);
  one(g, 0, undefined, list);
  return g;
}
const drain = (g, list, exitCode = 0) => { const ran = []; for (let j; (j = claimJob(g.db, g.project)); ) { ran.push(j);
  const code = j.kind === "units" ? 0 : exitCode; finishJob(g.db, j, { status: code ? "failed" : "done", exitCode: code, output: list }); } return ran; };

test("an action on a unit is filled in, reads the list before and after, and judges nothing", t => {
  const g = listed(t);
  g.db.unitResults = { clips: { a: { status: "passed", version: "1" } } };
  const job = act(g, many, { actionId: "use", unitId: "a" });
  assert.equal(job.cmd, "take lee --use");
  assert.equal(stepStatus(many, g.db), "passed", "the unit's own status doesn't follow the action");
  assert.equal(unitStates(many, g.db).a.action.status, "queued");
  assert.throws(() => act(g, many, { actionId: "use", unitId: "a" }), /already/);
  assert.deepEqual(drain(g, one1()).map(j => j.kind), ["units", "action", "units"]);
  assert.equal(stepStatus(many, g.db), "passed");
  act(g, many, { actionId: "use", unitId: "a" });
  drain(g, one1());
  queueUnitList(g.db, g.project, many);
  drain(g, one1({ version: "2", next: undefined, actions: [] }));
  assert.equal(stepStatus(many, g.db), "outdated", "what it made has to be judged");
  assert.throws(() => act(g, many, { actionId: "use", unitId: "a" }), /can't be done/);
});

test("exit 3 means that a person has to choose, not that it failed", t => {
  const g = listed(t);
  act(g, many, { actionId: "use", unitId: "a" });
  drain(g, one1(), 3);
  assert.equal(unitStates(many, g.db).a.action.status, "choose");
  assert.equal(unitStates(many, g.db).a.status, "todo");
});

test("a choice doesn't land on another version, or on what is gone", t => {
  for (const [now, why] of [[one1({ next: { version: "n2" } }), /replaced/], [one1({ actions: ["tune"] }), /any more/], ['{"format":1,"units":[]}', /any more/], ["Traceback", /could not be read/]]) {
    const g = listed(t);
    const job = act(g, many, { actionId: "use", unitId: "a" });
    assert.ok(!drain(g, now).includes(job));
    assert.equal(job.status, "cancelled");
    assert.match(job.log, why);
  }
});

test("input is checked against the schema and kept out of the command", t => {
  const g = listed(t);
  const tune = input => act(g, many, { actionId: "tune", unitId: "a", input });
  for (const [bad, why] of [[undefined, /fps/], [{ fps: 13 }, /fps/], [{ fps: 12, note: 5 }, /note/], [[], /object/], [null, /object/]]) assert.throws(() => tune(bad), why);
  const job = tune({ fps: 12, note: "'; rm -rf {who}" });
  assert.equal(job.cmd, "tune lee");
  assert.deepEqual(job.input, { fps: 12, note: "'; rm -rf {who}" });
  assert.throws(() => queueAction(g.db, g.project, { ...many, actions: [{ id: "x", cmd: "x", for: "step", input: { type: "nonsense" } }] }, { actionId: "x", input: {} }), /schema/);
  const plain = act(g, many, { actionId: "sync", input: { any: 1 } });
  assert.deepEqual(plain.input, {}, "an action without a schema takes nothing");
});

test("an action goes to a unit or to the step, as the game says", t => {
  const g = listed(t);
  assert.throws(() => act(g, many, { actionId: "use" }), /which/);
  assert.throws(() => act(g, many, { actionId: "sync", unitId: "a" }), /whole step/);
  assert.throws(() => act(g, many, { actionId: "none" }), /no action/);
  assert.throws(() => act(g, many, { actionId: "use", unitId: "b" }), /no unit/);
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

test("an action that mends a fault can be shown apart from the others", () => {
  const s = { id: "s", units: "list", actions: [{ id: "repair", place: "fix" }, { id: "look", place: "view" }, { id: "earlier" }, { id: "back", for: "version" }, { id: "all", for: "step" }, { id: "use" }] };
  const unit = { id: "u", actions: ["repair", "look", "earlier"] };
  const ids = ask => buttonsFor(s, ask).map(a => a.id);
  assert.deepEqual(ids({ unit }), ["repair", "look", "earlier"]);
  assert.deepEqual(ids({ unit, place: "fix" }), ["repair"]);
  assert.deepEqual(ids({ unit, place: "view" }), ["look", "earlier"]);
  assert.deepEqual(ids({ unit, version: "a" }), ["back"]);
  assert.deepEqual(ids({}), ["all"]);
});

test("the steps of an action stay when its button is gone", () => {
  const s = { id: "s", units: "list", actions: [{ id: "use", how: ["Press it.", "Run its gate."] }, { id: "plain" }] };
  const did = { status: "done", actionId: "use", finished: 1000 };
  const gone = { id: "u", actions: [] };
  assert.equal(stepsAfter(s, gone, did, 2000).id, "use");
  assert.equal(stepsAfter(s, gone, did, 1000 + 25 * 3600 * 1000), null, "a day later it is old news");
  assert.equal(stepsAfter(s, { ...gone, actions: ["use"] }, did, 2000), null, "the button has them");
  for (const other of [null, { ...did, status: "failed" }, { ...did, status: "running" }, { ...did, actionId: "plain" }, { ...did, actionId: "removed" }]) assert.equal(stepsAfter(s, gone, other, 2000), null);
});

test("the compare window puts a choice under the picture it chooses", () => {
  const s = { id: "s", units: "list", actions: [{ id: "use" }, { id: "keep_old" }, { id: "speed", input: {} }, { id: "back", for: "version" }] };
  const unit = { id: "u", actions: ["use", "keep_old", "speed"] };
  const ids = other => choicesFor(s, unit, other).map(side => side.map(a => a.id));
  assert.deepEqual(ids({ kind: "next", version: "n" }), [["keep_old"], ["use"]]);
  assert.deepEqual(ids({ kind: "kept", version: "a" }), [[], ["back"]]);
  assert.deepEqual(ids(undefined), [[], []]);
  assert.deepEqual(choicesFor(s, { id: "u", actions: [] }, { kind: "next", version: "n" }), [[], []], "only what the game offers");
});
