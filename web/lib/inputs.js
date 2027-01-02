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
function hashOf(real, s) {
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

// The files that match an entry, as [path in the game, real path, its stat]. A step can
// follow hundreds of pictures on a Windows drive, where every question about a file takes
// about a millisecond, so this asks one per file: links are followed per folder.
function filesOf(root, entry, most = Infinity) {
  const abs = path.resolve(root, entry);
  const names = expand(root, isFolder(abs) ? entry + "/*" : entry).sort();
  const top = fs.realpathSync(root);
  const folders = new Map();
  const found = [];
  for (const f of names) {
    if (found.length >= most) break;
    try {
      const dir = path.dirname(path.resolve(root, f));
      if (!folders.has(dir)) folders.set(dir, fs.realpathSync(dir));
      let real = path.join(folders.get(dir), path.basename(f));
      let s = fs.lstatSync(real);
      if (s.isSymbolicLink()) s = fs.statSync(real = fileInside(root, f));
      const rel = path.relative(top, real);
      if (s.isFile() && rel && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel)) found.push([f, real, s]);
    } catch { /* gone, or a link that leads out of the game's folder */ }
  }
  return found;
}

// Whether an entry matches any file, without looking at them all.
export function matchesFile(root, entry) {
  try {
    return filesOf(root, entry, 1).length > 0;
  } catch {
    return false;
  }
}

function look(root, entry) {
  try {
    const seen = [];
    for (const [f, real, s] of filesOf(root, entry)) {
      try {
        seen.push(`${f} ${hashOf(real, s)}`);
      } catch { /* gone or locked */ }
    }
    return seen.length ? crypto.createHash("sha256").update(seen.join("\n")).digest("hex").slice(0, 16) : ABSENT;
  } catch {
    return ABSENT;
  }
}

// What the board shows may be a moment old when looking takes long: then it is used
// again for thirty times as long as it took, so that looking never fills the panel's time.
const SLOW_MS = 50;
const lately = new Map();    // root + entry -> { looks, until }
function lookLately(root, entry) {
  const key = root + "\n" + entry;
  const old = lately.get(key);
  if (old && performance.now() < old.until) return old.looks;
  const from = performance.now();
  const looks = look(root, entry);
  const took = performance.now() - from;
  if (took > SLOW_MS) lately.set(key, { looks, until: performance.now() + 30 * took });
  else lately.delete(key);
  return looks;
}

// { [entry]: what it looks like now }. Never throws: a worker is waiting for its job.
// `fresh` for what is written down, such as with a sign-off or when a gate starts.
export function lookAtInputs(root, inputs = [], { fresh = false } = {}) {
  return Object.fromEntries(inputs.map(entry => [entry, fresh ? look(root, entry) : lookLately(root, entry)]));
}

// The files that a unit's gate consists of: `gate.files`, and the files of the game
// that its command names, such as gates/clip.py.
export function gateFiles(root, gate) {
  const named = (gate.unit_cmd || "").split(/[\s;&|()"'=]+/).filter(w => w && !w.startsWith("-") && !path.isAbsolute(w) && fs.statSync(path.join(root, w), { throwIfNoEntry: false })?.isFile());
  return [...new Set([...(Array.isArray(gate.files) ? gate.files : []), ...named])];
}

// What those look like now, as one text, or null when there are none to follow.
export const gateLooks = (root, files = [], how) => (files.length ? JSON.stringify(lookAtInputs(root, files, how)) : null);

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
