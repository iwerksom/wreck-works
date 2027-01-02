import test from "node:test";
import assert from "node:assert/strict";
import { shownAs, stepShownAs, faultsIn, fillCommand, parseUnits, stepStatus, unitStates, verdict } from "../lib/units.js";
import { autoGate, claimJob, finishJob, queueAccept, queueStepGate, queueUnitGates, queueUnitList, resetStep, runsOf, signOff } from "../lib/jobs.js";

// Levels, not clips: nothing here may depend on what a unit is.
const project = { id: "p", root: "/p" };
const step = { id: "maps", units: "list", gate: { unit_cmd: "check {world} {level}" } };
const unit = (level, status = "made", version = "v1") =>
  ({ id: `ice/${level}`, status, labels: { world: "ice", level }, ...(status === "made" ? { version } : {}) });
const listing = (...units) => JSON.stringify({ format: 1, units });
const fresh = () => ({ steps: {}, jobs: [], nextJobId: 1 });

// A worker: runs every queued job. `now` is the list on disk, `judge` the gate.
function work(db, now, judge = () => 0) {
  const ran = [];
  for (let job; (job = claimJob(db, project)); ) {
    ran.push(job.unitId || job.kind);
    const exitCode = job.kind === "units" ? 0 : judge(job);
    finishJob(db, job, { status: exitCode ? "failed" : "done", exitCode, output: job.kind === "units" ? now() : "" });
  }
  return ran;
}
function read(...units) {
  const db = fresh();
  queueUnitList(db, project, step);
  work(db, () => listing(...units));
  return db;
}
const statuses = db => Object.values(unitStates(step, db)).map(s => s.status);

test("the list is refused when it can't be trusted", () => {
  for (const [text, why] of [
    ["Traceback", /did not print JSON/], ['{"format":2,"units":[]}', /format/], ['{"format":1}', /"units"/],
    [listing(unit("a"), unit("a")), /twice/], [listing(unit("a", "done")), /unknown status/],
    ['{"format":1,"units":[{"id":"a","status":"made"}]}', /no version/],
  ]) assert.throws(() => parseUnits(text), why);
});

test("unknown fields are ignored", () => {
  assert.equal(parseUnits('{"format":1,"new":1,"units":[{"id":"a","status":"missing","new":2}]}').units.length, 1);
});

test("labels fill in the command, and nothing else gets into the shell", () => {
  assert.equal(fillCommand("x {a} ${HOME} {b}", { a: "lee", b: "throw_1-2" }), "x lee ${HOME} throw_1-2");
  for (const bad of ["a b", "a;b", "$(x)", "`x`", "--samples", "", "a\n", 3, null]) assert.throws(() => fillCommand("x {a}", { a: bad }));
  assert.throws(() => fillCommand("x {toString}", {}), /no label/);
});

test("missing and waiting units hold nothing up, and have no gate", () => {
  const db = read(unit("a"), unit("b", "missing"), unit("c", "waiting"));
  assert.equal(stepStatus(step, db), "todo");
  assert.deepEqual(queueUnitGates(db, project, step, { units: "due" }).map(j => j.unitId), ["ice/a"]);
  work(db, () => listing(unit("a"), unit("b", "missing"), unit("c", "waiting")));
  assert.deepEqual(statuses(db), ["passed", "missing", "waiting"]);
  assert.equal(stepStatus(step, db), "passed");
  assert.throws(() => queueUnitGates(db, project, step, { unitId: "ice/b" }), /nothing to judge/);
});

test("one failure fails the step, and only that unit", () => {
  const all = [unit("a"), unit("b")], db = read(...all);
  queueUnitGates(db, project, step, { units: "due" });
  const ran = work(db, () => listing(...all), j => (j.unitId === "ice/b" ? 1 : 0));
  assert.deepEqual(ran, ["units", "ice/a", "ice/b", "units"]);
  assert.deepEqual(statuses(db), ["passed", "failed"]);
  assert.equal(stepStatus(step, db), "failed");
  assert.equal(queueUnitGates(db, project, step, { units: "due" }).length, 0);
  assert.equal(queueUnitGates(db, project, step, { units: "all" }).length, 2);
});

test("a new version puts a passed unit out of date", () => {
  const db = read(unit("a"));
  queueUnitGates(db, project, step, { units: "due" });
  work(db, () => listing(unit("a")));
  assert.equal(stepStatus(step, db), "passed");
  queueUnitList(db, project, step);
  work(db, () => listing(unit("a", "made", "v2")));
  assert.deepEqual(statuses(db), ["outdated"]);
  assert.equal(stepStatus(step, db), "outdated");
});

test("a file replaced while its gate runs is not passed", () => {
  const db = read(unit("a"));
  let version = "v1";
  queueUnitGates(db, project, step, { unitId: "ice/a" });
  work(db, () => listing(unit("a", "made", version)), () => { version = "v2"; return 0; });
  assert.deepEqual(statuses(db), ["outdated"]);
});

test("a gate records the version read just before it, not the one on the board", () => {
  const db = read(unit("a"));
  queueUnitGates(db, project, step, { unitId: "ice/a" });
  work(db, () => listing(unit("a", "made", "v2")));
  assert.deepEqual(statuses(db), ["passed"]);
});

test("a unit that disappears before its gate runs is skipped", () => {
  const db = read(unit("a"));
  queueUnitGates(db, project, step, { unitId: "ice/a" });
  assert.deepEqual(work(db, () => listing(unit("a", "missing"))), ["units", "units"]);
  assert.deepEqual(statuses(db), ["missing"]);
});

test("a list that can't be read fails the step but keeps the last one", () => {
  const db = read(unit("a"));
  queueUnitList(db, project, step);
  work(db, () => "Traceback");
  assert.equal(stepStatus(step, db), "failed");
  assert.equal(db.units.maps.units.length, 1);
  assert.match(db.units.maps.error, /JSON/);
});

test("one bad label queues nothing", () => {
  const db = read(unit("a"), unit("b c"));
  const jobs = db.jobs.length;
  assert.throws(() => queueUnitGates(db, project, step, { units: "due" }), /can't be used/);
  assert.equal(db.jobs.length, jobs);
});

test("reset forgets the results and drops a job left by a stopped worker", () => {
  const db = read(unit("a"));
  queueUnitGates(db, project, step, { unitId: "ice/a" });
  claimJob(db, project);                       // the worker stops here
  resetStep(db, step);
  assert.deepEqual(statuses(db), ["todo"]);
  assert.equal(queueUnitGates(db, project, step, { unitId: "ice/a" }).length, 1);
});

test("could not run is neither passed nor failed", () => {
  assert.deepEqual([0, 1, 2, 3, 126, 127, null].map(c => verdict(c)), ["passed", "failed", "norun", "failed", "norun", "norun", "failed"]);
});

test("under make, 2 is a failure", () => {
  for (const cmd of ["make gate-x", "cd a && make x", "make"]) assert.equal(verdict(2, cmd), "failed", cmd);
  for (const cmd of ["python make_start.py", "tools/make-pr.sh"]) assert.equal(verdict(2, cmd), "norun", cmd);
});

test("a step's gate that could not run says so, and a later run clears it", () => {
  const db = fresh();
  const plain = { id: "tests", gate: { cmd: "run-tests" } };
  queueStepGate(db, project, plain);
  work(db, null, () => 2);
  assert.equal(db.steps.tests.status, "norun");
  assert.equal(db.jobs[0].status, "norun");
  queueStepGate(db, project, plain);
  work(db, null, () => 0);
  assert.equal(db.steps.tests.status, "passed");
});

test("a unit that could not be judged is due again, and doesn't hide a failure", () => {
  const db = read(unit("a"), unit("b"));
  const now = () => listing(unit("a"), unit("b"));
  queueUnitGates(db, project, step, { units: "all" });
  work(db, now, job => (job.unitId === "ice/a" ? 2 : 0));
  assert.deepEqual(statuses(db), ["norun", "passed"]);
  assert.equal(stepStatus(step, db), "norun");
  assert.deepEqual(queueUnitGates(db, project, step, { units: "due" }).map(j => j.unitId), ["ice/a"]);
  work(db, now, () => 1);
  assert.equal(stepStatus(step, db), "failed");
});

const judging = {
  ...step,
  gate: { unit_cmd: "check {level}", accept: { cmd: "check {level} --accept {rule} --by={by} --why={why}", rules: ["top", "side"] } },
};
const fails = log => { const db = read(unit("a"), unit("b")); queueUnitGates(db, project, step, { units: "all" });
  work(db, () => listing(unit("a"), unit("b")), job => { job.log = log; return 1; }); return db; };

test("only faults the gate lists can be accepted, each once", () => {
  assert.deepEqual(faultsIn("$ x\nFAIL a\r\n   top: cut off: frame 8\r\n   look: a bit\n   top: again\n[exit 1]", ["top", "side"]),
    [{ rule: "top", what: "cut off: frame 8" }]);
  const db = fails("   look: a bit\n");
  assert.throws(() => queueAccept(db, project, judging, { unitIds: ["ice/a"], by: "Ann", why: "fine" }), /no fault/);
});

test("accepting runs the game's own command, and the gate still decides", () => {
  const db = fails("   top: x\n   side: y\n");
  assert.throws(() => queueAccept(db, project, judging, { unitIds: ["ice/a"], by: " ", why: "fine" }), /who/);
  assert.throws(() => queueAccept(db, project, judging, { unitIds: ["ice/a"], by: "Ann" }), /why/);
  const [job] = queueAccept(db, project, judging, { unitIds: ["ice/a"], by: "Ann", why: "it's {level}\n$(rm) ok" });
  assert.equal(job.cmd, "check a --accept top --by='Ann' --why='it'\\''s {level} $(rm) ok'; " +
    "check a --accept side --by='Ann' --why='it'\\''s {level} $(rm) ok'");
  work(db, () => listing(unit("a"), unit("b")));
  assert.deepEqual(statuses(db), ["passed", "failed"]);
  assert.deepEqual(runsOf(db, "maps", "ice/a").map(r => [r.status, Boolean(r.accepted)]), [["done", true], ["failed", false]]);
  assert.equal(runsOf(db, "maps", "ice/b").length, 1);
});

test("an acceptance doesn't land on a file that was replaced meanwhile", () => {
  const db = fails("   top: x\n");
  queueAccept(db, project, judging, { unitIds: ["ice/a"], by: "Ann", why: "fine" });
  assert.deepEqual(work(db, () => listing(unit("a", "made", "v2"), unit("b"))), ["units", "units"]);
  assert.equal(statuses(db)[0], "outdated");
});

test("a sign-off is one of the step's runs", () => {
  const db = fresh();
  signOff(db, project, { id: "play" }, { passed: false, note: "Ann: too hard", briefVersion: "b1" });
  signOff(db, project, { id: "play" }, { passed: true, note: "Ann: good", briefVersion: "b1" });
  assert.equal(db.steps.play.status, "passed");
  assert.deepEqual(runsOf(db, "play").map(r => r.status), ["done", "failed"]);
});

test("the gate runs by itself for what changed, and only then", () => {
  const db = read(unit("a"), unit("b"));
  const see = (units, judge) => {       // reads the list like the worker's route does
    const ran = [];
    queueUnitList(db, project, step);
    for (let job, n = 0; (job = claimJob(db, project)) && n < 40; n++) {
      if (job.kind !== "units") ran.push(job.unitId);
      const changed = finishJob(db, job, { status: "done", exitCode: 0, output: job.kind === "units" ? listing(...units) : "" });
      if (job.kind === "gate" && judge) judge(units);
      autoGate(db, project, step, changed || []);
    }
    return ran;
  };
  assert.deepEqual(see([unit("a"), unit("b")]), [], "nothing changed, though nothing was judged");
  assert.deepEqual(see([unit("a", "made", "v2"), unit("b")]), ["ice/a"]);
  assert.equal(db.jobs.findLast(j => j.unitId === "ice/a").auto, true);
  assert.deepEqual(see([unit("a", "made", "v2"), unit("b"), unit("c")]), ["ice/c"], "a new one");
  assert.deepEqual(see([unit("a", "made", "v3"), unit("b"), unit("c")]), ["ice/a"]);
  assert.deepEqual(see([unit("a", "made", "v2"), unit("b"), unit("c")]), [], "put back: it has its result");
  let n = 0;
  assert.equal(see([unit("a", "made", "x"), unit("b"), unit("c")], us => { us[0] = unit("a", "made", "x" + ++n); }).length, 1, "a gate that changes its unit doesn't start itself again");
  db.steps.maps = { ...db.steps.maps, autoGate: false };
  assert.deepEqual(see([unit("a", "made", "v9"), unit("b"), unit("c")]), []);
  db.steps.maps.autoGate = true;
  assert.deepEqual(see([...Array(11)].map((_, i) => unit("m" + i))), [], "many at once");
});

test("the lists show that the game is at work, not the result from before", () => {
  const act = status => ({ status });
  assert.equal(shownAs({ status: "failed", action: act("running") }), "running");
  assert.equal(shownAs({ status: "missing", action: act("queued") }), "queued");
  assert.equal(shownAs({ status: "running", action: act("queued") }), "running");
  assert.equal(shownAs({ status: "failed", action: act("done") }), "failed");
  assert.equal(shownAs({ status: "failed", action: null }), "failed");
  assert.equal(stepShownAs("failed", null, { a: { status: "passed", action: act("queued") }, b: { status: "failed", action: act("running") } }), "running");
  assert.equal(stepShownAs("failed", null, { a: { status: "failed", action: act("done") } }), "failed");
  assert.equal(stepShownAs("passed", act("running")), "running");
  assert.equal(stepShownAs("blocked", null), "blocked");
});
