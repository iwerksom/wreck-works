"use client";
import { useEffect, useState } from "react";
import JobLog from "./job-log";
import Player from "./player";
import { isDue, statusWord } from "../lib/units";

// The units of one step: a status per clip, map or level, under a heading per
// value of the step's `group_by` label. What a unit is, only the game knows.

const EXISTS = s => s !== "missing" && s !== "waiting";

export function countUnits(list) {
  const all = Object.values(list.states).map(s => s.status);
  const made = all.filter(EXISTS).length;
  return { all: all.length, made, passed: all.filter(s => s === "passed").length, failed: all.filter(s => s === "failed").length };
}

export default function Units({ step, list, first, project, q, refresh }) {
  const [sel, setSel] = useState(first || null);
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

  // Something is always open: your choice, or else the first thing to look at.
  const st = u => list.states[u.id].status;
  const unit = list.units.find(u => u.id === sel) || list.units.find(u => st(u) === "failed") || list.units.find(u => EXISTS(st(u))) || list.units[0];
  const now = unit && list.states[unit.id];
  // Keep it, or running a failed unit's gate would move you on to another one.
  const picked = unit ? unit.id : null;
  useEffect(() => { if (picked) setSel(picked); }, [picked]);

  const groups = new Map();
  for (const u of list.units) {
    const g = (step.group_by && (u.labels || {})[step.group_by]) || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(u);
  }
  const due = list.units.filter(u => isDue(st(u))).length;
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

      {unit && (
        <div className="panes">
          <div className="unitlist">
            {[...groups].map(([g, units]) => {
              const made = units.filter(u => EXISTS(st(u))).length;
              const failed = units.filter(u => st(u) === "failed").length;
              return (
                <details className="units" key={g} open={failed > 0 || groups.size === 1 || units.includes(unit)}>
                  <summary><b>{g || "other"}</b> {made} of {units.length} made{failed ? <span className="bad"> · {failed} failed</span> : null}</summary>
                  {units.map(u => (
                    <button key={u.id} className={"unit" + (u === unit ? " sel" : "")} aria-current={u === unit} onClick={() => setSel(u.id)}>
                      <span className={"dot " + st(u)} />
                      <span className="name">{u.title || u.id}</span>
                      <span className="word">{statusWord(st(u))}</span>
                    </button>
                  ))}
                </details>
              );
            })}
          </div>

          <section className="unitbody" aria-label={unit.title || unit.id}>
            <header>
              <h3>{unit.title || unit.id}</h3>
              <span className={"status " + now.status}>{statusWord(now.status)}</span>
              {EXISTS(now.status) && step.gate.unit_cmd && (
                <button className="btn" disabled={now.status === "running" || now.status === "queued"} onClick={() => send({ kind: "gate", unitId: unit.id })}>RUN GATE</button>
              )}
            </header>
            {unit.message && <p>{unit.message}</p>}
            <div className="split">
              {unit.view && EXISTS(now.status) && (
                <Player key={unit.id + unit.version} view={unit.view} title={unit.title || unit.id}
                  src={`/api/picture?${new URLSearchParams({ project, step: step.id, unit: unit.id })}`} />
              )}
              {now.jobId && <JobLog id={now.jobId} status={now.status} q={q} title="Gate" />}
            </div>
          </section>
        </div>
      )}

      {list.unmatched.length > 0 && (
        <div className="sect">
          <h3>Files that belong to no unit</h3>
          {list.unmatched.map(f => <p key={f.file}><code>{f.file}</code> {f.message}</p>)}
        </div>
      )}
    </>
  );
}
