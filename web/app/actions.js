"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import JobLog from "./job-log";
import Section from "./section";
import { statusWord } from "../lib/units";
import { actionTitle, buttonsFor } from "../lib/offers";

// Only an action that asks something needs the form, and it is large.
const ActionForm = dynamic(() => import("./action-form"), { ssr: false, loading: () => <p className="hint">Opening the form ...</p> });

export const busy = did => Boolean(did) && (did.status === "queued" || did.status === "running");

// What the game can do for a step, or for one unit: a button per action and the
// form of the one you opened. A step gets a section with what was done before; for
// a unit that is DoneBefore, so that the page decides where it goes. With `version`,
// one that the game kept, it has the actions for that version, and with `place` only
// those that belong there (see buttonsFor).
export default function Actions({ step, unit = null, version = null, place = null, did, pictureOf, q, refresh }) {
  const [open, setOpen] = useState(null);    // the action whose form is open
  const [err, setErr] = useState(null);
  const [sent, setSent] = useState(null);    // what the last form held, for when it didn't work
  const now = buttonsFor(step, { unit, version, place });
  if (!now.length) return null;

  const valuesOf = action => (unit && unit.values ? unit.values[action.id] : undefined);
  // What you filled in isn't lost when the command fails, unless the game's own answer changed since.
  function startOf(action) {
    const again = sent && sent.id === action.id && did && ["failed", "norun", "cancelled"].includes(did.status) && sent.from === JSON.stringify(valuesOf(action));
    return again ? sent.input : valuesOf(action);
  }

  async function send(action, input) {
    setErr(null);
    try {
      const r = await fetch("/api/jobs" + q, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ stepId: step.id, kind: "action", actionId: action.id, ...(unit ? { unitId: unit.id } : {}), ...(version ? { version } : {}), ...(input ? { input } : {}) }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
      if (input) setSent({ id: action.id, input, from: JSON.stringify(valuesOf(action)) });
      setOpen(null);
    } catch (e) {
      setErr(e.message);
    }
    refresh();
  }

  const asking = now.find(a => a.id === open);
  const body = (
    <>
      <div className="btnrow">
        {now.map(a => (
          <button key={a.id} className={`btn ${place === "fix" ? "main" : "purple"} action`} title={a.help} disabled={busy(did)} aria-expanded={a.input ? open === a.id : undefined}
            onClick={() => (a.input ? setOpen(open === a.id ? null : a.id) : send(a))}>{actionTitle(a)}{a.input ? " ..." : ""}</button>
        ))}
      </div>
      {unit && now.filter(a => a.how || (place === "fix" && a.help)).map(a => (
        <details key={a.id} className="how">
          <summary>How &quot;{actionTitle(a)}&quot; works</summary>
          {a.help && <p>{a.help}</p>}
          {Array.isArray(a.how) ? <ol>{a.how.map((t, i) => <li key={i}>{String(t)}</li>)}</ol> : a.how && <p>{String(a.how)}</p>}
        </details>
      ))}
      {err && <div className="uniterr" role="alert">{err}</div>}
      {asking && <ActionForm key={asking.id} action={asking} values={startOf(asking)} sheets={unit ? unit.sheets : undefined} pictureOf={pictureOf} disabled={busy(did)} onSend={input => send(asking, input)} onClose={() => setOpen(null)} />}
    </>
  );
  const help = now.filter(a => a.help).map(a => [actionTitle(a), a.help]);
  if (unit) return <div className="unitactions">{body}</div>;
  return (
    <Section title="Actions" note="They never mark the step as passed: only the gate does" help={help}>
      {body}
      {did && <JobLog id={did.jobId} status={did.status} step={step.id} kind="action" q={q} />}
    </Section>
  );
}

// What the game was asked to do with a unit. Folded, unless it is at work or went wrong.
export function DoneBefore({ step, unit, did, q }) {
  if (!did) return null;
  return (
    <details className="donebefore" open={busy(did) || did.status === "failed" || did.status === "norun"}>
      <summary>Last action <span className={"status " + did.status}>{statusWord(did.status)}</span></summary>
      <JobLog id={did.jobId} status={did.status} step={step.id} unit={unit.id} kind="action" q={q} />
    </details>
  );
}
