import { test } from "node:test";
import assert from "node:assert/strict";
import { actionPrompt, agentPrompt, headline, readReport, redoPrompt } from "../lib/report.js";

const REPO = `$ cd /games/margin
$ python.exe tools/ci/checks.py
ok   lfs\r
ok   data\r
FAIL deeds: 3\r
  looks.yarn:170: no deed called 'a' in data/deeds\r
  promenade.yarn:16: no deed called 'b' in data/deeds\r
4550 tracked files checked.\r

[exit 1]
`;
const step = { name: "Repository checks", why: "It breaks.", manual_recipe: "Run git add first.", gate: { criteria: "All ok." } };
const job = (log, status = "failed", exitCode = 1) => ({ log, status, exitCode, cwd: "/games/margin", cmd: "check" });
const say = (...a) => { const j = job(...a); return headline(j, readReport(j.log)); };

test("reads checks, faults and notes, without the worker's own lines", () => {
  const r = readReport(REPO);
  assert.deepEqual(r.checks.map(c => [c.name, c.ok, c.count, c.details.length]), [["lfs", true, null, 0], ["data", true, null, 0], ["deeds", false, 3, 2]]);
  assert.deepEqual(r.notes, ["4550 tracked files checked."]);
  assert.equal(say(REPO), "4550 tracked files checked. 3 failed deeds.");
});

test("a name can have a colon and spaces, and text in a second column is left out", () => {
  const r = readReport("ok   made up: wrong size         rejected: size\nFAIL sebastian throw\n       top: cut off\n");
  assert.deepEqual(r.checks.map(c => c.name), ["made up: wrong size", "sebastian throw"]);
  assert.deepEqual(r.checks[1].details, ["top: cut off"]);
});

test("the status decides, not the text", () => {
  assert.equal(say("ok   a\nok   b\n", "done", 0), "All 2 checks passed.");
  assert.match(say("ok   a\nTraceback (most recent call last):\n  File x\nValueError: y\n"), /without naming a check/);
  assert.match(say("ok   a\n", "norun", 2), /could not run/);
  assert.equal(say("PARSER OK\n", "done", 0), "The gate passed.");
  assert.equal(say("", "running", null), "The gate is running.");
});

test("indented lines after a note belong to no check", () => {
  assert.deepEqual(readReport("FAIL a\nTraceback:\n  File x\n").checks[0].details, []);
});

test("the prompt holds the task, the faults and what the gate left out", () => {
  const j = job(REPO);
  const text = agentPrompt({ job: j, step: { ...step, gate: { ...step.gate, fixes: { deeds: "Add the deed." } } }, projectName: "The Margin", report: readReport(j.log) });
  for (const part of ['"Repository checks" failed in The Margin', "Project folder: /games/margin", "- looks.yarn:170", "and 1 more", "What to do: Add the deed.", "Run git add first."]) assert.ok(text.includes(part), part);
  assert.ok(!text.includes("console output"));
});

test("without a named check the prompt gets the end of the console", () => {
  const j = job("$ cd /x\nerror CS0103\n[exit 2]\n", "norun", 2);
  const text = agentPrompt({ job: j, step, projectName: "G", report: readReport(j.log) });
  assert.match(text, /could not run in G/);
  assert.match(text, /console output:\nerror CS0103\n/);
});

test("the prompt for another try holds the person's words, both sheets and what made it", () => {
  const view = { file: "a.jpg", frames: 41, columns: 8, cell: [257, 375] };
  const unit = { id: "x/walk", title: "X: walk", view, next: { version: "2", view: { ...view, file: "b.jpg" } } };
  const j = { cwd: "/games/margin", cmd: "repair x walk", log: "$ cd /games/margin\n1035 px before, 0 px now\n[exit 3]\n" };
  const text = redoPrompt({ step, unit, job: j, projectName: "The Margin", words: " the shoes are white " });
  for (const part of ["\"X: walk\"", "wrong with it: the shoes are white\n", "In the game now: a.jpg", "The new version: b.jpg", "repair x walk\nIt said:\n1035 px", "waits for my choice"]) assert.ok(text.includes(part), part);
  assert.ok(redoPrompt({ step, unit, job: null, projectName: "G", words: "x" }).includes("b.jpg"));
});

test("a failed unit gets its own task, with the fix for its fault and the person's words", () => {
  const unit = { id: "theo/worry", title: "Theo: worry", message: "Candidate for a retake", view: { file: "w.jpg", frames: 9, columns: 3, cell: [10, 20] } };
  const j = job("FAIL theo/worry\n  still: at most 3.7\n");
  const ask = more => agentPrompt({ job: j, step: { ...step, gate: { ...step.gate, fixes: { still: "Make a new clip." } } }, projectName: "G", report: readReport(j.log), unit, faults: [{ rule: "still", what: "x" }], ...more });
  const text = ask({ words: " more fear " });
  for (const part of ['"Theo: worry" failed the gate "Repository checks" in G', "know: more fear\n", "In the game now: w.jpg", "Candidate for a retake", "about still: Make a new clip.", "- still: at most 3.7", "costs money"]) assert.ok(text.includes(part), part);
  assert.ok(!ask({}).includes("What I want you to know"));
  assert.ok(ask({ board: { origin: "http://localhost:3100", project: "g" } }).includes("&unit=theo%2Fworry"));
  assert.ok(!agentPrompt({ job: j, step, projectName: "G", report: readReport(j.log) }).includes("costs money"));
});

test("the prompt to add an action names the unit, the fault and the actions there are", () => {
  const unit = { id: "lind/listen", title: "Lindhorst: listen", labels: { who: "lind", clip: "listen" } };
  const s = { ...step, id: "talks", units: "list-them", actions: [{ id: "take", title: "Start a new take", cmd: "take {who}" }, { id: "back", for: "version", cmd: "x" }] };
  const j = job("FAIL lind/listen\n  still: at most 1.4\n");
  const ask = more => actionPrompt({ job: j, step: s, unit, faults: [], projectName: "G", report: readReport(j.log), ...more });
  const text = ask({});
  for (const part of ['"Lindhorst: listen" failed', "Step in pipeline.json: talks", "- still: at most 1.4", "- take: Start a new take. take {who}", "offers none of them", "tools/mend.py {who} {clip}", '"place": "fix"', "list-them"]) assert.ok(text.includes(part), part);
  assert.ok(!text.includes("- back"));
  assert.ok(ask({ step: { ...s, actions: undefined } }).includes("no actions yet"));
});

test("both prompts ask to look first, and mention accepting only where a person can", () => {
  const unit = { id: "lee/walk", labels: {} };
  const j = job("FAIL lee/walk\n  still: at most 1.4\n");
  const ask = (gate, faults, more = {}) => [agentPrompt, actionPrompt].map(prompt =>
    prompt({ job: { ...j, ...more }, step: { ...step, gate: { ...step.gate, ...gate } }, unit, faults, projectName: "G", report: readReport(j.log) }));
  const fault = [{ rule: "still", what: "at most 1.4" }];
  for (const text of ask({ accept: { rules: ["still"] } }, fault)) assert.match(text, /First look at the work itself.*can't open it, say so.*suggest that I accept it.*and stop\. Never accept it yourself/);
  for (const text of [...ask({}, fault), ...ask({ accept: { rules: ["hole"] } }, [])]) {
    assert.match(text, /First look at the work itself/);
    assert.doesNotMatch(text, /suggest that I accept/);
  }
  assert.doesNotMatch(ask({}, [], { status: "norun" })[0], /First look/, "nothing was judged");
});

test("the prompt to add an action shows where the work is, and leaves the gate alone", () => {
  const view = { kind: "sheet", file: "art/lee.png", cell: [10, 20], columns: 3, frames: 9 };
  const j = job("FAIL lee/walk\n  still: at most 1.4\n");
  const ask = unit => actionPrompt({ job: j, step, unit, faults: [], projectName: "G", report: readReport(j.log) });
  const text = ask({ id: "lee/walk", labels: {}, view });
  for (const part of ["In the game now: art/lee.png", "Never change the gate", "what you could not test"]) assert.ok(text.includes(part), part);
  assert.ok(!ask({ id: "lee/walk", labels: {} }).includes("In the game now"), "only when the game gives it");
});

test("a game's own rules come after the general ones, in every prompt", () => {
  const unit = { id: "lee/walk", labels: {} };
  const j = job("FAIL lee/walk\n  still: at most 1.4\n");
  const ask = agent_rules => {
    const about = { job: j, step: { ...step, agent_rules }, unit, projectName: "G", words: "x", report: readReport(j.log) };
    return [agentPrompt(about), agentPrompt({ ...about, unit: null }), actionPrompt(about), redoPrompt(about)];
  };
  for (const text of ask(["Judge it at game speed.", " Clips are not in git. "])) {
    assert.ok(text.endsWith("Rules for this step in G. They add to what is above, and never replace it:\n- Judge it at game speed.\n- Clips are not in git.\n"), text.slice(-200));
  }
  for (const text of ask("Only one.")) assert.ok(text.includes("\n- Only one.\n"));
  for (const none of [undefined, null, [], "", [" ", 3, null]]) for (const text of ask(none)) assert.ok(!text.includes("Rules for this step"));
});
