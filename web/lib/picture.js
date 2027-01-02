// Reading a picture out of a game's folder for the board.
//
// The panel never serves a path that a request names. It serves the file of a
// unit that the game itself listed, and even then only a picture that really
// is inside the game's folder: a list is only the output of a script.
import fs from "fs";
import path from "path";

const starts = (buf, at, text) => buf.toString("latin1", at, at + text.length) === text;
function typeOf(buf) {
  if (starts(buf, 0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (starts(buf, 0, "RIFF") && starts(buf, 8, "WEBP")) return "image/webp";
  if (starts(buf, 0, "\xff\xd8\xff")) return "image/jpeg";
  return null;
}

// Which file of a unit is asked for. A request names a view or a sheet that the
// game listed, never a file.
export function fileOf(unit, { which, sheet, version } = {}) {
  if (sheet) return unit.sheets && Object.hasOwn(unit.sheets, sheet) && unit.sheets[sheet] ? unit.sheets[sheet].file : undefined;
  if (version) return ((unit.versions || []).find(v => v.version === version) || {}).view?.file;
  const view = which === "next" ? unit.next && unit.next.view : unit.view;
  return view ? view.file : undefined;
}

// A path the game gave -> the real file, or a reason why not.
export function fileInside(root, file) {
  let real;
  try {
    real = fs.realpathSync(path.resolve(root, file)); // follows links, so a link can't lead out
  } catch {
    throw new Error(`${file} does not exist`);
  }
  const rel = path.relative(fs.realpathSync(root), real);
  if (!rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new Error(`${file} is outside the game's folder`);
  }
  if (!fs.statSync(real).isFile()) throw new Error(`${file} is not a file`);
  return real;
}

export function readPicture(root, file) {
  if (typeof file !== "string" || !file) throw new Error("the unit has no picture");
  const real = fileInside(root, file);
  const body = fs.readFileSync(real);
  const type = typeOf(body);
  if (!type) throw new Error(`${file} is not a PNG, WebP or JPEG picture`);
  return { body, type };
}
