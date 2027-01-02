import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claimJob, finishJob, queueUnitGates, signOff } from "../lib/jobs.js";
import { rerunGates } from "../lib/rerun.js";
import { unitStates } from "../lib/units.js";

const step = { id: "g", gate: { kind: "automated", cmd: "check" }, inputs: ["in/*.txt"], depends_on: [] };
let n = 0;

// A game whose gate has passed once. `later(s)` is what the board does s seconds on.
function game(t, took = 1000) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rerun-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "in"));
  const g = {
    root, project: { id: "p" + ++n, root }, db: { nextJobId: 1, jobs: [], steps: {} }, now: Date.now(), step,
    write: (text, name = "a") => fs.writeFileSync(path.join(root, "in", name + ".txt"), text),
    later(s) { g.now += s * 1000; return rerunGates(g.db, g.project, [g.step], g.now).length; },
    run(during = () => {}, exitCode = 0) {
      const job = claimJob(g.db, g.project, { now: g.now });
      during();
      finishJob(g.db, job, { status: exitCode ? "failed" : "done", exitCode });
      return job;
    },
  };
  g.write("1");
  g.db.jobs.push({ id: g.db.nextJobId++, stepId: "g", kind: "gate", cmd: "check", cwd: root, inputs: step.inputs, status: "queued", created: g.now });
  g.db.steps.g = { status: "queued", lastJobId: 1 };
  g.run();
  g.db.jobs[0].finished = g.db.jobs[0].claimed + took;
  return g;
}

test("a step's gate runs again after an input changed and is still", t => {
  const g = game(t);
  assert.equal(g.later(6) + g.later(20), 0, "nothing changed");
  g.write("2");
  assert.equal(g.later(6), 0);
  g.write("3");
  assert.equal(g.later(12), 0, "it changed again");
  assert.equal(g.later(12), 1);
  assert.equal(g.later(12), 0, "it is queued");
  const job = g.run(undefined, 1);
  assert.equal(job.auto, true);
  assert.equal(g.db.steps.g.status, "failed");
  assert.equal(g.later(6) + g.later(12), 0, "a failed result is a result");
  g.write("4");
  assert.equal(g.later(6) + g.later(12), 1);
});

test("putting the old file back needs no run", t => {
  const g = game(t);
  g.write("2");
  g.later(6);
  g.write("1");
  assert.equal(g.later(12) + g.later(12), 0);
});

test("a gate that writes to its own inputs doesn't start itself", t => {
  const g = game(t);
  g.write("2");
  assert.equal(g.later(6) + g.later(12), 1);
  g.run(() => g.write("written by the gate", "b"));
  assert.equal(g.later(6) + g.later(12) + g.later(12), 0);
  g.write("5");
  assert.equal(g.later(6) + g.later(12), 1, "a later change counts");
});

test("a long one only when a person wants it, and off is off", t => {
  const g = game(t, 120000);
  g.write("2");
  assert.equal(g.later(6) + g.later(12), 0);
  g.db.steps.g.autoGate = true;
  assert.equal(g.later(6) + g.later(12), 1);
  const h = game(t);
  h.db.steps.g.autoGate = false;
  h.write("2");
  assert.equal(h.later(6) + h.later(12), 0);
});

test("it waits while the game or an agent is at work, and runs after an action", t => {
  const g = game(t);
  g.db.steps.g.remade = true;
  g.db.jobs.push({ id: 90, stepId: "g", kind: "action", status: "running", claimed: g.now });
  assert.equal(g.later(6) + g.later(12), 0);
  g.db.jobs.at(-1).status = "done";
  assert.equal(g.later(6) + g.later(12), 1);
});

test("two gates that change each other's inputs stop after a while", t => {
  const g = game(t);
  let ran = 0;
  for (let i = 0; i < 20; i++) {
    g.write("x" + i);
    const got = g.later(6) + g.later(12);
    if (got) { ran++; g.run(); g.db.jobs.at(-1).finished = g.db.jobs.at(-1).claimed; }
  }
  assert.equal(ran, 10);
});

test("a sign-off is never given by itself", t => {
  const g = game(t);
  g.step = { ...step, gate: { kind: "review", criteria: "look" } };
  signOff(g.db, g.project, g.step, { passed: true, by: "Ann", note: "good", signed: true });
  g.write("2");
  assert.equal(g.later(6) + g.later(12), 0);
});

test("units are out of date when their gate changed, and it runs again", t => {
  const g = game(t);
  g.step = { id: "u", units: "list", gate: { unit_cmd: "python gate.py {n}", files: ["in/*.txt"] } };
  const list = { units: ["a", "b"].map(id => ({ id, status: "made", version: "1", labels: { n: id } })), unmatched: [], readAt: 1, error: null };
  fs.writeFileSync(path.join(g.root, "gate.py"), "1");
  g.db.units = { u: list };
  const runAll = (took = 1000) => {
    const ran = [];
    for (let job; (job = claimJob(g.db, g.project, { now: g.now })); ) {
      finishJob(g.db, job, { status: "done", exitCode: 0, output: job.kind === "units" ? JSON.stringify({ format: 1, units: list.units }) : "" });
      if (job.kind === "gate") { ran.push(job.unitId); job.finished = job.claimed + took; }
    }
    return ran;
  };
  const is = () => Object.values(unitStates(g.step, g.db)).map(s => s.status);
  queueUnitGates(g.db, g.project, g.step, { units: "all" });
  runAll();
  assert.equal(g.later(6) + g.later(12), 0);
  assert.deepEqual(is(), ["passed", "passed"]);

  fs.writeFileSync(path.join(g.root, "gate.py"), "2");    // the command names it
  assert.equal(g.later(6), 0);
  assert.deepEqual(is(), ["outdated", "outdated"]);
  assert.equal(g.later(12), 2);
  assert.deepEqual(runAll(40000), ["a", "b"]);
  assert.deepEqual(is(), ["passed", "passed"]);

  g.write("what the gate uses");                           // gate.files names it
  assert.equal(g.later(6) + g.later(12), 0, "together over a minute, so a person starts them");
  assert.deepEqual(is(), ["outdated", "outdated"]);
  queueUnitGates(g.db, g.project, g.step, { units: "due" });
  assert.deepEqual(runAll(), ["a", "b"]);

  g.db.steps.u = { autoGate: false };
  g.write("again");
  assert.equal(g.later(6) + g.later(12), 0);
  assert.deepEqual(is(), ["outdated", "outdated"], "switched off, but still out of date");
  for (const r of Object.values(g.db.unitResults.u)) delete r.gate;
  assert.deepEqual(is(), ["passed", "passed"], "an old result has nothing to compare with");
});
