// The versions of a unit that can be looked at: the one in the game, one that
// waits for a choice (`next`), and those the game kept (`versions`).

export const when = t => new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function versionsOf(unit) {
  const made = unit.status === "made" ? [{ kind: "game", version: unit.version, title: "In the game", at: unit.at, view: unit.view }] : [];
  const next = unit.next ? [{ kind: "next", version: unit.next.version, title: unit.next.title || "The new version", at: unit.next.at, note: unit.next.message, view: unit.next.view }] : [];
  const kept = (unit.versions || []).filter(v => v.version !== unit.version)
    .map(v => ({ kind: "kept", version: v.version, title: v.title || "Earlier version", at: v.at, note: v.message, view: v.view }));
  return [...made, ...next, ...kept];
}

export const keptVersion = (unit, version) => (unit.versions || []).find(v => v.version === version) || null;

// "Repaired, 31 Dec 2026, 17:23, passed". The status is only for a version the gate has judged.
export const labelOf = (v, status) => [v.title, v.at && when(v.at), status].filter(Boolean).join(", ");
