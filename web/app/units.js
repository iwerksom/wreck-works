"use client";
import { useEffect, useState } from "react";
import Player from "./player";

// The units of one step: a status per clip, map or level, under a heading per
// value of the step's `group_by` label. What a unit is, only the game knows.

const WORD = { todo: "not judged", outdated: "out of date" };
const EXISTS = s => s !== "missing" && s !== "waiting";

export function countUnits(list) {
  const all = Object.values(list.states).map(s => s.status);
  const made = all.filter(EXISTS).length;
  return { all: all.length, made, passed: all.filter(s => s === "passed").length, failed: all.filter(s => s === "failed").length };
}

export default function Units({ step, list, project, q, refresh }) {
  const [sel, setSel] = useState(null);
  const [job, setJob] = useState(null);
  const [err, setErr] = useState(null);

  async function send(body) {
    setErr(null);
    try {
      const r = await fetch("/api/jobs" + q, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepId: step.id, ...body }),
      });
      if (!r.ok) setErr((await r.json().catch(() => ({}))).error || r.statusText);
    } catch (e) {
      setErr(e.message);
    }
    refresh();
  }

  // Opening a step reads its units again, so the board never shows last week's.
  // The step is the key of this component, so this runs once per opening.
  useEffect(() => { send({ kind: "units" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const state = sel && list.states[sel];
  const jobId = state ? state.jobId : null;
  const status = state ? state.status : null;
  useEffect(() => {
    let stale = false;
    setJob(null);
    if (jobId) {
      fetch(`/api/jobs/${jobId}${q}`).then(r => r.json()).then(r => { if (!stale) setJob(r.job); }).catch(() => {});
    }
    return () => { stale = true; };
  }, [jobId, status, q]);

  const groups = new Map();
  for (const u of list.units) {
    const g = (step.group_by && (u.labels || {})[step.group_by]) || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(u);
  }
  const due = list.units.filter(u => ["todo", "outdated"].includes(list.states[u.id].status)).length;
  const n = countUnits(list);

  return (
    <>
      <div className="btnrow">
        <button className="btn" disabled={!due} onClick={() => send({ kind: "gate", units: "due" })}>RUN {due} DUE</button>
        <button className="btn ghost" disabled={!n.made} onClick={() => send({ kind: "gate", units: "all" })}>RUN ALL {n.made}</button>
        <button className="btn ghost" onClick={() => send({ kind: "units" })}>READ AGAIN</button>
      </div>
      {(err || list.error) && <div className="uniterr">{err || `The list below is not current: ${list.error}`}</div>}
      {!list.units.length && !list.error && <p className="hint">{list.readAt ? "The game lists no units." : "Waiting for the worker to read the units ..."}</p>}

      {[...groups].map(([g, units]) => {
        const made = units.filter(u => EXISTS(list.states[u.id].status)).length;
        const failed = units.filter(u => list.states[u.id].status === "failed").length;
        return (
          <details className="sect units" key={g} open={failed > 0 || groups.size === 1}>
            <summary><b>{g || "other"}</b> {made} of {units.length} made{failed ? <span className="bad"> · {failed} failed</span> : null}</summary>
            {units.map(u => {
              const s = list.states[u.id];
              const open = sel === u.id;
              return (
                <div key={u.id}>
                  <button className={"unit" + (open ? " sel" : "")} aria-expanded={open} onClick={() => setSel(open ? null : u.id)}>
                    <span className={"dot " + s.status} />
                    <span className="name">{u.title || u.id}</span>
                    <span className="word">{WORD[s.status] || s.status}</span>
                  </button>
                  {open && (
                    <div className="unitbody">
                      {u.message && <p>{u.message}</p>}
                      {u.view && EXISTS(s.status) && (
                        <Player key={u.version} view={u.view} title={u.title || u.id}
                          src={`/api/picture?${new URLSearchParams({ project, step: step.id, unit: u.id })}`} />
                      )}
                      {EXISTS(s.status) && step.gate.unit_cmd && (
                        <button className="btn" disabled={s.status === "running" || s.status === "queued"} onClick={() => send({ kind: "gate", unitId: u.id })}>RUN GATE</button>
                      )}
                      {job && <div className="log">{job.log || "(no output yet)"}</div>}
                    </div>
                  )}
                </div>
              );
            })}
          </details>
        );
      })}

      {list.unmatched.length > 0 && (
        <div className="sect">
          <h4>FILES THAT BELONG TO NO UNIT</h4>
          {list.unmatched.map(f => <p key={f.file}><code>{f.file}</code> {f.message}</p>)}
        </div>
      )}
    </>
  );
}
