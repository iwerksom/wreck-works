"use client";
import { useEffect, useState } from "react";
import CopyPrompt from "./copy-prompt";
import { agentPrompt, fixFor, readReport } from "../lib/report";

// What to do about one unit that did not pass. It needs nothing from the game,
// so there is always a way on, also where no action can repair it. When one can
// (`fix`, its buttons), that is the first thing to press, and the prompt the second.
export default function FixUnit({ step, unit, state, project, projectName, q, message = "", fix = null }) {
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
  const copy = <CopyPrompt disabled={!ready} text={ready ? agentPrompt({ job, step, unit, faults, words, projectName, report: readReport(job.log), board: { origin: window.location.origin, project } }) : ""} />;
  return (
    <div className="sect report">
      <h3>What to do</h3>
      {faults.length > 0 && <ul>{faults.map((f, i) => <li key={i}><b>{f.rule}:</b> {f.what}</li>)}</ul>}
      {message && <p className="headline">{message}</p>}
      {fixes.map(([rule, what]) => <p key={rule}><b>{rule}:</b> {what}</p>)}
      {step.manual_recipe && !message && <p>{step.manual_recipe}</p>}
      {fix && <div className="nextstep">{fix}{copy}</div>}
      <label className="ask">{fix ? "To go with the prompt, if you copy it." : "Anything your AI agent should know?"} You can leave this empty
        <textarea rows={2} value={words} onChange={e => setWords(e.target.value)} placeholder="What looks wrong, or how you want it" />
      </label>
      {!fix && copy}
      {step.manual_recipe && message && <details><summary>How the step is done</summary><p>{step.manual_recipe}</p></details>}
    </div>
  );
}
