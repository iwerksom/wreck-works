// Which actions a step has and a unit offers. Apart from actions.js, which checks
// input and stays on the server, so that the browser doesn't load that part.
import { hasUnits } from "./units.js";

export const actionsOf = step => (Array.isArray(step.actions) ? step.actions : []);

// In a step with units an action is for one unit, unless it says "for": "step".
export const isForUnit = (step, action) => hasUnits(step) && action.for !== "step";

// "for": "version": for one of the versions that the game kept, such as putting it back.
export const isForVersion = action => action.for === "version";

// "for": "file": a person says which unit a file belongs to that the game couldn't place.
export const isForFile = action => action.for === "file";

// The game's list says what can be done for a unit now.
export const isOffered = (unit, id) => Array.isArray(unit.actions) && unit.actions.includes(id);

// Which buttons to show: for the whole step, for one unit, or for one of the
// versions it kept. `place` picks a part of a unit's: "fix" is those that mend a
// fault, which go in "What to do" when it failed, and "view" is all the others.
export function buttonsFor(step, { unit = null, version = null, place = null } = {}) {
  return actionsOf(step).filter(a => {
    if (isForUnit(step, a) !== Boolean(unit)) return false;
    if (!unit) return true;
    if (version) return isForVersion(a);
    return !isForVersion(a) && isOffered(unit, a.id) && (!place || (a.place === "fix") === (place === "fix"));
  });
}

// The buttons that belong to one of the two pictures in the compare window: [those
// under the one in the game, those under the other]. Beside a new version, "keep_old"
// chooses the one in the game and "use" the new one. An earlier version has its own.
// An action that asks something needs its form, so it stays apart.
export function choicesFor(step, unit, other) {
  if (!other) return [[], []];
  if (other.kind === "kept") return [[], buttonsFor(step, { unit, version: other.version }).filter(a => !a.input)];
  const named = id => buttonsFor(step, { unit }).filter(a => a.id === id && !a.input);
  return [named("keep_old"), named("use")];
}

// What a person still has to do after an action, when its button is gone and its
// steps with it. null when it didn't work, while the button is there, and after a
// day: by then it is done, or forgotten.
const DAY = 24 * 60 * 60 * 1000;
export function stepsAfter(step, unit, did, now = Date.now()) {
  if (!did || !["done", "choose"].includes(did.status) || now - did.finished >= DAY) return null;
  const action = actionsOf(step).find(a => a.id === did.actionId);
  return action && action.how && !isForVersion(action) && !isOffered(unit, action.id) ? action : null;
}

export const actionTitle = action => action.title || action.id;
