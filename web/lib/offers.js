// Which actions a step has and a unit offers. Apart from actions.js, which checks
// input and stays on the server, so that the browser doesn't load that part.
import { hasUnits } from "./units.js";

export const actionsOf = step => (Array.isArray(step.actions) ? step.actions : []);

// In a step with units an action is for one unit, unless it says "for": "step".
export const isForUnit = (step, action) => hasUnits(step) && action.for !== "step";

// "for": "version": for one of the versions that the game kept, such as putting it back.
export const isForVersion = action => action.for === "version";

// The game's list says what can be done for a unit now.
export const isOffered = (unit, id) => Array.isArray(unit.actions) && unit.actions.includes(id);

export const actionTitle = action => action.title || action.id;
