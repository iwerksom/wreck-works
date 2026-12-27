"use client";
import { useEffect, useState } from "react";
import { statusWord } from "../lib/units";

// One job's log. It is asked for by id: the list of recent jobs is short, and
// a step with many units fills it. `status` is a reason to read it again.
export default function JobLog({ id, status, q, title }) {
  const [job, setJob] = useState(null);
  const active = status === "running" || status === "queued";

  useEffect(() => {
    let gone = false;
    const read = () => fetch(`/api/jobs/${id}${q}`).then(r => r.json()).then(r => { if (!gone) setJob(r.job); }).catch(() => {});
    read();
    const t = active ? setInterval(read, 1500) : null;
    return () => { gone = true; clearInterval(t); };
  }, [id, active, q]);

  if (!job || job.id !== id) return <div className="sect"><h3>{title}</h3><p>Reading the log ...</p></div>;
  const word = { done: "passed" }[job.status] || statusWord(job.status);
  return (
    <div className="sect">
      <h3>{title} · {word}{job.finished ? ` · ${new Date(job.finished).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}</h3>
      <div className="log">{job.log || "(no output yet)"}</div>
    </div>
  );
}
