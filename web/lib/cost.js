// What work costs, said before anyone starts it. The game says it on an action, a
// step or a unit (`cost` in docs/PIPELINE-SCHEMA.md): a text, or an amount with its
// unit, which the board can add up. It spends nothing and keeps no account.
const number = n => n.toLocaleString("en", { maximumFractionDigits: 2 });
const counts = cost => Boolean(cost) && typeof cost === "object" && Number.isFinite(cost.amount) && typeof cost.unit === "string" && Boolean(cost.unit.trim());

// "450 Krea units", or "" when nothing is said.
export function costText(cost) {
  if (typeof cost === "string") return cost.trim();
  return counts(cost) ? `${number(cost.amount)} ${cost.unit.trim()}` : "";
}

export const costNote = cost => (counts(cost) && typeof cost.note === "string" ? cost.note.trim() : "");

// What the units that are not made yet cost together. `unsaid` is how many of them
// say nothing that can be added up, so that a total never looks complete when it isn't.
export function costToMake(units) {
  const todo = units.filter(u => u.status === "missing");
  const sums = new Map();
  let said = 0;
  for (const { cost } of todo) {
    if (!counts(cost)) continue;
    said++;
    sums.set(cost.unit.trim(), (sums.get(cost.unit.trim()) || 0) + cost.amount);
  }
  return said ? { text: [...sums].map(([unit, amount]) => costText({ amount, unit })).join(" and "), units: said, unsaid: todo.length - said } : null;
}
