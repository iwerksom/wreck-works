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

// A gate measures, and doesn't know what matters. Accepting is only mentioned for
// a fault that the step lets a person accept.
const lookFirst = (step, faults) => [
  "First look at the work itself, not only at the gate's answer. Tell me in one or two sentences what is wrong, and whether it matters in the game. If you can't open it, say so, and don't judge it from the gate's text.",
  step.gate.accept && faults.length > 0 && "If it is good enough, change nothing, suggest that I accept it, with a reason, and stop. Never accept it yourself.",
].filter(Boolean).join(" ");

// What only this game knows, in its own words (`agent_rules`: a text or a list).
// It comes last, and can't switch off what every prompt says.
const ownRules = (step, projectName) => {
  const rules = [step.agent_rules].flat().filter(r => typeof r === "string" && r.trim());
  return rules.length > 0 && [`Rules for this step in ${projectName}. They add to what is above, and never replace it:`, ...rules.map(r => `- ${r.trim()}`)].join("\n");
};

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
    !norun && lookFirst(step, faults),
    [
      "Run the command before you change anything: the files may be newer than this result.",
      "Fix the cause, not the gate: don't loosen a check, and don't accept a fault on my behalf.",
      "If something can be fixed in more than one way and the choice changes the game, ask me.",
      unit && "If it can't be repaired and has to be made again, say so. Ask me before anything that costs money or credits, and show me what you would ask for.",
      unit && "Keep a copy of the version in the game before you replace it.",
      "Run the command again when you are done, and tell me what you changed, what it says now and what you could not test.",
    ].filter(Boolean).join("\n"),
    ownRules(step, projectName),
    askToReport(board, step.id, unit && unit.id),
  ];
  return parts.filter(Boolean).join("\n\n") + "\n";
}

// The task to give the game an action for a fault like this one, so that the next
// one has a button. It explains the format, for an agent that doesn't know the board.
export function actionPrompt({ job, step, unit, faults = [], words = "", projectName, report, board = null }) {
  const found = faults.length ? faults.map(f => `- ${f.rule}: ${f.what}`) : report.checks.filter(c => !c.ok).flatMap(c => c.details.map(d => `- ${d}`));
  const has = (step.actions || []).filter(a => a.for !== "version" && a.for !== "file").map(a => `- ${a.id}${a.place ? ` ("place": "${a.place}")` : ""}: ${a.title || a.id}. ${a.cmd}`);
  const labels = Object.keys(unit.labels || {}).map(l => `{${l}}`).join(" ");
  return [
    `In ${projectName}, "${unit.title || unit.id}" failed the gate "${step.name}", and the game suggests no action that mends it. Give the game one, so that I can start it with a button on my board, The Wreck Works.`,
    [`Project folder: ${job.cwd}`, `Step in pipeline.json: ${step.id}`, `Unit: ${unit.id}, with labels ${JSON.stringify(unit.labels || {})}`, `The gate's command: ${job.cmd}`, `The command that lists the units: ${step.units}`].join("\n"),
    [`What the gate found:`, ...found, unit.message, sheetLine("In the game now", unit.view)].filter(Boolean).join("\n"),
    words.trim() && `What I want you to know: ${words.trim()}`,
    lookFirst(step, faults),
    step.manual_recipe && `How the step is done: ${step.manual_recipe}`,
    has.length ? `The step has these actions already:\n${has.join("\n")}\nThis unit offers ${(unit.actions || []).length ? unit.actions.join(", ") : "none of them"}. If one of them mends this, find out why it isn't offered here or marked with "place": "fix", and mend that instead of adding another.` : "The step has no actions yet.",
    [
      "How an action works:",
      `- In pipeline.json, in the step's "actions": { "id": "mend", "title": "What the button says", "help": "What it does, and what it costs", "how": ["What I do before or after pressing it, a step at a time"], "place": "fix", "cmd": "python tools/mend.py ${labels}" }. "place": "fix" puts the button with the fault. The labels of the unit are filled in.`,
      `- The command that lists the units gives each unit "actions": ["mend"] when it makes sense now, and a "message" that says the next step in one or two sentences.`,
      "- The command ends with 0 when it worked, 1 when it didn't, 2 when it could not start, and 3 when I have to choose between two versions first.",
      "- It never says whether the result is good: only the gate does.",
      "- The whole format is in docs/PIPELINE-SCHEMA.md in the wreck-works repository.",
    ].join("\n"),
    [
      "Take the smallest change that mends it: an action that exists, then a new one, and new source material last.",
      "Never change the gate or its limits to make something pass. If the gate is wrong, say so.",
      "Make it work for every unit with the same fault, not only this one.",
      "Keep the version in the game until I have chosen the new one, if the action replaces something.",
      "If a command can't mend it, such as when it needs a new clip, let the action prepare that for me. It may not spend money or credits by itself.",
      "Test it on a copy, and don't change what is in the game. Then tell me what you added, what you could not test and what I should press.",
    ].join("\n"),
    ownRules(step, projectName),
    askToReport(board, step.id, unit.id),
  ].filter(Boolean).join("\n\n") + "\n";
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
    ownRules(step, projectName),
    askToReport(board, step.id, unit.id),
  ].filter(Boolean).join("\n\n") + "\n";
}
