import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { claimJob, finishJob, queueAction } from "../lib/jobs.js";
import { LOOK_MS, STILL_MS, answered, look, switchWatch, watchView } from "../lib/watch.js";

const step = { id: "clips", units: "list", watch: { folder: "inbox", files: ["*.mp4"], action: "import" }, gate: {}, actions: [
  { id: "import", cmd: "import {who}" }, { id: "assign", for: "file", cmd: "assign {who} --file={file}" }, { id: "ask", cmd: "x", input: { type: "object" } }] };

// A game whose list goes by the file's name, or by what a person said.
function game(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "watch-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "inbox"));
  const g = { root, project: { id: "g", root }, db: { steps: {}, jobs: [], nextJobId: 1 }, now: Date.now(), ran: [], said: {} };
  g.put = (f, text) => fs.writeFileSync(path.join(root, "inbox", f), text);
  const list = () => {
    const units = ["lee", "bo"].map(who => ({ id: who, labels: { who }, status: "missing" }));
    const unmatched = [];
    for (const f of fs.readdirSync(path.join(root, "inbox")).filter(f => f.endsWith(".mp4"))) {
      const file = `inbox/${f}`, unit = units.find(u => u.id === g.said[file] || f.startsWith(u.id));
      if (unit) Object.assign(unit, { status: "waiting", source: file, actions: ["import"] });
      else unmatched.push({ file, message: "?" });
    }
    return JSON.stringify({ format: 1, units, unmatched });
  };
  // Time passes, a look at a time, and the worker does what is queued.
  g.wait = (ms = STILL_MS + 4 * LOOK_MS, during = () => {}) => {
    for (const end = g.now + ms; g.now < end;) {
      g.now += LOOK_MS;
      t.mock.timers.setTime(g.now);
      during();
      look(g.db, g.project, step, g.now);
      for (let job; (job = claimJob(g.db, g.project));) {
        t.mock.timers.setTime(++g.now);
        if (job.kind !== "units") g.ran.push(job.cmd);
        if (job.useFile) g.said[job.useFile] = job.unitId;
        finishJob(g.db, job, { status: "done", exitCode: 0, output: job.kind === "units" ? list() : "" });
      }
    }
  };
  t.mock.timers.enable({ apis: ["Date"], now: g.now });
  g.state = f => (watchView(g.db, step).files.find(x => x.file === `inbox/${f}`) || {}).state;
  return g;
}

test("a new file starts its unit's action once, and one that was there doesn't", t => {
  const g = game(t);
  g.put("bo_old.mp4", "x");
  g.wait();
  assert.deepEqual(g.ran, [], "nothing happens until a person switches it on");
  switchWatch(g.db, g.project, step, true);
  g.put("lee_walk.mp4", "clip");
  g.put("lee_notes.txt", "x");
  g.wait();
  g.wait();
  assert.deepEqual(g.ran, ["import lee"]);
  assert.equal(g.state("bo_old.mp4"), "here");
  assert.equal(g.state("lee_notes.txt"), undefined);
  g.put("lee_walk.mp4", "another clip");
  g.wait();
  assert.deepEqual(g.ran, ["import lee", "import lee"], "a replaced file is a new one");
  switchWatch(g.db, g.project, step, false);
  g.put("lee_walk2.mp4", "x");
  g.wait();
  assert.equal(g.ran.length, 2);
});

test("a half-copied file doesn't start, also when its size and time stand still", t => {
  const g = game(t);
  switchWatch(g.db, g.project, step, true);
  const f = path.join(g.root, "inbox", "lee.mp4");
  let n = 0;
  const write = () => { const b = Buffer.alloc(64); b.fill(1, 0, ++n); fs.writeFileSync(f, b); fs.utimesSync(f, 1, 1); };
  write();
  g.wait(60000, write);
  assert.equal(g.state("lee.mp4"), "copying");
  assert.deepEqual(g.ran, []);
  g.wait();
  assert.deepEqual(g.ran, ["import lee"]);
});

test("a file that is empty or can't be opened waits", { skip: process.getuid && process.getuid() === 0 }, t => {
  const g = game(t);
  switchWatch(g.db, g.project, step, true);
  g.put("lee.mp4", "");
  g.put("bo.mp4", "x");
  fs.chmodSync(path.join(g.root, "inbox", "bo.mp4"), 0);
  g.wait();
  assert.deepEqual([g.state("lee.mp4"), g.state("bo.mp4")], ["copying", "copying"]);
  fs.chmodSync(path.join(g.root, "inbox", "bo.mp4"), 0o600);
  g.wait();
  assert.deepEqual(g.ran, ["import bo"]);
});

test("the board asks what an unknown file is, and the answer starts it", t => {
  const g = game(t);
  g.put("it's.mp4", "x");
  switchWatch(g.db, g.project, step, true);
  g.put("zzz.mp4", "x");
  g.wait();
  assert.equal(g.state("zzz.mp4"), "unknown");
  assert.deepEqual(g.ran, []);
  const say = (file, unitId) => { queueAction(g.db, g.project, step, { actionId: "assign", unitId, file }); answered(g.db, step.id, file); };
  assert.throws(() => say("inbox/other.mp4", "lee"), /no longer asks/);
  assert.throws(() => say("-rf", "lee"), /say which file/);
  say("inbox/it's.mp4", "bo");
  g.wait();
  assert.deepEqual(g.ran, ["assign bo --file='inbox/it'\\''s.mp4'", "import bo"], "also one that was there before");
  say("inbox/zzz.mp4", "lee");
  g.wait();
  assert.equal(g.ran.at(-1), "import lee");
});

test("a folder that is away is an error, and its files are not new when it is back", t => {
  const g = game(t);
  g.put("lee.mp4", "x");
  switchWatch(g.db, g.project, step, true);
  fs.renameSync(path.join(g.root, "inbox"), path.join(g.root, "away"));
  g.wait();
  assert.match(watchView(g.db, step).error, /no such file/);
  fs.renameSync(path.join(g.root, "away"), path.join(g.root, "inbox"));
  g.wait();
  assert.equal(watchView(g.db, step).error, null);
  assert.deepEqual(g.ran, []);
});

test("only a folder in the game and an action that asks nothing can be watched", t => {
  const g = game(t);
  const on = watch => () => switchWatch(g.db, g.project, { ...step, watch: { ...step.watch, ...watch } }, true);
  assert.throws(on({ folder: ".." }), /inside the game/);
  assert.throws(on({ folder: "nowhere" }), /can't watch/);
  assert.throws(on({ action: "ask" }), /asks a person/);
  assert.throws(on({ action: "assign" }), /not an action for one unit/);
  assert.throws(() => switchWatch(g.db, g.project, { ...step, watch: undefined }, true), /nothing to watch/);
});
