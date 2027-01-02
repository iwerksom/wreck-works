// Watching a folder: a new file in it starts the action that the game offers for
// it (`watch` in pipeline.json, format in docs/PIPELINE-SCHEMA.md). A person
// switches it on per step. The board knows files; which unit a file belongs to,
// only the game's list says (`source`), or a person when the game can't tell.
//
// It looks when a worker asks for work, because without one nothing can start.
//
// Where things are kept in a project's db:
//   db.watch[stepId] = { on, looked, error, files: { [file]: { stamp, state, ... } } }
//     here      it was there when the watch was switched on, so it is left alone
//     copying   it is new, and may not be complete yet
//     ready     it is complete; it starts as soon as the game offers the action
//     started   its action was queued, once, as jobId
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { costText } from "./cost.js";
import { queueAction, queueUnitList } from "./jobs.js";
import { actionsOf, isForFile, isForUnit, isForVersion, isOffered } from "./offers.js";
import { hasUnits } from "./units.js";

export const LOOK_MS = 3000;
export const STILL_MS = 6000;     // this long without a change, before it is read

const pattern = name => new RegExp("^" + name.split(/\*+/).map(t => t.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i");

// { "inbox/lee_walk.mp4": "size time" }, with the folders in it. Throws when the
// folder can't be read, so that a drive that is away doesn't look like an empty one.
function filesIn(root, { folder, files = ["*"] }) {
  const top = fs.realpathSync(path.resolve(root, folder));
  const rel = path.relative(fs.realpathSync(root), top);
  if (!rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) throw new Error(`${folder} is not a folder inside the game's folder`);
  const wanted = files.map(pattern);
  const found = {};
  const walk = (dir, name) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (/^[._]/.test(e.name)) continue;
      const abs = path.join(dir, e.name), file = path.posix.join(name, e.name);
      if (e.isDirectory()) walk(abs, file);
      else if (e.isFile() && wanted.some(w => w.test(e.name))) {
        const s = fs.statSync(abs, { throwIfNoEntry: false });
        if (s) found[file] = `${s.size} ${s.mtimeMs}`;
      }
    }
  };
  walk(top, path.posix.normalize(folder.replaceAll("\\", "/")).replace(/\/$/, ""));
  return found;
}

// null when it can't be opened: on Windows the program that writes it often locks it.
function contentOf(file) {
  const sum = crypto.createHash("sha256");
  const piece = Buffer.allocUnsafe(1 << 20);
  let fd;
  try {
    fd = fs.openSync(file, "r");
    for (let n; (n = fs.readSync(fd, piece, 0, piece.length, null)); ) sum.update(piece.subarray(0, n));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return sum.digest("hex").slice(0, 16);
}

// Size and time say little: Windows gives a file its full size before it is
// filled. So it also has to open, and read the same twice.
function settle(entry, abs, now) {
  if (now - entry.since < STILL_MS) return entry;
  const content = entry.stamp.startsWith("0 ") ? null : contentOf(abs);
  if (content === null) return { ...entry, since: now, content: null };
  return content === entry.content ? { stamp: entry.stamp, state: "ready", at: now } : { ...entry, content };
}

export function switchWatch(db, project, step, on) {
  const watch = step.watch;
  if (!watch || !hasUnits(step)) throw new Error("this step has nothing to watch");
  const old = (db.watch || {})[step.id] || { files: {} };
  let now = { ...old, on: false };
  if (on) {
    const action = actionsOf(step).find(a => a.id === watch.action);
    if (!action || !isForUnit(step, action) || isForVersion(action) || isForFile(action)) throw new Error(`watch.action "${watch.action}" is not an action for one unit`);
    if (action.input) throw new Error(`"${watch.action}" asks a person something, so it can't start by itself`);
    if (costText(action.cost)) throw new Error(`"${watch.action}" costs something, so a person has to start it`);
    let files;
    try {
      files = filesIn(project.root, watch);
    } catch (e) {
      throw new Error(`can't watch ${watch.folder}: ${e.message}`);
    }
    now = { on: true, error: null, files: Object.fromEntries(Object.entries(files).map(([f, stamp]) => [f, { stamp, state: "here" }])) };
  }
  db.watch = { ...db.watch, [step.id]: now };
  return now;
}

export function look(db, project, step, now = Date.now()) {
  const w = (db.watch || {})[step.id];
  if (!w || !w.on || !step.watch || !hasUnits(step) || now - (w.looked || 0) < LOOK_MS) return;
  w.looked = now;
  let there;
  try {
    there = filesIn(project.root, step.watch);
    w.error = null;
  } catch (e) {
    w.error = e.message;      // what is known about the files stays, for when the folder is back
    return;
  }
  const files = {};
  let fresh = false;
  for (const [file, stamp] of Object.entries(there)) {
    const old = Object.hasOwn(w.files, file) && w.files[file].stamp === stamp ? w.files[file] : { stamp, state: "copying", since: now };
    files[file] = old.state === "copying" ? settle(old, path.resolve(project.root, file), now) : old;
    if (files[file].state === "ready" && old.state !== "ready") fresh = true;
  }
  w.files = files;
  if (fresh) queueUnitList(db, project, step);
  const list = (db.units || {})[step.id];
  if (!list || list.error) return;
  for (const [file, entry] of Object.entries(files)) {
    if (entry.state !== "ready" || !(list.readAt > entry.at)) continue;
    const unit = list.units.find(u => u.source === file);
    if (!unit || !isOffered(unit, step.watch.action)) continue;
    try {
      const job = queueAction(db, project, step, { actionId: step.watch.action, unitId: unit.id });
      files[file] = { stamp: entry.stamp, state: "started", unitId: unit.id, jobId: job.id };
    } catch (e) {
      entry.problem = e.message;     // such as another action at work on the unit: it is tried again
    }
  }
}

// A person said what this file is, so it may start, also when it was there before the watch.
export function answered(db, stepId, file) {
  const w = (db.watch || {})[stepId];
  if (w && w.on && Object.hasOwn(w.files, file) && w.files[file].state === "here") w.files[file] = { stamp: w.files[file].stamp, state: "ready", at: Date.now() };
}

// For the board: { on, error, files: [{ file, state, unitId, job, problem }] }. A file
// that is ready but hasn't started says why: reading,
// starting, unknown, waiting or ignored.
export function watchView(db, step) {
  const w = (db.watch || {})[step.id] || { on: false, files: {} };
  const list = (db.units || {})[step.id] || { units: [], unmatched: [] };
  const why = (file, e) => {
    if (!(list.readAt > e.at)) return "reading";
    const unit = list.units.find(u => u.source === file);
    if (unit) return !e.problem && step.watch && isOffered(unit, step.watch.action) ? "starting" : "waiting";
    return list.unmatched.some(u => u.file === file) ? "unknown" : "ignored";
  };
  return { on: w.on, error: w.on ? w.error || null : null, files: !w.on ? [] : Object.entries(w.files).map(([file, e]) => {
    const unit = list.units.find(u => u.source === file);
    const job = e.jobId ? db.jobs.find(j => j.id === e.jobId) : null;
    return { file, state: e.state === "ready" ? why(file, e) : e.state, unitId: e.unitId || (unit ? unit.id : null), job: job ? job.status : null, problem: e.state === "ready" ? e.problem || null : null };
  }) };
}
