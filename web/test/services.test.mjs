import test from "node:test";
import assert from "node:assert/strict";
import { claimJob, finishJob, gpuUser, queueAction, queueStepGate, queueUnitGates, queueUnitList, stopWaiting, waitingOf } from "../lib/jobs.js";
import { answer, demands, FRESH_MS } from "../lib/services.js";

const services = { cutter: { name: "The cutter", check: "ask 'it'", help: "Start the cutter." } };
const plain = { id: "docs", gate: { cmd: "check-docs" } };
const made = { id: "sheet", needs: "cutter", gate: { cmd: "check-sheet" } };
const train = { id: "train", gate: { cmd: "check-train" }, actions: [{ id: "go", title: "Train", cmd: "train", gpu: true }] };
const many = { id: "clips", units: "list", gate: { unit_cmd: "check {who}" }, actions: [{ id: "import", title: "Bring it in", cmd: "import {who}", needs: ["cutter"], gpu: true }] };
const list = (version, actions = ["import"]) => JSON.stringify({ format: 1, units: ["lee", "ann"].map(who => ({ id: who, status: "made", version, labels: { who }, actions })) });

let n = 0;
function game() {
  const project = { id: `p${n++}`, name: "G", root: "/p" };
  const db = { steps: {}, jobs: [], nextJobId: 1 };
  let now = Date.now();
  const g = {
    project, db,
    pass: ms => { now += ms; },
    claim: (lane = null, gpu = null) => claimJob(db, project, { lane, gpu, services, now }),
    say: up => answer(project.id, "check-cutter", { status: up ? "done" : "failed", exitCode: up ? 0 : 7 }, now),
    finish: (job, output = "") => finishJob(db, job, { status: "done", exitCode: 0, output }),
    gpu: () => gpuUser([{ project, db }], now),
  };
  return g;
}

test("what a step needs counts for its gate and its actions", () => {
  assert.deepEqual(demands({ needs: "a" }, { needs: ["b", "a"], gpu: true }), { needs: ["a", "b"], gpu: true });
  assert.deepEqual(demands({}, {}), {});
});

test("a step waits for a service, says so, lets others pass and goes on by itself", () => {
  const g = game();
  queueStepGate(g.db, g.project, made);
  queueStepGate(g.db, g.project, plain);
  const check = g.claim();
  assert.equal(check.kind, "check");
  assert.ok(check.cmd.includes("'ask '\\''it'\\'''"), check.cmd);
  assert.equal(g.claim().stepId, "docs", "one that needs nothing doesn't wait for the answer");
  g.say(false);
  assert.equal(g.claim(), null);
  const waits = waitingOf(g.db, "sheet");
  assert.deepEqual([waits.name, waits.help, waits.jobs], ["The cutter", "Start the cutter.", 1]);
  g.pass(FRESH_MS);
  assert.equal(g.claim().kind, "check", "it asks again");
  g.say(true);
  assert.equal(g.claim().cmd, "check-sheet");
  assert.equal(waitingOf(g.db, "sheet"), null);
});

test("a step that names an unknown service could not run", () => {
  const g = game();
  const job = queueStepGate(g.db, g.project, { ...made, needs: ["nothing"] });
  assert.equal(g.claim(), null);
  assert.equal(job.status, "norun");
  assert.match(job.log, /no service "nothing"/);
  assert.equal(g.db.steps.sheet.status, "norun");
});

test("a unit's action that waited looks at the list again before it starts, and after", () => {
  const g = game();
  const read = (version, actions) => { const j = g.claim("rest"); assert.equal(j.kind, "units"); g.finish(j, list(version, actions)); };
  queueUnitList(g.db, g.project, many);
  read("1");
  queueAction(g.db, g.project, many, { actionId: "import", unitId: "lee" });
  assert.equal(g.claim("gpu"), null, "the list comes first");
  read("1");
  assert.equal(g.claim("gpu").kind, "check");
  g.say(false);
  g.claim("gpu");
  read("1");
  // Meanwhile the others in the step can be judged.
  queueUnitGates(g.db, g.project, many, { unitId: "ann" });
  read("1");
  const judged = g.claim("rest");
  assert.equal(judged.cmd, "check ann");
  g.finish(judged);
  read("1");
  g.pass(FRESH_MS);
  g.claim("gpu");
  g.say(true);
  assert.equal(g.claim("gpu"), null);
  const before = Date.now;
  Date.now = () => before() + 10 * FRESH_MS;
  read("1");
  Date.now = before;
  const job = g.claim("gpu");
  assert.equal(job.cmd, "import lee");
  assert.equal(g.claim("rest"), null, "the list waits for what it made");
  g.finish(job);
  read("2");
  assert.equal(g.claim(), null);
  assert.equal(g.db.units.clips.units[0].version, "2");
});

test("one job at a time on the graphics card, in all the games, and other jobs carry on", () => {
  const a = game(), b = game();
  for (const g of [a, b]) queueAction(g.db, g.project, train, { actionId: "go" });
  queueStepGate(b.db, b.project, plain);
  const first = a.claim("gpu", a.gpu());
  assert.equal(first.cmd, "train");
  assert.equal(a.gpu(), "Train in G");
  // The worker's hand for this card is busy with the first one, so the other hand has to notice.
  assert.equal(b.claim("rest", a.gpu()).stepId, "docs");
  assert.match(waitingOf(b.db, "train").help, /In use by Train in G/);
  assert.equal(b.claim("gpu", a.gpu()), null);
  a.finish(first);
  assert.equal(b.claim("gpu", a.gpu()).cmd, "train");
});

test("a worker that fell silent doesn't keep the graphics card, and one that is heard does", () => {
  const g = game();
  const job = queueAction(g.db, g.project, train, { actionId: "go" });
  g.claim("gpu");
  g.pass(50000);
  job.alive = Date.now() + 50000;
  g.pass(50000);
  assert.ok(g.gpu());
  g.pass(50000);
  assert.equal(g.gpu(), null);
});

test("a person can stop the wait, and nothing was done", () => {
  const g = game();
  const job = queueStepGate(g.db, g.project, made);
  g.claim();
  g.say(false);
  g.claim();
  stopWaiting(g.db, "sheet");
  assert.equal(job.status, "cancelled");
  assert.equal(g.db.steps.sheet.status, "todo");
  assert.equal(g.claim(), null);
});
