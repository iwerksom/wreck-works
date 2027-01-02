"use client";
import { useEffect, useState } from "react";
import CopyPrompt from "./copy-prompt";
import { Pane } from "./duo";
import { actionTitle, buttonsFor } from "../lib/offers";
import { actionPrompt, agentPrompt, fixFor, readReport } from "../lib/report";

// What to do about one unit. For one that did not pass (`ask`) it needs nothing
// from the game, so there is always a way on. For others it has only what the game offers. What the game suggests comes first: its message and
// the actions that mend it (`fix`, its buttons). Asking an agent is the fallback
// below. When the game suggests no action (`lacks`), an agent can add one to it.
export default function FixUnit({ step, unit, state, project, projectName, q, message = "", fix = null, lacks = null, ask = true }) {
  const [words, setWords] = useState("");
  const [job, setJob] = useState(null);
  const id = state.jobId;
  useEffect(() => {
    if (!id) return undefined;
    let gone = false;
    fetch(`/api/jobs/${id}${q}`).then(r => r.json()).then(r => { if (!gone) setJob(r.job); }).catch(() => {});
    return () => { gone = true; };
  }, [id, q]);

  const faults = state.faults || [];
  const fixes = faults.map(f => [f.rule, fixFor(step, { name: f.rule })]).filter(([, what]) => what);
  const ready = job && job.id === id;
  const about = ready && { job, step, unit, faults, words, projectName, report: readReport(job.log), board: { origin: window.location.origin, project } };
  const name = unit.title || unit.id;
  return (
    <Pane title={state.status === "passed" ? "What you can do" : "What to do"} help={[
      ask && ["The fault", "What the gate found, and what the game says about it."],
      fix && [buttonsFor(step, { unit, place: "fix" }).map(actionTitle).join(", "), "What the game suggests. Unfold the line under it to read how it works. It never marks anything as passed: its gate does that."],
      lacks && ["COPY PROMPT TO ADD AN ACTION", "A task for your AI agent: give the game a button for this kind of fault. It doesn't mend this one by itself."],
      ask && ["COPY PROMPT", "A task for your AI agent: find the cause and mend this one. It has the gate's answer, and what you write in the field."],
    ]}>
      <div className="sect report">
        {faults.length > 0 && <ul>{faults.map((f, i) => <li key={i}><b>{f.rule}:</b> {f.what}</li>)}</ul>}
        {message && <p className="headline">{message}</p>}
        {fixes.map(([rule, what]) => <p key={rule}><b>{rule}:</b> {what}</p>)}
        {fix}
        {lacks && (
          <>
            <p>{lacks === "unmarked" ? `${projectName} has actions for "${name}", beside the picture, but doesn't say that one of them mends this.` : `${projectName} suggests no action for "${name}".`} Your AI agent can add one to the game, so that its button is here next time. Or let it mend only this one, with the prompt below.</p>
            <CopyPrompt label="COPY PROMPT TO ADD AN ACTION" disabled={!ready} text={about ? actionPrompt(about) : ""} />
          </>
        )}
      </div>
      {ask && <div className="sect report">
        <h3>{fix ? "Or ask your AI agent" : "Ask your AI agent"}</h3>
        <label className="ask">Anything it should know? You can leave this empty
          <textarea rows={2} value={words} onChange={e => setWords(e.target.value)} placeholder="What looks wrong, or how you want it" />
        </label>
        <CopyPrompt disabled={!ready} text={about ? agentPrompt(about) : ""} />
      </div>}
    </Pane>
  );
}
