"use client";
import { useEffect, useState } from "react";
import { Duo } from "./duo";
import GateReport from "./gate-report";
import { statusWord } from "../lib/units";
import { when } from "../lib/versions";

const word = run => (run.status === "done" ? (run.kind === "llm" ? "proposal saved" : run.kind === "action" ? "finished" : "passed") : statusWord(run.status));
const dot = run => (run.status === "done" ? (run.kind === "action" ? "done" : "passed") : run.status === "cancelled" ? "todo" : run.status);
const KINDS = { review: "Sign-off", llm: "LLM step" };
const nameOf = run => (run.accepted ? "Accepted, then gate" : run.title || KINDS[run.kind] || (run.auto ? "Gate, by itself" : "Gate"));

// The runs of one step or one unit: the log of the one you picked, or else the
// last, and a list of them all. `current` is the unit's version now. With kind
// "action" it shows what the game was asked to do instead of the gate. With
// `report` ({ step, projectName }) a gate's run gets a summary, left of its console.
// `folded` hides the log until you ask for it or something went wrong, and `after`
// is shown with the last one only.
// With `version` it is about the runs that judged that one version.
export default function JobLog({ id, status, step, unit = null, current = null, kind = null, q, none = "Not run yet.", report = null, version = null, folded = false, after = null }) {
  const noun = kind === "action" ? "action" : "run";    // "run" is the gate's word
  const [all, setRuns] = useState([]);
  const [every, setEvery] = useState(false);   // also the runs of other versions
  const runs = version && !every ? all.filter(r => r.version === version || r.id === id) : all;
  const [pick, setPick] = useState(null);     // an earlier run, or null for the last one
  const [job, setJob] = useState(null);
  const [opened, setOpened] = useState(null);   // a folded log: true or false once you chose, null before that
  const show = pick || id || (runs[0] ? runs[0].id : null);   // after a RESET there is no result, but still a history
  const active = status === "running" || status === "queued";

  useEffect(() => {
    let gone = false;
    const ask = new URLSearchParams({ step, ...(unit ? { unit } : {}), ...(kind ? { kind } : {}) });
    fetch(`/api/jobs${q}&${ask}`).then(r => r.json()).then(r => { if (!gone) setRuns(r.runs || []); }).catch(() => {});
    return () => { gone = true; };
  }, [id, status, step, unit, kind, q]);

  // A new run is what you want to see, also when you were reading an old one.
  useEffect(() => { setPick(null); setOpened(null); }, [id]);

  // Asked for by id: the list of recent jobs is short, and a step with many units fills it.
  useEffect(() => {
    if (!show) return undefined;
    let gone = false;
    const read = () => fetch(`/api/jobs/${show}${q}`).then(r => r.json()).then(r => { if (!gone) setJob(r.job); }).catch(() => {});
    read();
    const t = active && show === id ? setInterval(read, 1500) : null;
    return () => { gone = true; clearInterval(t); };
  }, [show, id, status, active, q]);

  const ready = job && job.id === show;
  // An earlier action that asked for a choice has had it: something was done since.
  const chosen = r => r.kind === "action" && r.status === "choose" && all.length > 0 && r.id !== all[0].id;
  const wordOf = r => (chosen(r) ? "asked you to choose" : word(r));
  const dotOf = r => (chosen(r) ? "done" : dot(r));
  if (!show) return <div className="sect runs"><p>{none}</p>{version && all.length > 0 && <button className="link" onClick={() => setEvery(true)}>Show the runs of every version</button>}</div>;
  const unfolded = opened === null ? Boolean(ready) && !["done", "choose"].includes(job.status) : opened;
  const log = <div className="log">{ready ? job.log || "(no output yet)" : "Reading the log ..."}</div>;
  const runsBox = (
    <div className="sect runs">
      <h3>
        {pick ? "Earlier" : "Last"} {noun}
        {ready && <> · {nameOf(job)} · <span className={"status " + dotOf(job)}>{wordOf(job)}</span>{job.finished ? ` · ${when(job.finished)}` : ""}</>}
        {pick && <button className="link" onClick={() => setPick(null)}>Show the last {noun}</button>}
      </h3>
      {ready && job.by && <p>{job.status === "done" ? "Signed off" : "Turned down"} by {job.by}</p>}
      {ready && job.accepted && <p>Accepted by {job.accepted.by}: {job.accepted.why}</p>}
      {ready && current && job.version && job.version !== current && <p>This run judged another version of the file.</p>}
      {!pick && after}
      {folded ? (
        <details className="how" open={unfolded}>
          <summary onClick={e => { e.preventDefault(); setOpened(!unfolded); }}>What the command wrote</summary>
          {log}
        </details>
      ) : log}
      {version && all.length > runs.length && <button className="link" onClick={() => setEvery(true)}>Show the runs of every version</button>}
      <h4>{runs.length === 1 ? `1 ${noun}` : `All ${runs.length} ${noun}s`}</h4>
      <div className="runlist">
        {runs.map(r => (
          <button key={r.id} className={r.id === show ? "sel" : ""} aria-current={r.id === show} onClick={() => { setPick(r.id === id ? null : r.id); setOpened(true); }}>
            <span className={"dot " + dotOf(r)} />
            <span className="when">{when(r.finished || r.created)}</span>
            <span>{wordOf(r)}</span>
            <span className="what">{nameOf(r)}{r.accepted ? ` · ${r.accepted.by}` : r.by ? ` · ${r.by}` : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
  if (!report || !ready || job.kind !== "gate") return runsBox;
  return (
    <Duo>
      <GateReport job={job} earlier={Boolean(pick)} {...report} />
      {runsBox}
    </Duo>
  );
}
