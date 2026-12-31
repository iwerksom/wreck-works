"use client";
import { useState } from "react";
import { agentPrompt, fixFor, headline, moreThanShown, readReport } from "../lib/report";

function CopyPrompt({ text }) {
  const [state, setState] = useState(null);   // "copied", or "manual" when the browser refuses
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      setTimeout(() => setState(s => (s === "copied" ? null : s)), 2500);
    } catch {
      setState("manual");     // no clipboard on a page that is not localhost or https
    }
  }
  return (
    <>
      <div className="btnrow">
        <button className="btn purple" title="A task with everything your AI agent needs to start" onClick={copy}>COPY PROMPT</button>
        <span className="copied" role="status">{state === "copied" ? "Copied" : ""}</span>
      </div>
      {state === "manual" && (
        <label className="ask">The browser did not allow copying. Copy it from here:
          <textarea readOnly rows={10} value={text} onFocus={e => e.target.select()} />
        </label>
      )}
    </>
  );
}

// A gate's run for a person: what it says in short, what is wrong, and what to
// do. The console itself is beside it. An earlier run gets no task to copy.
export default function GateReport({ job, step, projectName, earlier }) {
  const report = readReport(job.log);
  const bad = report.checks.filter(c => !c.ok);
  const good = report.checks.filter(c => c.ok);
  const wrong = job.status === "failed" || job.status === "norun";
  const finished = wrong || job.status === "done";
  // The last note is in the headline when there are checks. Long output of another kind stays in the console.
  const notes = report.checks.length ? report.notes.slice(0, job.status === "norun" || (wrong && !bad.length) ? undefined : -1) : report.notes;
  const fixes = bad.map(c => [c.name, fixFor(step, c)]).filter(([, fix]) => fix);

  return (
    <div className="sect report">
      <h3>Summary</h3>
      <p className="headline">{headline(job, report)}</p>
      {finished && bad.map((c, i) => (
        <div key={i}>
          <h4 className="status failed">{c.name}</h4>
          {c.details.length > 0 && <ul>{c.details.map((d, k) => <li key={k}>{d}</li>)}</ul>}
          {moreThanShown(c) > 0 && <p>{c.details.length ? `And ${moreThanShown(c)} more` : `${c.count} faults`}, which the gate did not print.</p>}
        </div>
      ))}
      {finished && good.length > 0 && (bad.length > 0 || good.length <= 8) && <p>Passed: {good.length > 8 ? `${good.length} checks` : good.map(c => c.name).join(", ")}</p>}
      {finished && (notes.length <= 4 ? notes.map((n, i) => <p key={i}>{n}</p>) : <p>The console has {notes.length} more lines of output.</p>)}
      {wrong && !earlier && (
        <div className="todo">
          <h3>What to do</h3>
          {fixes.map(([name, fix]) => <p key={name}><b>{name}:</b> {fix}</p>)}
          {!fixes.length && <p>{job.status === "norun" ? "Remove what stops the gate, then run it again." : bad.length ? "Fix what is listed above, then run the gate again." : "Find the cause in the console, then run the gate again."}</p>}
          {step.manual_recipe && <p>{step.manual_recipe}</p>}
          {step.why && <p><b>Why it matters:</b> {step.why}</p>}
          <CopyPrompt key={job.id} text={agentPrompt({ job, step, projectName, report })} />
        </div>
      )}
    </div>
  );
}
