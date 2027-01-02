// Runs a gate again by itself: a step's after one of its inputs changed or the game
// worked on it again, and a unit's after the gate itself changed. (A unit that
// changed is seen when the list is read: autoGate in jobs.js.) Like the watching of
// a folder, it looks when a worker asks for work, because without one nothing can start.
import { agentOf } from "./agents.js";
import { readBrief } from "./brief.js";
import { gateFiles, gateLooks, lookAtInputs, outOfDate } from "./inputs.js";
import { A_MINUTE, activeAction, autoGateOn, queueStepGate, queueUnitGates } from "./jobs.js";
import { hasUnits, unitStates } from "./units.js";

const LOOK_MS = 5000;
const STILL_MS = 10000;     // someone who is still saving files is not done yet
const AN_HOUR = 60 * 60 * 1000;
const MOST = 10;            // by itself in an hour, for two gates that change each other's inputs

const memory = (globalThis.__wreckRerun ||= new Map());    // project -> { looked, steps: { [id]: { looks, since } } }

const oftenEnough = (db, step, unitId, now) =>
  db.jobs.filter(j => j.stepId === step.id && (j.unitId || null) === unitId && j.auto && now - j.created < AN_HOUR).length >= MOST;

// The units that another gate judged, if looking at them again takes no more than a
// minute. Otherwise they stay out of date, and there is a button for them.
function oldUnits(db, step, now) {
  const states = unitStates(step, db);
  const ids = Object.keys(states).filter(id => states[id].oldGate && !oftenEnough(db, step, id, now));
  const took = ids.map(id => db.jobs.find(j => j.id === states[id].jobId)).reduce((sum, j) => sum + (j ? j.finished - j.claimed : 0), 0);
  return took > A_MINUTE ? [] : ids;
}

// What changed since the gate was done, as text, or null. A gate may write to its own
// inputs. That makes its result out of date, but it must not start itself again.
function changeOf(root, step, st) {
  if (!outOfDate(root, step, st)) return null;
  const now = JSON.stringify(lookAtInputs(root, step.inputs));
  return st.remade || now !== JSON.stringify(st.settled || st.inputs) ? now : null;
}

export function rerunGates(db, project, steps, now = Date.now()) {
  const mine = memory.get(project.id) || { looked: 0, steps: {} };
  memory.set(project.id, mine);
  if (now - mine.looked < LOOK_MS) return [];
  mine.looked = now;
  const queued = [];
  for (const step of steps) {
    const units = hasUnits(step);
    if (units) {
      // Also when its gate doesn't start by itself: the old results don't count.
      const looks = gateLooks(project.root, gateFiles(project.root, step.gate || {}));
      if (looks && (db.gateNow || {})[step.id] !== looks) db.gateNow = { ...db.gateNow, [step.id]: looks };
    }
    const st = db.steps[step.id];
    const agent = agentOf(db, step.id);
    const may = autoGateOn(db, step) && !activeAction(db, step.id) && !(agent && agent.state === "working");
    const old = may && units ? oldUnits(db, step, now) : [];
    const looks = !may ? null : units ? old.length > 0 && db.gateNow[step.id] : st && !st.signed ? changeOf(project.root, step, st) : null;
    const before = mine.steps[step.id];
    if (!looks) { delete mine.steps[step.id]; continue; }
    if (!before || before.looks !== looks) { mine.steps[step.id] = { looks, since: now }; continue; }
    if (now - before.since < STILL_MS) continue;
    if (units) {
      delete mine.steps[step.id];
      queued.push(...queueUnitGates(db, project, step, { changed: old }));
      continue;
    }
    if (oftenEnough(db, step, null, now)) continue;
    const brief = readBrief(project.root, step);
    if (brief && brief.missing) continue;
    delete mine.steps[step.id];
    queued.push(queueStepGate(db, project, step, brief && brief.version, true));
  }
  return queued;
}
