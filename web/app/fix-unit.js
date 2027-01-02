"use client";
import { useEffect, useState } from "react";
import CopyPrompt from "./copy-prompt";
import { agentPrompt, fixFor, readReport } from "../lib/report";

// What to do about one unit that did not pass. It needs nothing from the game,
// so there is always a way on, also where no action can repair it.
export default function FixUnit({ step, unit, state, project, projectName, q }) {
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
  const fixes = faults.map(f => [f.rule, fixFor(step, { name: f.rule })]).filter(([, fix]) => fix);
  const ready = job && job.id === id;
  return (
    <div className="sect report">
      <h3>What to do</h3>
      {faults.length > 0 && <ul>{faults.map((f, i) => <li key={i}><b>{f.rule}:</b> {f.what}</li>)}</ul>}
      {fixes.map(([rule, fix]) => <p key={rule}><b>{rule}:</b> {fix}</p>)}
      {step.manual_recipe && <p>{step.manual_recipe}</p>}
      <label className="ask">Anything your AI agent should know? You can leave this empty
        <textarea rows={2} value={words} onChange={e => setWords(e.target.value)} placeholder="What looks wrong, or how you want it" />
      </label>
      <CopyPrompt disabled={!ready} text={ready ? agentPrompt({ job, step, unit, faults, words, projectName, report: readReport(job.log), board: { origin: window.location.origin, project } }) : ""} />
    </div>
  );
}
