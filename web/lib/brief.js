// What a step needs to know before anyone can do it, such as what the coming
// playtest is about. The game writes it in a file and names it in pipeline.json:
//
//   "brief": { "name": "Playtest data", "file": "docs/playtests/NEXT.md", "needs": ["What to test"] }
//
// Without the file, or with an empty heading, the step is blocked. A sign-off
// belongs to the text it was given for, so a new text makes the step due again.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileInside } from "./picture.js";

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

// The headings in `needs` that are missing from a Markdown text, or have nothing under them.
export function missingParts(text, needs = []) {
  const lines = text.split(/\r?\n/);
  return needs.filter(want => {
    const at = lines.findIndex(l => (l.match(HEADING) || [])[2]?.toLowerCase() === want.toLowerCase());
    if (at === -1) return true;
    const level = lines[at].match(HEADING)[1].length;
    for (const l of lines.slice(at + 1)) {
      const h = l.match(HEADING);
      if (h && h[1].length <= level) return true;
      if (!h && l.trim()) return false;
    }
    return true;
  });
}

// null for a step that needs no brief. `missing` says why it can't be used.
export function readBrief(root, step) {
  if (!step.brief) return null;
  const { name = "Brief", file, needs = [], past = null } = step.brief;
  const brief = { name, file, needs, past, text: "", version: null, missing: null };
  if (typeof file !== "string" || !file) return { ...brief, missing: "pipeline.json doesn't say which file it is in" };
  try {
    brief.text = fs.readFileSync(fileInside(root, file), "utf8");
  } catch (e) {
    return { ...brief, missing: e.message };
  }
  const parts = missingParts(brief.text, needs);
  if (!brief.text.trim()) brief.missing = `${file} is empty`;
  else if (parts.length) brief.missing = `${file} has nothing under ${parts.map(p => `"${p}"`).join(" and ")}`;
  brief.version = crypto.createHash("sha256").update(brief.text).digest("hex").slice(0, 16);
  return brief;
}

// The earlier ones, from `past.files`: a folder and a file name with one *, such
// as docs/playtests/*.md. Newest first by name, so names start with a date.
export function pastBriefs(root, step) {
  const { past, file: current } = step.brief || {};
  if (!past || typeof past.files !== "string") return [];
  const dir = path.posix.dirname(past.files);
  const [start, end, more] = path.posix.basename(past.files).split("*");
  if (end === undefined || more !== undefined || dir.includes("*")) throw new Error(`${past.files} needs one * in the file name`);
  let names;
  try {
    names = fs.readdirSync(path.join(root, dir));
  } catch {
    return [];    // no folder yet, so nothing earlier
  }
  return names
    .filter(n => n.length >= start.length + end.length && n.startsWith(start) && n.endsWith(end) && path.posix.join(dir, n) !== current)
    .sort().reverse()
    .map(n => {
      const file = path.posix.join(dir, n);
      const text = fs.readFileSync(fileInside(root, file), "utf8");
      const title = text.split(/\r?\n/).map(l => l.match(HEADING)).find(Boolean);
      return { file, title: title ? title[2] : n, text };
    });
}

// A result counts for the brief it was given for. A brief that is gone after
// the sign-off changes nothing: that work was done.
export function statusWithBrief(st, brief) {
  const status = st.status || "todo";
  const judged = status === "passed" || status === "failed";
  return judged && brief && brief.version && !brief.missing && st.briefVersion !== brief.version ? "todo" : status;
}
