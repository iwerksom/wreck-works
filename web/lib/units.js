// A step with many units: one status per clip, map or level instead of one for
// the whole game. The game lists its units through a command (`units` in
// pipeline.json, format in docs/PIPELINE-SCHEMA.md); the panel knows only ids,
// labels and versions, never what a unit is.
//
// Pure on purpose: no files, no Next imports, so it can be tested directly.
//
// Where things are kept in a project's db:
//   db.units[stepId]       { units, unmatched, readAt, error }  the last list read
//   db.unitResults[stepId] { [unitId]: { status, version, jobId, at, gate } }
//   db.gateNow[stepId]     what the files of the gate look like (see rerun.js); a result has its own in `gate`
//   db.jobs                a job with a unitId is that unit's gate, or an action on it

import { agentOf } from "./agents.js";

const RESULT = { done: "passed", failed: "failed", norun: "norun" };
export const UNIT_STATUSES = ["missing", "waiting", "made"];
const ACTIVE = new Set(["queued", "running"]);

// A gate's exit code -> its verdict. 2 is the gate saying that nothing could be
// checked, 126 and 127 are the shell saying that the command could not start.
// None of them says anything about the game, so they don't count as failed.
// They don't count as passed either.
// Except under make, which turns every failure into a 2.
const NOT_RUN = new Set([2, 126, 127]);
const MAKE = /(^|[\s;&|(])make(\s|$)/;
export function verdict(exitCode, cmd = "") {
  if (exitCode === 0) return "passed";
  if (exitCode === 2 && MAKE.test(cmd)) return "failed";
  return NOT_RUN.has(exitCode) ? "norun" : "failed";
}

const WORDS = { todo: "not judged", outdated: "out of date", norun: "could not run", choose: "needs your choice", missing: "not made" };
export const statusWord = status => WORDS[status] || status;

// Made units that need their gate run: never judged, changed since, or not judged for lack of something.
export const isDue = status => ["todo", "outdated", "norun"].includes(status);

export const hasUnits = step => Boolean(step.units);
export const isActive = job => ACTIVE.has(job.status);

// What the lists show for a unit: while the game is at work on it, that, and not the
// result it had before. Only for the eye: what counts is still its status.
export const shownAs = ({ status, action }) => (action && isActive(action) && status !== "running" ? action.status : status);

// The same for a step, which also is at work when one of its units is.
export function stepShownAs(status, action, states = {}) {
  const all = [{ status, action }, ...Object.values(states).map(u => ({ status, action: u.action }))].map(shownAs);
  return ["running", "queued"].find(s => all.includes(s)) || status;
}

// The command's output -> { units, unmatched }. Throws with a reason the
// operator can act on: a half-understood list would show wrong statuses.
export function parseUnits(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`the units command did not print JSON: ${e.message}`);
  }
  if (!raw || raw.format !== 1) throw new Error(`unknown units format: ${raw && raw.format} (expected 1)`);
  if (!Array.isArray(raw.units)) throw new Error('the units command printed no "units" list');
  const seen = new Set();
  for (const u of raw.units) {
    if (!u || typeof u.id !== "string" || !u.id) throw new Error("a unit has no id");
    if (seen.has(u.id)) throw new Error(`unit ${u.id} is listed twice`);
    seen.add(u.id);
    if (!UNIT_STATUSES.includes(u.status)) throw new Error(`unit ${u.id} has unknown status "${u.status}"`);
    if (u.status === "made" && (typeof u.version !== "string" || !u.version)) {
      throw new Error(`unit ${u.id} is made but has no version`);
    }
    if (u.actions !== undefined && !Array.isArray(u.actions)) throw new Error(`the actions of unit ${u.id} are not a list`);
    if (u.sheets !== undefined && (!u.sheets || typeof u.sheets !== "object" || Array.isArray(u.sheets))) throw new Error(`the sheets of unit ${u.id} are not named`);
    if (u.versions !== undefined && !(Array.isArray(u.versions) && u.versions.every(v => v && typeof v.version === "string" && v.version))) throw new Error(`the versions of unit ${u.id} are not a list with a version each`);
    if (u.next && (typeof u.next.version !== "string" || !u.next.version)) throw new Error(`the next version of unit ${u.id} has no version`);
  }
  return { units: raw.units, unmatched: Array.isArray(raw.unmatched) ? raw.unmatched : [] };
}

// "gate.py {character} {move}" + labels -> the command for one unit. It ends up
// in `bash -lc`, so a value may hold only letters, digits, _ and -, and may not
// start with - or it would be read as an option. ${VAR} is left to the shell.
// `text` holds what a person typed; it goes in between quotes.
export function fillCommand(template, labels = {}, text = {}) {
  return template.replace(/(?<!\$)\{([A-Za-z_][\w-]*)\}/g, (_, name) => {
    if (Object.hasOwn(text, name)) return `'${text[name].replaceAll("'", "'\\''")}'`;
    if (!Object.hasOwn(labels, name)) throw new Error(`the unit has no label "${name}"`);
    const value = labels[name];
    if (typeof value !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(value)) {
      throw new Error(`label ${name} = ${JSON.stringify(value)} can't be used in a command`);
    }
    return value;
  });
}

// The faults in a gate's log that a person may accept: lines like "top: cut off
// at the top", for the rules that gate.accept lists.
export function faultsIn(log, rules = []) {
  const found = [];
  for (const line of log.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_][\w-]*): (.+)$/);
    if (m && rules.includes(m[1]) && !found.some(f => f.rule === m[1])) found.push({ rule: m[1], what: m[2].trim() });
  }
  return found;
}

// { [unitId]: { status, jobId, action, agent, judged } }. The tool says what exists;
// for a made unit the gate's result counts, but only for the version it was given, and
// while the gate itself is the same (`oldGate` when it isn't).
// `judged` has the result of each version, so putting one back brings its result back.
export function unitStates(step, db) {
  const list = (db.units || {})[step.id];
  const results = (db.unitResults || {})[step.id] || {};
  const active = {};
  const judged = {};
  const since = (db.forgotten || {})[step.id] || 0;
  const did = {};    // the last action per unit; it says nothing about the unit's status
  for (const j of db.jobs) {
    if (j.stepId !== step.id || !j.unitId) continue;
    if (j.kind === "action") did[j.unitId] = { status: j.status, jobId: j.id, actionId: j.actionId, finished: j.finished };
    else if (isActive(j)) active[j.unitId] = j;
    else if (j.kind === "gate" && j.version && j.id >= since && Object.hasOwn(RESULT, j.status)) {
      judged[j.unitId] = { ...judged[j.unitId], [j.version]: { status: RESULT[j.status], version: j.version, jobId: j.id, gate: j.gateLooks || null } };
    }
  }
  const gateNow = (db.gateNow || {})[step.id];
  const out = {};
  for (const u of list ? list.units : []) {
    const mine = Object.hasOwn(judged, u.id) ? judged[u.id] : {};
    const last = Object.hasOwn(results, u.id) ? results[u.id] : null;
    const r = last && last.version !== u.version && Object.hasOwn(mine, u.version) ? mine[u.version] : last;
    const job = Object.hasOwn(active, u.id) ? active[u.id] : null;
    const oldGate = Boolean(r && r.gate && gateNow && r.gate !== gateNow);     // a result from before this was kept stays
    let status = u.status;
    if (job) status = job.status;
    else if (u.status === "made") status = !r ? "todo" : r.version !== u.version || oldGate ? "outdated" : r.status;
    out[u.id] = { status, jobId: job ? job.id : r ? r.jobId : null, action: Object.hasOwn(did, u.id) ? did[u.id] : null, agent: agentOf(db, step.id, u.id), judged: mine };
    if (oldGate && status === "outdated") out[u.id].oldGate = true;
    if (status === "failed" && step.gate && step.gate.accept) {
      const judged = db.jobs.find(j => j.id === r.jobId);
      out[u.id].faults = judged ? faultsIn(judged.log, step.gate.accept.rules) : [];
    }
  }
  return out;
}

// One status for the whole step, so depends_on keeps working. Units that don't
// exist yet are counted on the board but hold nothing up.
export function stepStatus(step, db) {
  const list = (db.units || {})[step.id];
  if (!list) return "todo";
  if (list.error) return "failed";
  const all = Object.values(unitStates(step, db)).map(s => s.status);
  const made = all.filter(s => !["missing", "waiting"].includes(s));
  for (const s of ["running", "queued", "failed", "norun", "outdated"]) if (made.includes(s)) return s;
  return made.length && made.every(s => s === "passed") ? "passed" : "todo";
}
