// Space plays and pauses, as in editing software. One listener for all players
// on the page, because only one of them may answer: the one you used last, or
// else the one that appeared last. Players in one [data-together] go together.
// Behind an open window nothing answers.

const players = [];   // { el(), playing(), set(bool) }, the one that answers last

const TYPING = "textarea, select, [contenteditable], input:not([type=range]):not([type=button])";
const PRESSED = "button, summary, a[href]";

// Space belongs to a field you type in, and to a button you reached with Tab. A
// button you clicked keeps the focus too, but there Space plays. (:focus-visible
// can't tell them apart: a browser may set it as soon as any key goes down.)
export const keepsSpace = (el, byTab) => Boolean(el && el.matches) && (el.matches(TYPING) || el.isContentEditable === true || (byTab && el.matches(PRESSED)));

export function answering(all, windowEl, groupOf = p => p.el().closest("[data-together]") || p.el()) {
  const here = all.filter(p => p.el() && (!windowEl || windowEl.contains(p.el())));
  return here.length ? here.filter(p => groupOf(p) === groupOf(here.at(-1))) : [];
}

let byTab = false;     // how you last moved about: with Tab, or with the mouse
let swallow = false;   // the key up belongs to a key down that played; else it clicks the button in some browsers

function down(e) {
  if (e.code === "Tab") byTab = true;
  if (e.code !== "Space" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented || keepsSpace(e.target, byTab)) return;
  const mine = answering(players, [...document.querySelectorAll("dialog:modal")].at(-1));
  if (!mine.length) return;
  e.preventDefault();      // or the page scrolls
  swallow = true;
  if (e.repeat) return;
  const play = !mine.some(p => p.playing());
  for (const p of mine) p.set(play);
}
function up(e) {
  if (e.code === "Space" && swallow) { e.preventDefault(); swallow = false; }
}

const pointer = () => { byTab = false; };

const LISTENERS = [["keydown", down], ["keyup", up], ["pointerdown", pointer, true]];

export function addPlayer(p) {
  if (!players.length) for (const l of LISTENERS) window.addEventListener(...l);
  players.push(p);
  return () => {
    players.splice(players.indexOf(p), 1);
    if (!players.length) for (const l of LISTENERS) window.removeEventListener(...l);
  };
}

// You used this one, so Space is for it now.
export function touchPlayer(p) {
  const i = players.indexOf(p);
  if (i >= 0) players.push(...players.splice(i, 1));
}
