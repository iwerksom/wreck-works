"use client";
import { useEffect, useState } from "react";
import Actions, { DoneBefore } from "./actions";
import Accept from "./accept";
import Compare from "./compare";
import { Duo, Pane } from "./duo";
import JobLog from "./job-log";
import Section from "./section";
import Player from "./player";
import Versions from "./versions";
import { isDue, statusWord } from "../lib/units";

// The units of one step: a status per clip, map or level, under a heading per
// value of the step's `group_by` label. What a unit is, only the game knows.

const EXISTS = s => s !== "missing" && s !== "waiting";

export function countUnits(list) {
  const all = Object.values(list.states).map(s => s.status);
  const made = all.filter(EXISTS).length;
  return { all: all.length, made, passed: all.filter(s => s === "passed").length, failed: all.filter(s => s === "failed").length };
}

export default function Units({ step, list, first, project, projectName, q, refresh }) {
  const [sel, setSel] = useState(first || null);
  const [err, setErr] = useState(null);
  const [comparing, setComparing] = useState(null);   // the unit whose versions are side by side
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

  // The two versions a unit can have: the one in the game, and one that waits for a choice.
  const inGame = unit && unit.view && EXISTS(now.status) ? { title: "In the game", view: unit.view, src: pictureOf() } : null;
  const waiting = unit && unit.next ? { title: unit.next.title || "The new version", note: unit.next.message, view: unit.next.view, src: pictureOf({ which: "next" }) } : null;
  const choosing = Boolean(inGame && waiting);
  // Chosen: the next version of this unit doesn't open the window by itself.
  useEffect(() => { if (!choosing) setComparing(null); }, [choosing]);
  const actions = unit && { step, unit, did: now.action, pictureOf: sheet => pictureOf({ sheet }), q, refresh };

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
          ["The list", "Pick one to see it, with its gate's log and earlier runs beside it."],
          ["PLAY", "Plays the clip at its speed in the game. Space does the same, except while you type."],
          ["COMPARE AND CHOOSE", "Appears when a new version waits. Shows it beside the one in the game, with what you can do about it, and a prompt to copy when it is not good enough."],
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
            <Duo>
              <Pane title={unit.title || unit.id} status={{ is: now.status, word: statusWord(now.status) }} note={unit.message || (!inGame && waiting ? waiting.note : null)}
                actions={choosing
                  ? <div className="btnrow"><button className="btn purple" title="See both side by side, and choose" onClick={() => setComparing(unit.id)}>COMPARE AND CHOOSE ...</button></div>
                  : <Actions key={unit.id} {...actions} />}>
                {choosing
                  ? <Versions key={unit.id + unit.version + unit.next.version} now={inGame} next={waiting} hold={comparing === unit.id} />
                  : (inGame || waiting) && <Player key={unit.id + unit.version + (inGame ? "" : unit.next.version)} view={(inGame || waiting).view} title={(inGame || waiting).title} src={(inGame || waiting).src} />}
                <DoneBefore key={"did" + unit.id} step={step} unit={unit} did={now.action} q={q} />
              </Pane>
              {EXISTS(now.status) && step.gate.unit_cmd && (
                <Pane title="Its gate" actions={
                  <div className="btnrow">
                    <button className="btn" title="Check this one again" disabled={now.status === "running" || now.status === "queued"} onClick={() => send({ kind: "gate", unitId: unit.id })}>RUN GATE ON THIS ONE</button>
                    {acceptable.includes(unit) && <button className="btn purple" title="Say that this one is good enough, with your name and a reason" onClick={() => setAccepting([unit])}>ACCEPT ONLY THIS ONE ...</button>}
                  </div>
                }>
                  <JobLog key={unit.id} id={now.jobId} status={now.status} step={step.id} unit={unit.id} current={unit.version} q={q} />
                </Pane>
              )}
            </Duo>
            {choosing && comparing === unit.id && (
              <Compare key={unit.id + unit.next.version} step={step} unit={unit} did={now.action} now={inGame} next={waiting} projectName={projectName} q={q} onClose={() => setComparing(null)}>
                <Actions {...actions} />
              </Compare>
            )}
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
