"use client";
import { useEffect, useState } from "react";
import Actions, { ActionLog } from "./actions";
import AgentNews from "./agent-news";
import Accept from "./accept";
import Compare from "./compare";
import FixUnit from "./fix-unit";
import { Duo, Pane } from "./duo";
import JobLog from "./job-log";
import Section from "./section";
import Player from "./player";
import { buttonsFor } from "../lib/offers";
import { isDue, statusWord } from "../lib/units";
import { labelOf, versionsOf, when } from "../lib/versions";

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
  const [look, setLook] = useState(null);             // { unit, version } you picked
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

  async function switchAuto(on) {
    setErr(null);
    try {
      const r = await fetch(`/api/steps/${encodeURIComponent(step.id)}${q}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ autoGate: on }) });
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

  // Which version you look at. The one in the game, until you pick another; a new choice or unit starts there again.
  const versions = unit ? versionsOf(unit).map(v => ({ ...v, src: pictureOf(v.kind === "game" ? {} : v.kind === "next" ? { which: "next" } : { version: v.version }) })) : [];
  const shown = versions.find(v => look && look.unit === unit.id && v.version === look.version) || versions[0];
  const inGame = versions.find(v => v.kind === "game");
  const isGame = shown === inGame;
  // What to put beside the one in the game: what you look at, or else what waits for a choice.
  const other = inGame && (isGame ? versions.find(v => v.kind === "next") : shown);
  const wide = Boolean(other) && comparing === unit.id;
  useEffect(() => { if (!other) setComparing(null); }, [Boolean(other)]); // eslint-disable-line react-hooks/exhaustive-deps
  const actions = unit && { step, unit, did: now.action, pictureOf: sheet => pictureOf({ sheet }), q, refresh };
  const kept = shown && shown.kind === "kept" ? shown.version : null;
  const judged = shown && Object.hasOwn(now.judged, shown.version) ? now.judged[shown.version] : null;
  const shownStatus = !unit ? null : !inGame || isGame ? now.status : judged ? judged.status : "todo";
  const many = versions.length > 1;
  // "What to do" is for what is in the game, unless a new version waits: then the comparison is the next step.
  const toFix = Boolean(unit) && isGame && ["failed", "norun"].includes(now.status) && !(other && other.kind === "next");
  // For a failed one, everything that helps is there: what the game says about it, and what mends it.
  const fixThere = toFix && now.status === "failed";
  // What mends it has its place there too, also before the gate has judged it, or when you want it better than passed.
  const mends = Boolean(unit) && isGame && !(other && other.kind === "next") && buttonsFor(step, { unit, place: "fix" }).length > 0;
  const inFix = fixThere || mends;    // the unit's message is there too, with the button it is about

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
          step.gate.unit_cmd && ["Run the gate by itself", "When something changed, such as after a repair, or when you put a version back that was never checked, its gate starts without a click. When more than ten changed at once, use the button. It is a setting for this step."],
          ["REFRESH LIST", "Asks the game again what exists. It happens by itself when you open this page, so you need it only after adding or replacing files. It checks nothing."],
        ]}>
        <div className="btnrow">
          {due > 0 && <button className="btn" onClick={() => send({ kind: "gate", units: "due" })}>RUN GATE ON {due} NEW OR CHANGED</button>}
          {acceptable.length > 0 && <button className="btn purple" onClick={() => setAccepting(acceptable)}>ACCEPT KNOWN ISSUES ({acceptable.length}) ...</button>}
          <button className="btn ghost" onClick={() => send({ kind: "units" })}>REFRESH LIST</button>
        </div>
      {step.gate.unit_cmd && <label className="check"><input type="checkbox" checked={list.autoGate} onChange={e => switchAuto(e.target.checked)} />Run the gate by itself when something changed</label>}
      {accepting && <Accept units={accepting} states={list.states} chosen={accepting.map(u => u.id)} onClose={() => setAccepting(null)} onAccept={accept} />}
      {(err || list.error) && <div className="uniterr">{err || `The list below is not current: ${list.error}`}</div>}
      {!list.units.length && !list.error && <p className="hint">{list.readAt ? "The game lists no units." : "Waiting for the worker to read the units ..."}</p>}
      </Section>

      {unit && (
        <Section title="One at a time" help={[
          ["The list", "Pick one to see it, with its gate's log and earlier runs beside it."],
          ["PLAY", "Plays the clip at its speed in the game. Space does the same, except while you type."],
          ["Version", "Appears when the game kept more than one. Pick one to see it, with the gate runs that judged it. What is in the game does not change until you put a version back."],
          ["COMPARE AND CHOOSE", "Appears when a new version waits. Shows it beside the one in the game, with what you can do about it, and a prompt to copy when it is not good enough."],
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
                      <span className="word">{list.states[u.id].agent && list.states[u.id].agent.state === "working" ? "agent at work" : statusWord(st(u))}</span>
                    </button>
                  ))}
                </details>
              );
            })}
          </div>

          <div className="unitbody">
            <AgentNews agent={now.agent} step={step} unit={unit} q={q} refresh={refresh} />
            <Duo>
              <div className="side">
              <Pane title={unit.title || unit.id} status={{ is: shownStatus, word: statusWord(shownStatus) }} note={inFix && unit.message ? null : isGame || !inGame ? unit.message || (shown && shown.note) : shown.note}
                actions={
                  <div className="unitactions">
                    {other && <div className="btnrow"><button className="btn purple" title="See both side by side" onClick={() => setComparing(unit.id)}>{other.kind === "next" ? "COMPARE AND CHOOSE ..." : "COMPARE WITH THE GAME ..."}</button></div>}
                    {!(other && other.kind === "next") && <Actions key={unit.id + kept} {...actions} version={kept} place={inFix ? "view" : null} />}
                  </div>
                }>
                {many && (
                  <label className="versionpick">Version
                    <select value={shown.version} onChange={e => setLook({ unit: unit.id, version: e.target.value })}>
                      {versions.map(v => <option key={v.version} value={v.version}>{labelOf(v, now.judged[v.version] && statusWord(now.judged[v.version].status))}</option>)}
                    </select>
                  </label>
                )}
                {!many && shown && shown.at && <p className="note">{shown.title} since {when(shown.at)}</p>}
                {shown && shown.view && <Player key={unit.id + shown.version} view={shown.view} title={shown.title} src={shown.src} hold={wide} />}
              </Pane>
              <ActionLog key={"did" + unit.id} step={step} unit={unit} did={now.action} q={q} />
              </div>
              <div className={"side gateside" + (toFix || mends ? " tofix" : "")}>
              {shown && step.gate.unit_cmd && (
                <Pane title="Its gate" help={[
                  ["The gate", `Checks this one by the step's rules: ${step.gate.criteria}`],
                  isGame && EXISTS(now.status) && ["RUN GATE ON THIS ONE", "Checks it again, for example after you replaced its file."],
                  isGame && acceptable.includes(unit) && ["ACCEPT ONLY THIS ONE", "For a fault you can live with. You give your name and a reason, and it counts as passed until the file changes."],
                  ["Last run", "What the gate said, word for word. Below it are the earlier runs: pick one to read it."],
                ]} note={isGame ? null : `for the ${shown.kind === "next" ? "new" : "earlier"} version you picked`} actions={isGame && EXISTS(now.status) && (
                  <div className="btnrow">
                    <button className="btn" title="Check this one again" disabled={now.status === "running" || now.status === "queued"} onClick={() => send({ kind: "gate", unitId: unit.id })}>RUN GATE ON THIS ONE</button>
                    {acceptable.includes(unit) && <button className="btn purple" title="Say that this one is good enough, with your name and a reason" onClick={() => setAccepting([unit])}>ACCEPT ONLY THIS ONE ...</button>}
                  </div>
                )}>
                  {!isGame && <p className="note">The gate judges what is in the game. {kept ? "Put this version back to run it again." : "Use this version first, then run it."}</p>}
                  <JobLog key={unit.id + shown.version} id={many ? (isGame && now.status !== "outdated" ? now.jobId : judged && judged.jobId) : now.jobId} status={shownStatus} step={step.id} unit={unit.id} current={many ? shown.version : unit.version} version={many ? shown.version : null} q={q}
                    none={many ? "The gate has not judged this version." : undefined} />
                </Pane>
              )}
              {(toFix || mends) && <FixUnit key={"fix" + unit.id + shown.version} step={step} unit={unit} state={now} project={project} projectName={projectName} q={q} message={inFix ? unit.message : ""} ask={toFix}
                fix={mends ? <Actions {...actions} place="fix" /> : null} lacks={!fixThere || mends ? null : buttonsFor(step, { unit }).length ? "unmarked" : "none"} />}
              </div>
            </Duo>
            {wide && (
              <Compare key={unit.id + inGame.version + other.version} step={step} unit={unit} did={now.action} now={inGame} other={other} project={project} projectName={projectName} q={q} onClose={() => setComparing(null)}>
                <Actions {...actions} version={other.kind === "kept" ? other.version : null} />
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
