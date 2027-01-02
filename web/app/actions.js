"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { Pane } from "./duo";
import JobLog from "./job-log";
import Section from "./section";
import { costNote, costText } from "../lib/cost";
import { actionTitle, buttonsFor, stepsAfter } from "../lib/offers";

// Only an action that asks something needs the form, and it is large.
const ActionForm = dynamic(() => import("./action-form"), { ssr: false, loading: () => <p className="hint">Opening the form ...</p> });

// What pressing it costs is on the button itself, so nobody finds out afterwards.
export const nameOf = a => actionTitle(a) + (costText(a.cost) ? ` (costs ${costText(a.cost)})` : "");

export const busy = did => Boolean(did) && (did.status === "queued" || did.status === "running");

export const How = ({ how }) => (Array.isArray(how) ? <ol>{how.map((t, i) => <li key={i}>{String(t)}</li>)}</ol> : how ? <p>{String(how)}</p> : null);

// Queues an action and returns its job. Throws with the reason when the board refuses it.
export async function startAction(q, body) {
  const r = await fetch("/api/jobs" + q, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "action", ...body }),
  });
  const got = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(got.error || r.statusText);
  return got.job;
}

// What the game can do for a step, or for one unit: a button per action and the
// form of the one you opened. A step gets a section with what was done before; for
// a unit that is the ActionLog, so that the page decides where it goes. With `version`,
// one that the game kept, it has the actions for that version, and with `place` only
// those that belong there (see buttonsFor). `skip` has the ids that are shown elsewhere.
export default function Actions({ step, unit = null, version = null, place = null, skip = [], did, pictureOf, q, refresh }) {
  const [open, setOpen] = useState(null);    // the action whose form is open
  const [err, setErr] = useState(null);
  const [sent, setSent] = useState(null);    // what the last form held, for when it didn't work
  const now = buttonsFor(step, { unit, version, place }).filter(a => !skip.includes(a.id));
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
      await startAction(q, { stepId: step.id, actionId: action.id, ...(unit ? { unitId: unit.id } : {}), ...(version ? { version } : {}), ...(input ? { input } : {}) });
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
            onClick={() => (a.input ? setOpen(open === a.id ? null : a.id) : send(a))}>{nameOf(a)}{a.input ? " ..." : ""}</button>
        ))}
      </div>
      {unit && now.filter(a => a.how || costNote(a.cost) || (place === "fix" && a.help)).map(a => (
        <details key={a.id} className="how">
          <summary>How &quot;{actionTitle(a)}&quot; works</summary>
          {a.help && <p>{a.help}</p>}
          {costNote(a.cost) && <p>{costNote(a.cost)}</p>}
          <How how={a.how} />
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

// What the game was asked to do with a unit, under a heading of its own, so that it
// isn't taken for the gate's runs. What is left to do belongs to the last action.
export function ActionLog({ step, unit, did, q }) {
  if (!did) return null;
  const after = stepsAfter(step, unit, did);
  return (
    <Pane title="Action log" help={[
      ["The log", "What you had the game do with this one, such as a repair, the newest first. Pick an earlier action to read about it. Whether the result is good is for its gate to say."],
      ["What the command wrote", "The command that the button started, and its answer. It opens by itself when something went wrong."],
      after && ["What is left to do", "What the game asks you to do yourself after the last action. The board can't see whether you did it, so it goes away after a day."],
    ]}>
      <JobLog id={did.jobId} status={did.status} step={step.id} unit={unit.id} kind="action" q={q} folded
        after={after && <div className="after"><h4>What is left to do</h4><How how={after.how} /></div>} />
    </Pane>
  );
}
