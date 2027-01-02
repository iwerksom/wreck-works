#!/usr/bin/env node
// The factory's hands: polls the control panel for queued jobs and executes
// their commands in the project the job came from. Run this on a machine that
// has the toolchain (node, python3+torch, godot, playwright) — your WSL box or
// a VM, not Vercel.
//
//   HARNESS=http://localhost:3100 node worker/worker.js
//   HARNESS=https://your-app.vercel.app FACTORY_PROJECT=ghost-in-the-wreck node worker/worker.js
//
// With no FACTORY_PROJECT the worker serves every project in projects.json.
const { spawn } = require("child_process");

const HARNESS = process.env.HARNESS || "http://localhost:3100";
const PROJECT = process.env.FACTORY_PROJECT || null;
const POLL_MS = Number(process.env.POLL_MS || 2000);
const ALIVE_MS = 10000;
const q = PROJECT ? `?project=${encodeURIComponent(PROJECT)}` : "";

async function api(p, opts) {
  const res = await fetch(HARNESS + p, Object.assign({ headers: { "content-type": "application/json" } }, opts));
  return res.json();
}

function runCmd(cmd, cwd, onLog, { stdoutToLog = true, input } = {}) {
  return new Promise(resolve => {
    const child = spawn("bash", ["-lc", cmd], { cwd, env: process.env });
    // What a person filled in goes to the command as JSON on stdin, never through the shell.
    child.stdin.on("error", () => {});    // a command that doesn't read it is fine
    if (input !== undefined) child.stdin.end(JSON.stringify(input));
    let buf = "";
    const out = [];   // the whole stdout; the log is cut into pieces and mixed with stderr
    const flush = () => { if (buf) { onLog(buf); buf = ""; } };
    const timer = setInterval(flush, 1500);
    child.stdout.on("data", d => { if (stdoutToLog) buf += d.toString(); out.push(d); });
    child.stderr.on("data", d => { buf += d.toString(); });
    child.on("close", code => { clearInterval(timer); flush(); resolve({ code, stdout: Buffer.concat(out).toString("utf8") }); });
    child.on("error", err => { clearInterval(timer); onLog("spawn error: " + err.message + "\n"); resolve({ code: 127, stdout: "" }); });
  });
}

// Two of these run at the same time: one for jobs that use the graphics card, one at
// a time, and one for everything else, so that a long one doesn't hold up the rest.
async function loop(lane) {
  while (true) {
    let job = null;
    try {
      job = (await api(`/api/jobs/claim?${new URLSearchParams({ lane, ...(PROJECT ? { project: PROJECT } : {}) })}`, { method: "POST" })).job;
    } catch {
      process.stdout.write("\r[worker] harness unreachable, retrying ...   ");
      await new Promise(r => setTimeout(r, 5000));
      continue;
    }
    if (!job) {
      await new Promise(r => setTimeout(r, POLL_MS));
      continue;
    }
    const pq = job.projectId ? `?project=${encodeURIComponent(job.projectId)}` : q;
    const post = body =>
      api(`/api/jobs/${job.id}${pq}`, {
        method: "POST",
        body: JSON.stringify(Object.assign({ projectId: job.projectId }, body)),
      });

    // A panel that restarts must not lose a result, or stop the other job.
    const surely = async body => {
      for (;;) {
        try { return await post(body); } catch { await new Promise(r => setTimeout(r, 5000)); }
      }
    };

    if (!job.cwd) {
      console.error(`[worker] job #${job.id} has no cwd; is the panel out of date?`);
      await surely({ status: "failed", exitCode: 126, log: "job carried no project root\n" });
      continue;
    }

    if (job.kind === "check") {     // does a service answer? Not a job in the queue, so it has no log
      const { code } = await runCmd(job.cmd, job.cwd, () => {}, { input: {} });
      await post({ status: code === 0 ? "done" : "failed", exitCode: code }).catch(() => {});
      continue;
    }

    console.log(`\n[worker] job #${job.id} (${job.projectId || "?"}/${job.stepId}) in ${job.cwd}`);
    console.log(`         ${job.cmd}`);
    const beat = setInterval(() => post({ alive: true }).catch(() => {}), ALIVE_MS);
    const asked = job.input && Object.keys(job.input).length ? JSON.stringify(job.input) : "";
    await surely({ log: `$ cd ${job.cwd}\n$ ${job.cmd}\n${asked ? `input: ${asked}\n` : ""}` });
    const listing = job.kind === "units";   // its output is data for the board, not something to read in a log
    let posted = Promise.resolve();   // one piece after the other, or the log ends up out of order
    const send = log => { posted = posted.then(() => post({ log })).catch(() => {}); };
    const { code, stdout } = await runCmd(job.cmd, job.cwd, send, { stdoutToLog: !listing, input: job.input });
    clearInterval(beat);
    await posted;
    await surely({ status: code === 0 ? "done" : "failed", exitCode: code, log: `\n[exit ${code}]\n`, ...(listing ? { output: stdout } : {}) });
    console.log(`[worker] job #${job.id} finished, exit ${code}`);
  }
}
console.log(`[worker] harness=${HARNESS} project=${PROJECT || "(all)"}`);
loop("rest");
loop("gpu");
