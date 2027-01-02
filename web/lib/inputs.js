// What a step's inputs look like, so that a result can go out of date when one
// of them changes. The files are read by the panel, so this needs the panel and
// the game on the same machine, like the previews and the briefs.
//
// An entry in `inputs` is a file, a file name with * in it, or a folder (the
// files directly in it). Anything else, such as "built game", matches no file.
// It counts as absent, now and later, and so never puts anything out of date.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileInside } from "./picture.js";

const ABSENT = "absent";

// The board asks every few seconds, and an input can be a large model. A file
// is read again only when its size or one of its times changed.
const known = new Map();    // real path -> { stamp, hash }
function hashOf(real) {
  const s = fs.statSync(real);
  const stamp = [s.size, s.mtimeMs, s.ctimeMs, s.ino].join(" ");
  const old = known.get(real);
  if (old && old.stamp === stamp) return old.hash;
  const sum = crypto.createHash("sha256");
  const piece = Buffer.allocUnsafe(1 << 20);
  const fd = fs.openSync(real, "r");
  try {
    for (let n; (n = fs.readSync(fd, piece, 0, piece.length, null)); ) sum.update(piece.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  const hash = sum.digest("hex").slice(0, 16);
  known.set(real, { stamp, hash });
  return hash;
}

const isFolder = p => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() || false;
const pattern = name => new RegExp("^" + name.split(/\*+/).map(t => t.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");

// "data/*.json" -> the paths that exist. A * stands for part of one name.
function expand(root, entry) {
  let found = [""];
  for (const part of entry.split("/").filter(p => p && p !== ".")) {
    found = !part.includes("*") ? found.map(f => path.posix.join(f, part)) : found.flatMap(f => {
      const dir = path.join(root, f);
      return isFolder(dir) ? fs.readdirSync(dir).filter(n => pattern(part).test(n)).map(n => path.posix.join(f, n)) : [];
    });
  }
  return found;
}

function look(root, entry) {
  try {
    const abs = path.resolve(root, entry);
    const files = expand(root, isFolder(abs) ? entry + "/*" : entry).sort();
    const seen = [];
    for (const f of files) {
      if (isFolder(path.join(root, f))) continue;
      try {
        seen.push(`${f} ${hashOf(fileInside(root, f))}`);
      } catch { /* gone, locked, or outside the game's folder */ }
    }
    return seen.length ? crypto.createHash("sha256").update(seen.join("\n")).digest("hex").slice(0, 16) : ABSENT;
  } catch {
    return ABSENT;
  }
}

// { [entry]: what it looks like now }. Never throws: a worker is waiting for its job.
export function lookAtInputs(root, inputs = []) {
  return Object.fromEntries(inputs.map(entry => [entry, look(root, entry)]));
}

// The files that a unit's gate consists of: `gate.files`, and the files of the game
// that its command names, such as gates/clip.py.
export function gateFiles(root, gate) {
  const named = (gate.unit_cmd || "").split(/[\s;&|()"'=]+/).filter(w => w && !w.startsWith("-") && !path.isAbsolute(w) && fs.statSync(path.join(root, w), { throwIfNoEntry: false })?.isFile());
  return [...new Set([...(Array.isArray(gate.files) ? gate.files : []), ...named])];
}

// What those look like now, as one text, or null when there are none to follow.
export const gateLooks = (root, files = []) => (files.length ? JSON.stringify(lookAtInputs(root, files)) : null);

// Why a step's result no longer counts: the inputs that changed since, and
// whether the step's own tool ran since. null while the result is current, or
// when there is none. A result from before inputs were remembered has nothing
// to compare with, and stays.
export function outOfDate(root, step, st) {
  if (st.status !== "passed" && st.status !== "failed") return null;
  let inputs = [];
  if (st.inputs) {
    const now = lookAtInputs(root, step.inputs);
    inputs = Object.keys(now).filter(entry => now[entry] !== st.inputs[entry]);
  }
  return inputs.length || st.remade ? { inputs, remade: Boolean(st.remade) } : null;
}
