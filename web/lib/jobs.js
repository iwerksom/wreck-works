// Adding jobs to a project's queue, and what a finished job means for its step.
import { CHOOSE, prepare } from "./actions.js";
import { gateFiles, gateLooks, lookAtInputs } from "./inputs.js";
import { agentOf, forgetAgent } from "./agents.js";
import { actionTitle, isOffered } from "./offers.js";
import { demands, missingService } from "./services.js";
import { fillCommand, hasUnits, isActive, isDue, parseUnits, unitStates, verdict } from "./units.js";
import { keptVersion } from "./versions.js";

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

export function queueStepGate(db, project, step, briefVersion = null, auto = false) {
  const job = push(db, project, step, { kind: "gate", cmd: step.gate.cmd, inputs: step.inputs || [], ...demands(step, step.gate), ...(auto ? { auto: true } : {}) });
  db.steps[step.id] = Object.assign({}, db.steps[step.id], { status: "queued", lastJobId: job.id, briefVersion });
  return job;
}

// The game does something for a step or for one unit. It never says whether the
// work is good: see claimJob and finishJob, which leave the result to the gate.
export function queueAction(db, project, step, { actionId, unitId = null, input, version = null, file = null }) {
  const list = (db.units || {})[step.id];
  const unit = unitId === null ? null : list && list.units.find(u => u.id === unitId);
  if (unitId !== null && !unit) throw new Error(`no unit "${unitId}" in the list`);
  const { action, cmd, input: given } = prepare(step, actionId, unit, input, version, file);
  if (action.for === "file" && !isLost(list, file)) throw new Error(`the game no longer asks what ${file} is`);
  if (activeAction(db, step.id, unitId)) throw new Error("something is already queued or running here; RESET drops what a stopped worker left behind");
  // You act on what it made, so its last word has been read.
  const agent = agentOf(db, step.id, unitId);
  if (agent && agent.state !== "working") forgetAgent(db, step.id, unitId);
  // The list first, so that claimJob sees whether this can still be done.
  if (unit) queueUnitList(db, project, step);
  const job = push(db, project, step, {
    kind: "action", actionId, title: actionTitle(action), cmd, input: given, ...demands(step, action), ...(unit ? { listCmd: step.units } : {}),
    ...(unit ? { unitId, nextSeen: unit.next ? unit.next.version : null, ...(action.for === "version" ? { useVersion: version } : {}), ...(action.for === "file" ? { useFile: file } : {}) } : {}),
  });
  if (hasUnits(step)) queueUnitList(db, project, step);    // what it made, and in which version
  return job;
}

// Without a unit: any action of the step. With null: only one for the whole step.
export const activeAction = (db, stepId, unitId) =>
  db.jobs.find(j => j.stepId === stepId && j.kind === "action" && isActive(j) && (unitId === undefined || (j.unitId || null) === unitId)) || null;

const isLost = (list, file) => list.unmatched.some(f => f.file === file);

// Why a queued action may not start any more, or null.
function actionProblem(db, job) {
  const list = (db.units || {})[job.stepId];
  if (!list || list.error) return "The list of units could not be read, so nothing was done.";
  const unit = list.units.find(u => u.id === job.unitId);
  if (unit && job.useVersion) return keptVersion(unit, job.useVersion) ? null : "The game doesn't have that version any more, so nothing was done.";
  if (unit && job.useFile) return isLost(list, job.useFile) ? null : "The game no longer asks what that file is, so nothing was done.";
  if (!unit || !isOffered(unit, job.actionId)) return "This can't be done any more, so nothing was done.";
  // Someone looked at one version, so the choice may not land on another.
  if ((unit.next ? unit.next.version : null) !== job.nextSeen) return "The new version was replaced after you chose. Look at it again.";
  return null;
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
// { units: "all" } for every made unit, or { changed: [ids] }, which the board
// starts by itself (autoGate).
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
    if (which.changed) chosen = chosen.filter(u => which.changed.includes(u.id));
  }
  chosen = chosen.filter(u => !["queued", "running"].includes(states[u.id].status));
  // Fill in every command first: one bad label must not leave half a queue.
  const files = gateFiles(project.root, step.gate);
  const jobs = chosen.map(u => ({ kind: "gate", unitId: u.id, cmd: fillCommand(step.gate.unit_cmd, u.labels), gateFiles: files, listCmd: step.units, ...demands(step, step.gate), ...(which.changed ? { auto: true } : {}) }));
  if (!jobs.length) return [];
  queueUnitList(db, project, step);
  const queued = jobs.map(j => push(db, project, step, j));
  const after = queueUnitList(db, project, step);
  if (which.changed) after.judged = jobs.map(j => j.unitId);
  return queued;
}

// Runs the gate for units that changed since the list was read before, unless a
// person switched that off for the step. Not when many changed at once, as after
// switching branches: that would hold up the queue, and there is a button for it.
const AT_ONCE = 10;
export const A_MINUTE = 60000;
export function autoGateOn(db, step) {
  const { autoGate: chosen, lastJobId } = db.steps[step.id] || {};
  if (!step.gate || !(hasUnits(step) ? step.gate.unit_cmd : step.gate.cmd && step.gate.kind !== "review")) return false;
  if (typeof chosen === "boolean") return chosen;
  // A long one for a whole step, such as all the tests in Unity, only when a person wants that.
  const last = hasUnits(step) ? null : db.jobs.find(j => j.id === lastJobId);
  return !(last && last.finished - last.claimed > A_MINUTE);
}
export function autoGate(db, project, step, changed) {
  if (!changed.length || changed.length > AT_ONCE || !autoGateOn(db, step)) return [];
  return queueUnitGates(db, project, step, { changed });
}

// The made units in a new list that were not there before, or in another version.
// Nothing counts as changed the first time a list is read.
function changedSince(old, list, judged = []) {
  if (!old.readAt) return [];
  const before = new Map(old.units.map(u => [u.id, u.version]));
  // A gate that touches its own unit would start itself for ever.
  return list.units.filter(u => u.status === "made" && before.get(u.id) !== u.version && !judged.includes(u.id)).map(u => u.id);
}

// A person accepts the faults that the last gate run found in these units. The
// game's own command writes that down and judges the unit again, so the board
// never overrules a gate: what is not accepted still fails.
export function queueAccept(db, project, step, { unitIds, by, why }) {
  const accept = step.gate.accept;
  const typed = Object.entries({ by, why }).map(([k, v]) => {
    const text = typeof v === "string" ? v.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
    if (!text) throw new Error(k === "by" ? "say who accepts it" : "say why it is good enough");
    if (text.length > 300) throw new Error("keep the name and the reason under 300 characters");
    return [k, text];
  });
  const text = Object.fromEntries(typed);
  const list = (db.units || {})[step.id];
  const states = unitStates(step, db);
  const jobs = [...new Set(unitIds)].map(id => {
    const unit = list && list.units.find(u => u.id === id);
    const faults = unit && states[id].status === "failed" ? states[id].faults : [];
    if (!faults.length) throw new Error(`"${id}" has no fault that can be accepted`);
    // One command per rule. Each judges the unit too, and the last one is the result.
    const cmd = faults.map(f => fillCommand(accept.cmd, { ...unit.labels, rule: f.rule }, text)).join("; ");
    return { kind: "gate", unitId: id, cmd, gateFiles: gateFiles(project.root, step.gate), listCmd: step.units, ...demands(step, step.gate), accepted: { ...text, rules: faults.map(f => f.rule) }, faultsSeenIn: unit.version };
  });
  if (!jobs.length) throw new Error("choose what to accept");
  queueUnitList(db, project, step);
  const queued = jobs.map(j => push(db, project, step, j));
  queueUnitList(db, project, step);
  return queued;
}

// A person's verdict on a step, kept with the runs so the history has it.
export function signOff(db, project, step, { passed, by = null, note, briefVersion = null, signed = false }) {
  if (passed && activeAction(db, step.id)) throw new Error("the game is still at work on this step; wait for it, then look again");
  const now = Date.now();
  const job = push(db, project, step, {
    kind: "review", cmd: null, status: passed ? "done" : "failed", log: note, claimed: now, finished: now, ...(by ? { by } : {}),
  });
  db.steps[step.id] = { ...db.steps[step.id], status: passed ? "passed" : "failed", note, briefVersion, lastJobId: job.id, signed,
    inputs: lookAtInputs(project.root, step.inputs, { fresh: true }), remade: Boolean(activeAction(db, step.id)) };
  return job;
}

// A step's gate runs and sign-offs, or one unit's, newest first and without
// their logs. With kind "action", what the game was asked to do instead.
export function runsOf(db, stepId, unitId = null, kind = null) {
  return db.jobs
    .filter(j => j.stepId === stepId && (kind === "action" ? j.kind === "action" : !["units", "action"].includes(j.kind)) && (j.unitId || null) === unitId)
    .map(({ log, cwd, cmd, inputs, seen, listCmd, gateFiles, gateLooks, ...run }) => run)
    .reverse();
}

// A worker says every few seconds that it is still at a job. One that fell silent
// has stopped, so it may not hold up the others for ever.
const SILENT_MS = 60000;
const isAtWork = (job, now) => job.status === "running" && now - Math.max(job.alive || 0, job.claimed || 0) < SILENT_MS;

// What is using the graphics card, or null. There is one card for all the games.
export function gpuUser(projects, now = Date.now()) {
  for (const { project, db } of projects) {
    const job = db.jobs.find(j => j.gpu && isAtWork(j, now));
    if (job) return `${job.title || "a gate"} in ${project.name || project.id}`;
  }
  return null;
}

// Whether a job has to wait for something outside the queue: a service that is off
// or the graphics card. It then lets the others pass, and goes on by itself.
function holdUp(job, project, { services = {}, gpu = null, now }) {
  const missing = missingService(project, services, job.needs, now);
  if (missing) return missing;
  return job.gpu && gpu ? { waitingFor: { service: "gpu", name: "the graphics card", help: `In use by ${gpu}.` } } : null;
}

const readListAgain = (db, project, job, judged = null) =>
  push(db, project, { id: job.stepId }, { kind: "units", cmd: job.listCmd, ...(judged ? { judged } : {}) });
const nextList = (db, job, after = 0) => db.jobs.some(j => j.stepId === job.stepId && j.kind === "units" && j.status === "queued" && j.id > after);

// The oldest queued job that can start, marked as running. A unit's gate takes the
// unit's version now, from the list that was read just before it. A step's gate takes
// what the inputs look like now, so one that changes meanwhile shows afterwards.
//
// The jobs of one step keep their order. `lane` is what a worker asks for: "gpu" for
// jobs that use the graphics card, "rest" for the others, or nothing for both. What
// comes back may also be the check of a service, which is not in the queue.
export function claimJob(db, project, { lane = null, services, gpu, now = Date.now() } = {}) {
  const held = new Set(db.jobs.filter(j => isAtWork(j, now)).map(j => j.stepId));    // steps whose turn is taken
  for (const job of [...db.jobs]) {
    if (job.status !== "queued" || held.has(job.stepId)) continue;
    let wait;
    try {
      wait = holdUp(job, project, { services, gpu, now });
    } catch (e) {
      job.log = `${e.message}\n`;
      if (job.kind === "gate" && job.unitId) job.version = (((db.units || {})[job.stepId] || { units: [] }).units.find(u => u.id === job.unitId) || {}).version;
      finishJob(db, job, { status: "failed", exitCode: 2 });
      continue;
    }
    if (wait && wait.check) return wait.check;
    if (wait && wait.waitingFor) {
      job.waitingFor = { ...wait.waitingFor, since: job.waitingFor ? job.waitingFor.since : now };
      continue;
    }
    if (wait) {     // the check is out
      if (!job.waitingFor) held.add(job.stepId);
      continue;
    }
    // Not for this worker to start. But what it waits for is looked at above, because the
    // other one may be at a long job.
    if (lane && (lane === "gpu") !== Boolean(job.gpu)) {
      if (!job.waitingFor && !job.listAfter) held.add(job.stepId);
      continue;
    }
    if (job.waitingFor) {
      // Others passed it meanwhile, so what the list said then may be wrong now.
      delete job.waitingFor;
      if (job.listCmd) job.listAfter = now;
    }
    if (job.listAfter) {
      const list = (db.units || {})[job.stepId];
      if (!list || !(list.readAt > job.listAfter)) {
        if (!nextList(db, job)) readListAgain(db, project, job);
        continue;
      }
      delete job.listAfter;
      if (!nextList(db, job, job.id)) readListAgain(db, project, job, job.auto ? [job.unitId] : null);
    }
    if (job.kind === "action") {
      const problem = job.unitId ? actionProblem(db, job) : null;
      if (problem) {
        Object.assign(job, { status: "cancelled", finished: Date.now(), log: problem + "\n" });
        continue;
      }
      // From here on the work may differ from what the gate judged. A unit's version shows that by itself.
      if (!job.unitId) db.steps[job.stepId] = { ...db.steps[job.stepId], remade: true, remadeAt: now };
    } else if (job.unitId) {
      const list = (db.units || {})[job.stepId];
      const unit = list && list.units.find(u => u.id === job.unitId);
      if (!unit || unit.status !== "made") {
        Object.assign(job, { status: "cancelled", finished: Date.now(), log: "There is nothing to judge any more.\n" });
        continue;
      }
      // Someone looked at one picture, so the acceptance may not land on another.
      if (job.accepted && job.faultsSeenIn !== unit.version) {
        Object.assign(job, { status: "cancelled", finished: Date.now(), log: "The file was replaced after its faults were accepted. Run its gate again.\n" });
        continue;
      }
      job.version = unit.version;
      job.gateLooks = gateLooks(project.root, job.gateFiles, { fresh: true });
      if (job.gateLooks) db.gateNow = { ...db.gateNow, [job.stepId]: job.gateLooks };
    } else if (job.kind !== "units") {
      job.seen = lookAtInputs(project.root, job.inputs, { fresh: true });
      db.steps[job.stepId] = { ...db.steps[job.stepId], status: "running", remade: false };
    }
    job.status = "running";
    job.claimed = Date.now();
    job.projectId = job.projectId || project.id;
    job.cwd = job.cwd || project.root;
    return job;
  }
  return null;
}

// Returns the units that changed, when the job read the list of them.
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
      return changedSince(old, db.units[job.stepId], job.judged);
    } catch (e) {
      // Keep the last good list on screen, next to the reason it is not current.
      db.units[job.stepId] = { ...old, readAt: Date.now(), error: e.message, jobId: job.id };
      job.status = "failed";
      job.log += `\n${e.message}\n`;
    }
    return [];
  }
  // A job that never got an exit code was not stopped by its gate.
  const result = passed ? "passed" : exitCode === 0 ? "failed" : verdict(exitCode, job.cmd);
  if (["gate", "action"].includes(job.kind) && result === "norun") job.status = "norun";
  if (job.kind === "action") {       // doing something is not judging it
    if (exitCode === CHOOSE) job.status = "choose";
    return;
  }
  if (job.unitId) {
    db.unitResults = db.unitResults || {};
    const results = (db.unitResults[job.stepId] = db.unitResults[job.stepId] || {});
    results[job.unitId] = { status: result, version: job.version, jobId: job.id, at: Date.now(), gate: job.gateLooks || null };
    return;
  }
  const st = db.steps[job.stepId] || {};
  if (job.kind === "gate") Object.assign(st, { status: result, inputs: job.seen, settled: lookAtInputs(job.cwd, job.inputs, { fresh: true }) });     // settled: see rerun.js
  else st.status = status === "done" ? "review" : "failed";
  db.steps[job.stepId] = st;
}

// What a step's queued jobs wait for, outside the queue, or null.
export function waitingOf(db, stepId) {
  const jobs = db.jobs.filter(j => j.stepId === stepId && j.status === "queued" && j.waitingFor);
  return jobs.length ? { ...jobs[0].waitingFor, jobs: jobs.length } : null;
}

// A person no longer wants to wait. What hasn't started is dropped, and nothing else changes.
export function stopWaiting(db, stepId) {
  for (const job of db.jobs) {
    if (job.stepId !== stepId || job.status !== "queued" || !job.waitingFor) continue;
    Object.assign(job, { status: "cancelled", finished: Date.now(), log: `It waited for ${job.waitingFor.name}, and someone stopped the wait. Nothing was done.\n` });
    delete job.waitingFor;
    if (job.kind === "gate" && !job.unitId) db.steps[stepId] = { ...db.steps[stepId], status: "todo" };
  }
}

// RESET: forget the results, and drop jobs that a stopped worker left behind.
export function resetStep(db, step) {
  if (hasUnits(step)) {
    if (db.unitResults) delete db.unitResults[step.id];
    db.forgotten = { ...db.forgotten, [step.id]: db.nextJobId };    // runs before this stay in the history, but no longer count
  }
  for (const j of db.jobs) if (j.stepId === step.id && isActive(j)) j.status = "cancelled";
}
