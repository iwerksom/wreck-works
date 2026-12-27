// Adding jobs to a project's queue, and what a finished job means for its step.
import { fillCommand, hasUnits, isActive, isDue, parseUnits, unitStates, verdict } from "./units.js";

function push(db, project, step, job) {
  const full = {
    id: db.nextJobId++,
    projectId: project.id,
    cwd: project.root,          // the worker runs the job here, not in the factory
    stepId: step.id,
    status: "queued", log: "", created: Date.now(),
    claimed: null, finished: null, exitCode: null,
    ...job,
  };
  db.jobs.push(full);
  return full;
}

export function queueStepGate(db, project, step) {
  const job = push(db, project, step, { kind: "gate", cmd: step.gate.cmd });
  db.steps[step.id] = Object.assign({}, db.steps[step.id], { status: "queued", lastJobId: job.id });
  return job;
}

// Read the list again. One that is still waiting its turn will do.
export function queueUnitList(db, project, step) {
  const waiting = db.jobs.findLast(j => j.stepId === step.id && j.kind === "units" && isActive(j));
  // A running one may have looked before the last change, and a queued one
  // counts only if no gate was queued behind it.
  const last = db.jobs.findLast(j => j.stepId === step.id && isActive(j));
  if (waiting && waiting.status === "queued" && waiting === last) return waiting;
  return push(db, project, step, { kind: "units", cmd: step.units });
}

// Gates for some units, with the list read before and after. Before, so that
// each gate is recorded under the version it really judges; after, so that a
// file replaced meanwhile shows as out of date rather than as passed.
// which: { unitId }, or { units: "due" } for those without a current result,
// or { units: "all" } for every made unit.
export function queueUnitGates(db, project, step, which) {
  const list = (db.units || {})[step.id];
  if (!list) throw new Error("the units have not been read yet");
  const states = unitStates(step, db);
  const made = list.units.filter(u => u.status === "made");
  let chosen;
  if (which.unitId) {
    chosen = made.filter(u => u.id === which.unitId);
    if (!chosen.length) throw new Error(`there is nothing to judge for "${which.unitId}" yet`);
  } else {
    chosen = which.units === "all" ? made : made.filter(u => isDue(states[u.id].status));
  }
  chosen = chosen.filter(u => !["queued", "running"].includes(states[u.id].status));
  // Fill in every command first: one bad label must not leave half a queue.
  const jobs = chosen.map(u => ({ kind: "gate", unitId: u.id, cmd: fillCommand(step.gate.unit_cmd, u.labels) }));
  if (!jobs.length) return [];
  queueUnitList(db, project, step);
  const queued = jobs.map(j => push(db, project, step, j));
  queueUnitList(db, project, step);
  return queued;
}

// The oldest queued job, marked as running. A unit's gate takes the unit's
// version now, from the list that was read just before it.
export function claimJob(db, project) {
  for (const job of db.jobs) {
    if (job.status !== "queued") continue;
    if (job.unitId) {
      const list = (db.units || {})[job.stepId];
      const unit = list && list.units.find(u => u.id === job.unitId);
      if (!unit || unit.status !== "made") {
        Object.assign(job, { status: "cancelled", finished: Date.now(), log: "There is nothing to judge any more.\n" });
        continue;
      }
      job.version = unit.version;
    } else if (job.kind !== "units") {
      db.steps[job.stepId] = Object.assign({}, db.steps[job.stepId], { status: "running" });
    }
    job.status = "running";
    job.claimed = Date.now();
    job.projectId = job.projectId || project.id;
    job.cwd = job.cwd || project.root;
    return job;
  }
  return null;
}

export function finishJob(db, job, { status, exitCode = null, output = "" }) {
  job.status = status;
  job.finished = Date.now();
  job.exitCode = exitCode;
  const passed = status === "done" && exitCode === 0;

  if (job.kind === "units") {
    db.units = db.units || {};
    const old = db.units[job.stepId] || { units: [], unmatched: [] };
    try {
      if (!passed) throw new Error(`the units command stopped with exit ${exitCode}`);
      db.units[job.stepId] = { ...parseUnits(output), readAt: Date.now(), error: null };
    } catch (e) {
      // Keep the last good list on screen, next to the reason it is not current.
      db.units[job.stepId] = { ...old, readAt: Date.now(), error: e.message, jobId: job.id };
      job.status = "failed";
      job.log += `\n${e.message}\n`;
    }
    return;
  }
  // A job that never got an exit code was not stopped by its gate.
  const result = passed ? "passed" : exitCode === 0 ? "failed" : verdict(exitCode, job.cmd);
  if (job.kind === "gate" && result === "norun") job.status = "norun";
  if (job.unitId) {
    db.unitResults = db.unitResults || {};
    const results = (db.unitResults[job.stepId] = db.unitResults[job.stepId] || {});
    results[job.unitId] = { status: result, version: job.version, jobId: job.id, at: Date.now() };
    return;
  }
  const st = db.steps[job.stepId] || {};
  if (job.kind === "gate") st.status = result;
  else st.status = status === "done" ? "review" : "failed";
  db.steps[job.stepId] = st;
}

// RESET: forget the results, and drop jobs that a stopped worker left behind.
export function resetStep(db, step) {
  if (!hasUnits(step)) return;
  if (db.unitResults) delete db.unitResults[step.id];
  for (const j of db.jobs) if (j.stepId === step.id && isActive(j)) j.status = "cancelled";
}
