// What a gate's console output says, for a person: which checks passed, what is
// wrong, and a task to hand to an AI agent. The format is in
// docs/PIPELINE-SCHEMA.md ("What the board reads from the output"). Output in
// another form is fine: then the summary says so and points at the console.
//
// Pure on purpose, like units.js, so it can be tested directly.
import { askToReport } from "./agents.js";
import { statusWord } from "./units.js";

const OURS = /^(\$ |input: |\[exit -?\d+\]$)/;    // lines the worker puts around the output
const CHECK = /^(ok|FAIL)\s+(\S.*)$/;

const linesOf = log => log.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l && !OURS.test(l));

// -> { checks: [{ name, ok, count, details }], notes }. count is the number the
// gate gave, which can be higher than the details it printed.
export function readReport(log = "") {
  const checks = [];
  const notes = [];
  let open = null;    // the check that indented lines belong to
  for (const line of linesOf(log)) {
    if (line.startsWith("::")) continue;          // the same fault again, for GitHub
    const m = line.match(CHECK);
    if (m) {
      const [, name, count] = m[2].split(/\s{2,}|\t/)[0].match(/^(.*?)(?::\s*(\d+))?$/);
      open = { name, ok: m[1] === "ok", count: count ? Number(count) : null, details: [] };
      checks.push(open);
    } else if (/^\s/.test(line)) {
      if (open) open.details.push(line.trim());
    } else {
      open = null;
      notes.push(line);
    }
  }
  return { checks, notes };
}

const sentence = s => (/[.!?]$/.test(s) ? s : s + ".");

// The run in one or two sentences. The exit code decides, never the text: a gate
// that crashed after five times "ok" has not passed.
export function headline(job, { checks, notes }) {
  if (job.status === "queued") return "Waiting for the worker.";
  if (job.status === "running") return "The gate is running.";
  if (job.status === "cancelled") return "This run was cancelled, so it says nothing about the game.";
  if (job.status === "norun") return "The gate could not run, so nothing was checked.";
  const bad = checks.filter(c => !c.ok);
  const last = checks.length && notes.length ? sentence(notes.at(-1)) + " " : "";
  if (job.status === "done") return last + (checks.length && !bad.length ? (checks.length === 1 ? "The check passed." : `All ${checks.length} checks passed.`) : "The gate passed.");
  if (!bad.length) return "The gate failed without naming a check. The console shows how far it came.";
  if (bad.length > 4) return `${last}${bad.length} of ${checks.length} checks failed.`;
  return last + bad.map(c => (c.count ? `${c.count} failed ${c.name}` : `${c.name} failed`)).join(", ") + ".";
}

// What the game says to do about a check that failed: gate.fixes in pipeline.json.
export const fixFor = (step, check) => {
  const fixes = step.gate.fixes || {};
  return Object.hasOwn(fixes, check.name) ? fixes[check.name] : null;
};

export const moreThanShown = check => Math.max(0, (check.count || 0) - check.details.length);

const TAIL = 60;    // lines of console in the task, when the output named no check

// The task, to paste into an agent that knows nothing about this board. With
// `unit` it is about that one, with its `faults` and what the person added.
export function agentPrompt({ job, step, projectName, report, board = null, unit = null, faults = [], words = "" }) {
  const bad = report.checks.filter(c => !c.ok);
  const norun = job.status === "norun";
  const tail = linesOf(job.log || "").slice(-TAIL);
  const parts = [
    `${unit ? `"${unit.title || unit.id}" ${norun ? "could not be checked by" : "failed"} the gate "${step.name}"` : `The gate "${step.name}" ${norun ? "could not run" : statusWord(job.status)}`} in ${projectName}. ${norun ? "Find out what stops it, and fix that." : "Find the cause and fix it."}`,
    [`Project folder: ${job.cwd}`, `Command, from that folder: ${job.cmd}`, `Exit code: ${job.exitCode}`, `It passes when: ${step.gate.criteria}`].join("\n"),
    words.trim() && `What I want you to know: ${words.trim()}`,
    unit && [`Its id in the game's list: ${unit.id}`, sheetLine("In the game now", unit.view), unit.message].filter(Boolean).join("\n"),
    step.why && `Why this gate exists: ${step.why}`,
    step.manual_recipe && `How the step is done: ${step.manual_recipe}`,
    ...(!norun && bad.length ? bad.map(c => [
      `Failed: ${c.name}${c.count ? ` (${c.count})` : ""}`,
      ...c.details.map(d => `- ${d}`),
      moreThanShown(c) > 0 && `- and ${moreThanShown(c)} more, which the gate did not print`,
      fixFor(step, c) && `What to do: ${fixFor(step, c)}`,
    ].filter(Boolean).join("\n")) : [tail.length ? `The end of the console output:\n${tail.join("\n")}` : "It printed nothing."]),
    faults.map(f => fixFor(step, { name: f.rule }) && `What to do about ${f.rule}: ${fixFor(step, { name: f.rule })}`).filter(Boolean).join("\n"),
    [
      "Run the command first: the files may have changed since this result.",
      "Fix the cause, not the gate: don't loosen a check, and don't accept a fault on my behalf.",
      "If something can be fixed in more than one way and the choice changes the game, ask me.",
      unit && "If it can't be repaired and has to be made again, say so. Ask me before anything that costs money or credits, and show me what you would ask for.",
      unit && "Keep a copy of the version in the game before you replace it.",
      "Run the command again when you are done, and tell me what you changed and what it says now.",
    ].filter(Boolean).join("\n"),
    askToReport(board, step.id, unit && unit.id),
  ];
  return parts.filter(Boolean).join("\n\n") + "\n";
}

const sheetLine = (what, view) => view && `${what}: ${view.file} (a sheet of ${view.frames} pictures, ${view.columns} in a row, each ${view.cell.join(" x ")})`;

// The task when a new version is not good enough, in the words of the person who
// looked at it. `job` is the action that made the version, when it is known.
export function redoPrompt({ step, unit, job, projectName, words, board = null }) {
  const next = unit.next || {};
  const tail = job ? linesOf(job.log || "").slice(-TAIL) : [];
  return [
    `In ${projectName}, a new version of "${unit.title || unit.id}" waits for my choice, and it is not good enough. Make a better one.`,
    `What is wrong with it: ${words.trim()}`,
    [job && `Project folder: ${job.cwd}`, `Step: ${step.name}`, sheetLine("In the game now", unit.view), sheetLine("The new version", next.view)].filter(Boolean).join("\n"),
    job && job.cmd && `The last command here, from that folder: ${job.cmd}${tail.length ? `\nIt said:\n${tail.join("\n")}` : ""}`,
    `It has to pass this: ${step.gate.criteria}`,
    [
      "Look at both sheets first, and tell me what you think causes it.",
      "Fix the tool that made it, so others made the same way get better too. Don't loosen a check.",
      "Leave the result as a new version that waits for my choice. Don't put it in the game: I compare them on the board.",
      "Tell me what you changed, and what I should look at.",
    ].join("\n"),
    askToReport(board, step.id, unit.id),
  ].filter(Boolean).join("\n\n") + "\n";
}
