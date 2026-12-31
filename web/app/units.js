"use client";
import { useEffect, useState } from "react";
import Actions from "./actions";
import Accept from "./accept";
import JobLog from "./job-log";
import Section from "./section";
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
  const [accepting, setAccepting] = useState(null);   // the units in the form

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

  const pictureOf = which => `/api/picture?${new URLSearchParams({ project, step: step.id, unit: unit.id, ...which })}`;

  const groups = new Map();
  for (const u of list.units) {
    const g = (step.group_by && (u.labels || {})[step.group_by]) || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(u);
  }
  const acceptable = list.units.filter(u => (list.states[u.id].faults || []).length > 0);
  async function accept(body) {
    try {
      const r = await fetch("/api/jobs" + q, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepId: step.id, kind: "accept", ...body }),
      });
      if (!r.ok) return (await r.json().catch(() => ({}))).error || r.statusText;
    } catch (e) {
      return e.message;
    }
    refresh();
    return null;
  }
  const due = list.units.filter(u => isDue(st(u))).length;
  const n = countUnits(list);

  return (
    <>
      <Section title="The whole list"
        note={[[n.passed, "passed"], [n.failed, "failed"], [n.made - n.passed - n.failed, "without a result"], [n.all - n.made, "not made"]].filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(", ")}
        help={[
          due > 0 && ["RUN GATE ON NEW OR CHANGED", "Checks only those without a valid result: never checked, changed since, or the gate could not run. RUN GATE at the top of the page checks everything that is made."],
          acceptable.length > 0 && ["ACCEPT KNOWN ISSUES", "Opens a list of everything that failed. You choose what is good enough and say why. Nothing is accepted until you confirm, and accepted ones count as passed until the file changes."],
          ["REFRESH LIST", "Asks the game again what exists. It happens by itself when you open this page, so you need it only after adding or replacing files. It checks nothing."],
        ]}>
        <div className="btnrow">
          {due > 0 && <button className="btn" onClick={() => send({ kind: "gate", units: "due" })}>RUN GATE ON {due} NEW OR CHANGED</button>}
          {acceptable.length > 0 && <button className="btn purple" onClick={() => setAccepting(acceptable)}>ACCEPT KNOWN ISSUES ({acceptable.length}) ...</button>}
          <button className="btn ghost" onClick={() => send({ kind: "units" })}>REFRESH LIST</button>
        </div>
      {accepting && <Accept units={accepting} states={list.states} chosen={accepting.map(u => u.id)} onClose={() => setAccepting(null)} onAccept={accept} />}
      {(err || list.error) && <div className="uniterr">{err || `The list below is not current: ${list.error}`}</div>}
      {!list.units.length && !list.error && <p className="hint">{list.readAt ? "The game lists no units." : "Waiting for the worker to read the units ..."}</p>}
      </Section>

      {unit && (
        <Section title="One at a time" help={[
          ["The list", "Pick one to see it play, with its gate's log and earlier runs beside it."],
          ["ACCEPT ONLY THIS ONE", "Appears when the open one failed. Does the same as ACCEPT KNOWN ISSUES above, for this one alone."],
          ["RUN GATE ON THIS ONE", "Checks the open one again, for example after you replaced its file."],
        ]}>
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

          <div className="unitbody">
            <div className="split">
              <section aria-label={unit.title || unit.id}>
                <header>
                  <h4>{unit.title || unit.id}</h4>
                  <span className={"status " + now.status}>{statusWord(now.status)}</span>
                  {acceptable.includes(unit) && <button className="btn purple" title="Say that this one is good enough, with your name and a reason" onClick={() => setAccepting([unit])}>ACCEPT ONLY THIS ONE ...</button>}
                </header>
                {unit.message && <p>{unit.message}</p>}
                {unit.view && EXISTS(now.status) && (
                  <Player key={unit.id + unit.version} view={unit.view} title={unit.title || unit.id}
                    src={pictureOf()} />
                )}
              </section>
              {unit.next && (
                <section aria-label="The new version">
                  <header><h4>{unit.next.title || "A new version waits for your choice"}</h4></header>
                  {unit.next.message && <p>{unit.next.message}</p>}
                  {unit.next.view && (
                    <Player key={unit.id + unit.next.version} view={unit.next.view} title={unit.next.title || "The new version"}
                      src={pictureOf({ which: "next" })} />
                  )}
                </section>
              )}
              <Actions key={unit.id} step={step} unit={unit} did={now.action} pictureOf={sheet => pictureOf({ sheet })} q={q} refresh={refresh} />
              {EXISTS(now.status) && step.gate.unit_cmd && (
                <section aria-label="Its gate">
                  <header>
                    <h4>Its gate</h4>
                    <button className="btn" title="Check this one again" disabled={now.status === "running" || now.status === "queued"} onClick={() => send({ kind: "gate", unitId: unit.id })}>RUN GATE ON THIS ONE</button>
                  </header>
                  <JobLog key={unit.id} id={now.jobId} status={now.status} step={step.id} unit={unit.id} current={unit.version} q={q} />
                </section>
              )}
            </div>
          </div>
        </div>
        </Section>
      )}

      {list.unmatched.length > 0 && (
        <Section title="Files that belong to nothing in the list">
          <div className="sect">{list.unmatched.map(f => <p key={f.file}><code>{f.file}</code> {f.message}</p>)}</div>
        </Section>
      )}
    </>
  );
}
