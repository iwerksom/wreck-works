// How a unit's `view` is shown: a sheet of equal cells, played at its speed in
// the game. Pure, so the timing and the checks can be tested directly.

const HOLD_MS = 800; // rest on the last frame of a move that doesn't loop
const count = n => Number.isInteger(n) && n > 0;

// Why a view can't be played, or null if it can. A half-right view would show
// a wrong picture, which is worse than none.
export function viewProblem(view) {
  if (!view || typeof view !== "object") return "the game gives no picture for this";
  if (view.kind !== "sheet") return `the board can't show a "${view.kind}" yet`;
  if (typeof view.file !== "string" || !view.file) return "the view names no file";
  if (!Array.isArray(view.cell) || view.cell.length !== 2 || !view.cell.every(count)) return "the view has no cell size";
  if (!count(view.columns) || !count(view.frames)) return "the view has no columns or frames";
  if (view.order !== undefined && !(Array.isArray(view.order) && view.order.length === view.frames && view.order.every(f => Number.isInteger(f) && f >= 0))) {
    return "the view's order doesn't name a cell for each frame";
  }
  if (!(Number.isFinite(view.fps) && view.fps > 0)) return "the view has no speed";
  return null;
}

// Does the picture hold all the frames the view speaks of?
export function sheetProblem(view, width, height) {
  const cells = view.order ? Math.max(...view.order) + 1 : view.frames;
  const w = view.cell[0] * Math.min(view.columns, cells);
  const h = view.cell[1] * Math.ceil(cells / view.columns);
  return width < w || height < h ? `the sheet is ${width} × ${height}, but its frames need ${w} × ${h}` : null;
}

// The frame to show `ms` after frame 0 started.
export function frameAt(view, ms) {
  const length = (view.frames / view.fps) * 1000;
  const t = ms % (view.loop ? length : length + HOLD_MS);
  return Math.min(view.frames - 1, Math.floor((t * view.fps) / 1000));
}

// Where a frame is on the sheet: left to right, then down. With an `order` the
// frames are picked from a larger sheet, such as every frame of a clip.
export function cellOf(view, played) {
  const frame = view.order ? view.order[played] : played;
  return [(frame % view.columns) * view.cell[0], Math.floor(frame / view.columns) * view.cell[1]];
}

// [{ name, frame }] in the order they are played.
export function marksOf(view) {
  return Object.entries(view.marks || {})
    .flatMap(([name, frames]) => (Array.isArray(frames) ? frames : []).map(frame => ({ name, frame })))
    .filter(m => Number.isInteger(m.frame) && m.frame >= 0 && m.frame < view.frames)
    .sort((a, b) => a.frame - b.frame);
}

// Two versions that can be moved by one set of controls: frame n of the one is
// frame n of the other.
export const inStep = (a, b) => !viewProblem(a) && !viewProblem(b) && a.frames === b.frames && a.fps === b.fps && Boolean(a.loop) === Boolean(b.loop);
