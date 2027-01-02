"use client";
import { useState } from "react";
import Section from "./section";
import { statusWord } from "../lib/units";
import { actionTitle, actionsOf, isForFile } from "../lib/offers";

const STATES = {
  here: "was here before the watch",
  copying: "new, waiting until it is complete",
  reading: "complete, asking the game what it is",
  starting: "starts in a moment",
  unknown: "the game can't tell what it is",
  waiting: "nothing to start for it now",
  ignored: "the game doesn't list it",
};

// What a file is, when the game can't tell. Needs an action "for": "file".
function WhatIsIt({ step, units, file, send }) {
  const [pick, setPick] = useState("");
  const action = actionsOf(step).find(isForFile);
  if (!action) return null;
  const groups = new Map();
  for (const u of units) {
    const g = (step.group_by && (u.labels || {})[step.group_by]) || "other";
    groups.set(g, [...(groups.get(g) || []), u]);
  }
  return (
    <div className="whatisit">
      <select aria-label={`What is ${file}?`} value={pick} onChange={e => setPick(e.target.value)}>
        <option value="">What is it?</option>
        {[...groups].map(([g, us]) => <optgroup key={g} label={g}>{us.map(u => <option key={u.id} value={u.id}>{u.title || u.id}</option>)}</optgroup>)}
      </select>
      <button className="btn purple action" title={action.help} disabled={!pick} onClick={() => send({ kind: "action", actionId: action.id, unitId: pick, file })}>{actionTitle(action)}</button>
    </div>
  );
}

// The folder a step watches, with what happens to each file in it, and the files
// that the game can't place. Without a watch it has only those.
export default function Inbox({ step, list, q, refresh, send, open }) {
  const [err, setErr] = useState(null);
  const watch = step.watch ? list.watch : null;
  const lost = list.unmatched;
  if (!watch && !lost.length) return null;
  async function flip() {
    setErr(null);
    try {
      const r = await fetch("/api/watch" + q, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId: step.id, on: !watch.on }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    } catch (e) {
      setErr(e.message);
    }
    refresh();
  }
  const nameOf = id => (list.units.find(u => u.id === id) || {}).title || id;
  const starts = step.watch && actionsOf(step).find(a => a.id === step.watch.action);
  const files = watch ? watch.files.filter(f => !lost.some(l => l.file === f.file)) : [];
  return (
    <Section title={watch ? "Inbox" : "Files that belong to nothing in the list"} note={watch ? `${step.watch.folder} · ${watch.on ? "watching" : "not watched"}` : null}
      help={[watch && [watch.on ? "STOP WATCHING" : "WATCH THIS FOLDER", `While it is on, a new file in the folder starts "${starts ? actionTitle(starts) : step.watch.action}" by itself, once it is completely copied. Files that are there already are left alone. It needs a running worker.`],
        actionsOf(step).some(isForFile) && lost.length > 0 && ["What is it?", "Choose what the file is. The game remembers it, and it is then treated like any other."]]}>
      {watch && <div className="btnrow"><button className={"btn" + (watch.on ? " ghost" : "")} aria-pressed={watch.on} onClick={flip}>{watch.on ? "STOP WATCHING" : "WATCH THIS FOLDER"}</button></div>}
      {(err || (watch && watch.error)) && <div className="uniterr" role="alert">{err || `The folder can't be read: ${watch.error}`}</div>}
      {lost.length + files.length > 0 && (
        <div className="sect inbox">
          {lost.map(f => <div key={f.file} className="infile"><span><code>{f.file}</code> {f.message}</span><WhatIsIt step={step} units={list.units} file={f.file} send={send} /></div>)}
          {files.map(f => (
            <div key={f.file} className="infile">
              <span><code>{f.file}</code> {f.state === "started" ? `started: ${statusWord(f.job || "done")}` : STATES[f.state]}{f.problem ? `: ${f.problem}` : ""}</span>
              {f.unitId && <button className="link" onClick={() => open(f.unitId)}>{nameOf(f.unitId)}</button>}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
