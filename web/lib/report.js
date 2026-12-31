// What a gate's console output says, for a person: which checks passed, what is
// wrong, and a task to hand to an AI agent. The format is in
// docs/PIPELINE-SCHEMA.md ("What the board reads from the output"). Output in
// another form is fine: then the summary says so and points at the console.
//
// Pure on purpose, like units.js, so it can be tested directly.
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

// The task, to paste into an agent that knows nothing about this board.
export function agentPrompt({ job, step, projectName, report }) {
  const bad = report.checks.filter(c => !c.ok);
  const norun = job.status === "norun";
  const tail = linesOf(job.log || "").slice(-TAIL);
  const parts = [
    `The gate "${step.name}" ${norun ? "could not run" : statusWord(job.status)} in ${projectName}. ${norun ? "Find out what stops it, and fix that." : "Find the cause and fix it."}`,
    [`Project folder: ${job.cwd}`, `Command, from that folder: ${job.cmd}`, `Exit code: ${job.exitCode}`, `It passes when: ${step.gate.criteria}`].join("\n"),
    step.why && `Why this gate exists: ${step.why}`,
    step.manual_recipe && `How the step is done: ${step.manual_recipe}`,
    ...(!norun && bad.length ? bad.map(c => [
      `Failed: ${c.name}${c.count ? ` (${c.count})` : ""}`,
      ...c.details.map(d => `- ${d}`),
      moreThanShown(c) > 0 && `- and ${moreThanShown(c)} more, which the gate did not print`,
      fixFor(step, c) && `What to do: ${fixFor(step, c)}`,
    ].filter(Boolean).join("\n")) : [tail.length ? `The end of the console output:\n${tail.join("\n")}` : "It printed nothing."]),
    [
      "Run the command first: the files may have changed since this result.",
      "Fix the cause, not the gate: don't loosen a check, and don't accept a fault on my behalf.",
      "If something can be fixed in more than one way and the choice changes the game, ask me.",
      "Run the command again when you are done, and tell me what you changed and what it says now.",
    ].join("\n"),
  ];
  return parts.filter(Boolean).join("\n\n") + "\n";
}
