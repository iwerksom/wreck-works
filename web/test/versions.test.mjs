import test from "node:test";
import assert from "node:assert/strict";
import { agentOf, askToReport, hearAgent, isQuiet } from "../lib/agents.js";
import { claimJob, finishJob, queueAction, queueUnitGates, resetStep } from "../lib/jobs.js";
import { fileOf } from "../lib/picture.js";
import { parseUnits, unitStates } from "../lib/units.js";
import { labelOf, versionsOf } from "../lib/versions.js";

const project = { id: "g", root: "/tmp" };
const step = { id: "walks", units: "list", gate: { unit_cmd: "gate {who}" }, actions: [
  { id: "restore", title: "Put this version back", for: "version", cmd: "restore {who} {version}" }, { id: "repair", cmd: "repair {who}" }] };
const unit = (version, extra = {}) => ({ id: "lee", labels: { who: "lee" }, status: "made", version, ...extra });
const start = u => ({ steps: {}, jobs: [], nextJobId: 1, units: { walks: { units: [u], unmatched: [] } } });
// Runs what is queued; the list keeps saying `u`.
function run(db, u, exitCode) {
  for (let job; (job = claimJob(db, project));) {
    if (job.kind === "units") finishJob(db, job, { status: "done", exitCode: 0, output: JSON.stringify({ format: 1, units: [u] }) });
    else finishJob(db, job, { status: exitCode ? "failed" : "done", exitCode });
  }
}
const judge = (db, u, exitCode) => { db.units.walks.units = [u]; queueUnitGates(db, project, step, { unitId: "lee" }); run(db, u, exitCode); };

test("putting a version back brings its own result back, until RESET", () => {
  const db = start(unit("a"));
  judge(db, unit("a"), 0);
  judge(db, unit("b"), 1);
  assert.equal(unitStates(step, db).lee.status, "failed");
  db.units.walks.units = [unit("a")];
  const now = unitStates(step, db).lee;
  assert.equal(now.status, "passed");
  assert.deepEqual(Object.entries(now.judged).map(([v, r]) => [v, r.status]), [["a", "passed"], ["b", "failed"]]);
  db.units.walks.units = [unit("c")];
  assert.equal(unitStates(step, db).lee.status, "outdated");
  db.units.walks.units = [unit("a")];
  resetStep(db, step);
  assert.equal(unitStates(step, db).lee.status, "todo");
});

test("an action for a version gets it in its command, and only for one the game still has", () => {
  const u = unit("b", { versions: [{ version: "a" }] });
  const db = start(u);
  assert.throws(() => queueAction(db, project, step, { actionId: "restore", unitId: "lee", version: "x; rm" }), /has no version/);
  assert.throws(() => queueAction(db, project, step, { actionId: "restore", unitId: "lee" }), /has no version/);
  assert.equal(queueAction(db, project, step, { actionId: "restore", unitId: "lee", version: "a" }).cmd, "restore lee a");
  const gone = start(u);
  const job = queueAction(gone, project, step, { actionId: "restore", unitId: "lee", version: "a" });
  run(gone, unit("b"), 0);
  assert.equal(job.status, "cancelled");
});

test("versions: the one in the game, the new one, then what was kept", () => {
  const u = unit("b", { view: { file: "b" }, next: { version: "n", view: { file: "n" } }, versions: [{ version: "b" }, { version: "a", title: "First", view: { file: "a" } }] });
  assert.deepEqual(versionsOf(u).map(v => [v.kind, v.version]), [["game", "b"], ["next", "n"], ["kept", "a"]]);
  assert.equal(labelOf({ title: "First" }, "passed"), "First, passed");
  assert.equal(fileOf(u, { version: "a" }), "a");
  assert.equal(fileOf(u, { version: "../x" }), undefined);
  assert.throws(() => parseUnits(JSON.stringify({ format: 1, units: [unit("a", { versions: [{}] })] })), /versions of unit lee/);
});

test("an agent's word is news and no more", () => {
  const db = start(unit("a"));
  hearAgent(db, "walks", "lee", { say: "starting\n now" }, 1000);
  hearAgent(db, "walks", "lee", { say: "x".repeat(999) }, 2000);
  const { agent, status } = unitStates(step, db).lee;
  assert.deepEqual([agent.since, agent.at, agent.say.length, status], [1000, 2000, 300, "todo"]);
  assert.ok(isQuiet(agent, 2000 + 31 * 60 * 1000));
  assert.throws(() => hearAgent(db, "walks", "lee", { state: "passed" }), /unknown state/);
  hearAgent(db, "walks", "lee", { state: "done" }, 3000);
  assert.ok(!isQuiet(agentOf(db, "walks", "lee"), 1e12));
  db.units.walks.units[0].actions = ["repair"];
  queueAction(db, project, step, { actionId: "repair", unitId: "lee" });
  assert.equal(agentOf(db, "walks", "lee"), null);
  assert.match(askToReport({ origin: "http://localhost:3100", project: "g" }, "walks", "lee/walk"), /project=g&step=walks&unit=lee%2Fwalk"/);
});
