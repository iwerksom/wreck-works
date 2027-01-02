// A person's verdict on a step, kept in the game's own repo, so that it is there on
// every machine and git has its history:
//
//   signoffs/<step>.json   [{ by, at, passed, note, files: { [entry]: hash }, brief }]   the last one counts
//
// A verdict belongs to the files it was given for. When one of them changes it lapses.
import fs from "fs";
import path from "path";
import { lookAtInputs, outOfDate } from "./inputs.js";

const LONGEST = 1000;

export const signoffFile = step => {
  if (!/^[A-Za-z0-9_][\w.-]*$/.test(step.id)) throw new Error(`the step's id "${step.id}" can't be a file name`);
  return `signoffs/${step.id}.json`;
};

export const isSignedByPerson = step => Boolean(step.gate) && step.gate.kind === "review" && !step.units;

// What a sign-off is about: what the step says, or else its inputs and its outputs.
export const approvedEntries = step => [...new Set(step.gate.approves || [...(step.inputs || []), ...(step.outputs || [])])];

// Those that exist, for the person who signs.
export const filesToApprove = (root, step) => Object.entries(lookAtInputs(root, approvedEntries(step))).filter(([, hash]) => hash !== "absent").map(([entry]) => entry);

// Every sign-off, oldest first. A file that can't be read must not look like no sign-off at all.
export function readSignoffs(root, step) {
  const file = signoffFile(step);
  let text;
  try {
    text = fs.readFileSync(path.join(root, file), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw new Error(`${file} can't be read: ${e.message}`);
  }
  let all;
  try {
    all = JSON.parse(text);
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
  if (!Array.isArray(all) || !all.every(s => s && typeof s.by === "string" && typeof s.at === "string" && typeof s.passed === "boolean")) throw new Error(`${file} is not a list of sign-offs`);
  return all;
}

const clean = (text, what) => {
  const said = typeof text === "string" ? text.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
  if (!said) throw new Error(what);
  if (said.length > LONGEST) throw new Error(`keep it under ${LONGEST} characters`);
  return said;
};

// Adds one and returns it. The files are looked at now, so it is about what is there now.
export function writeSignoff(root, step, { passed, by, note, brief = null }, now = Date.now()) {
  const one = {
    by: clean(by, "say who signs it off"), at: new Date(now).toISOString(), passed,
    note: clean(note, passed ? "say what you checked" : "say what is wrong"),
    files: lookAtInputs(root, approvedEntries(step)), ...(brief ? { brief } : {}),
  };
  const all = [...readSignoffs(root, step), one];
  const file = path.join(root, signoffFile(step));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(all, null, 2) + "\n");
  fs.renameSync(file + ".tmp", file);
  return one;
}

// A step's state, with the last sign-off in the repo in place of what this board
// remembers. One from before they were kept there stays as it is, and so does a RESET.
export function withSignoff(root, step, st) {
  if (!isSignedByPerson(step)) return st;
  let last;
  try {
    last = readSignoffs(root, step).at(-1);
  } catch (e) {
    return { ...st, status: "failed", note: e.message, signed: null, inputs: null };
  }
  if (!last) return st.signed ? { ...st, status: "todo", note: null, signed: null } : st;
  const at = Date.parse(last.at);
  if (at <= (st.resetAt || 0)) return st;
  return {
    ...st, status: last.passed ? "passed" : "failed", note: last.note, briefVersion: last.brief || null, signed: last,
    inputs: last.files || {}, remade: Boolean(st.remade) && !(at > (st.remadeAt || 0)),
  };
}

export const lapsed = (root, step, st) => outOfDate(root, st.signed ? { ...step, inputs: approvedEntries(step) } : step, st);
