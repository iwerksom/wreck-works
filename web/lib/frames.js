// Picking the frames of a move from a sheet with every frame of its clip. Pure,
// so the rules can be tested directly. A pick looks like this:
//   { frames: [12, 14, 16], marks: { hit: [14] }, fps: 12, loop: false }
// Frames and marks are the numbers on the tiles, counted from 0, so a mark stays
// on its picture when other frames are left out.
import { viewProblem } from "./play.js";

const byNumber = (a, b) => a - b;
const listed = list => (Array.isArray(list) ? list : []);
const framesOf = pick => listed(pick && pick.frames);
export const marksOn = (pick, name) => listed(((pick && pick.marks) || {})[name]);

const eachMark = (pick, change) => Object.fromEntries(Object.keys((pick && pick.marks) || {}).map(name => [name, change(marksOn(pick, name))]));

// Keep a frame, or leave it out together with its marks. `min` is how many must stay.
export function toggleFrame(pick, frame, min = 1) {
  const frames = framesOf(pick);
  if (!frames.includes(frame)) return { ...pick, frames: [...frames, frame].sort(byNumber) };
  if (frames.length <= min) return pick;
  return { ...pick, frames: frames.filter(f => f !== frame), marks: eachMark(pick, l => l.filter(f => f !== frame)) };
}

// Put a mark on a frame, or take it off. A marked frame is always kept.
export function toggleMark(pick, name, frame) {
  const frames = framesOf(pick);
  const on = marksOn(pick, name);
  return {
    ...pick,
    frames: frames.includes(frame) ? frames : [...frames, frame].sort(byNumber),
    marks: { ...pick.marks, [name]: on.includes(frame) ? on.filter(f => f !== frame) : [...on, frame].sort(byNumber) },
  };
}

// Every nth frame from first to last, of `count`. Each mark moves to the nearest
// frame that is kept. Nothing changes if fewer than `min` frames would be left.
export function takeRange(pick, { first, last, every }, count, min = 1) {
  if (![first, last, every].every(Number.isInteger) || first < 0 || every < 1) return pick;
  const frames = [];
  for (let f = first; f <= last && f < count; f += every) frames.push(f);
  if (!frames.length || frames.length < min) return pick;
  const nearest = f => frames.reduce((best, x) => (Math.abs(x - f) < Math.abs(best - f) ? x : best));
  return { ...pick, frames, marks: eachMark(pick, l => [...new Set(l.map(nearest))].sort(byNumber)) };
}

// The range that is filled in at first: what is picked now.
export function rangeOf(pick, count) {
  const frames = framesOf(pick);
  if (!frames.length) return { first: 0, last: count - 1, every: 1 };
  return { first: frames[0], last: frames.at(-1), every: Math.max(1, frames.length > 1 ? frames[1] - frames[0] : 1) };
}

// Why this sheet can't be picked from, or null.
export const pickProblem = sheet => (sheet && sheet.order ? "a sheet to pick from can't have an order" : viewProblem(sheet && { ...sheet, fps: 1 }));

// Frames a second in the game, which may differ from the number that is chosen.
export function speedOf(sheet, pick) {
  const table = ((sheet.speed || {})[pick.loop ? "loop" : "once"]) || {};
  const fps = Object.hasOwn(table, String(pick.fps)) ? table[String(pick.fps)] : pick.fps;
  return Number.isFinite(fps) && fps > 0 ? fps : null;
}

// The pick as a view, so that it plays like any other sheet.
export function viewOfPick(sheet, pick) {
  const order = framesOf(pick);
  return {
    kind: "sheet", file: sheet.file, cell: sheet.cell, columns: sheet.columns, frames: order.length, order,
    fps: speedOf(sheet, pick), loop: Boolean(pick.loop),
    marks: eachMark(pick, l => l.map(f => order.indexOf(f)).filter(i => i >= 0)),
  };
}
