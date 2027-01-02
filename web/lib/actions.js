// What a person can have the game do, besides judging it: import a clip, put an
// earlier version back, pick other frames. The game describes each one in
// pipeline.json (format in docs/PIPELINE-SCHEMA.md): a command, and a JSON Schema
// for what it needs to know. The board draws the form and queues the command; it
// never knows what the action means, and an action never marks anything as passed.
import Ajv from "ajv";
import { actionsOf, isForFile, isForUnit, isForVersion, isOffered } from "./offers.js";
import { fillCommand } from "./units.js";
import { keptVersion } from "./versions.js";

export const CHOOSE = 3;    // the exit code for "a person has to choose first"

// Throws what is wrong with the input, in the words of the schema. An action
// without a schema takes nothing.
export function checkInput(action, input) {
  if (!action.input) return {};
  let valid;
  try {
    valid = new Ajv({ strict: false, allErrors: true, logger: false }).compile(action.input);
  } catch (e) {
    throw new Error(`the input schema of "${action.id}" can't be used: ${e.message}`);
  }
  const value = input === undefined ? {} : input;
  if (!valid(value)) throw new Error(valid.errors.map(e => `${e.instancePath.slice(1) || "input"} ${e.message}`).join("; "));
  return value;
}

// { cmd, input } for the worker. The input goes to the command as JSON on stdin,
// so nothing a person typed gets into the shell.
// `version` is one the game kept, for an action that is for a version, and `file` one
// that it couldn't place, for an action that is for a file.
export function prepare(step, id, unit, input, version = null, file = null) {
  const action = actionsOf(step).find(a => a && a.id === id);
  if (!action) throw new Error(`this step has no action "${id}"`);
  if (typeof action.cmd !== "string" || !action.cmd.trim()) throw new Error(`action "${id}" has no cmd`);
  if (isForUnit(step, action)) {
    if (!unit) throw new Error(`"${id}" is for one unit: say which`);
    if (isForVersion(action)) {
      if (!keptVersion(unit, version)) throw new Error(`the game has no version "${version}" of ${unit.id} any more`);
    } else if (isForFile(action)) {
      if (typeof file !== "string" || !file || /^-|\p{Cc}/u.test(file)) throw new Error("say which file, by a name that can be used in a command");
    } else if (!isOffered(unit, id)) throw new Error(`"${id}" can't be done for ${unit.id} now`);
  } else if (unit) throw new Error(`"${id}" is for the whole step`);
  return { action, cmd: fillCommand(action.cmd, unit ? { ...unit.labels, ...(isForVersion(action) ? { version } : {}) } : {}, isForFile(action) ? { file } : {}), input: checkInput(action, input) };
}
