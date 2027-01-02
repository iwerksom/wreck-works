"use client";
import { useState } from "react";
import { when } from "../lib/versions";

// A step's work that waits for a program that is off, or for the graphics card.
export default function Waiting({ waiting, step, q, refresh }) {
  const [err, setErr] = useState(null);
  if (!waiting) return null;
  async function stop() {
    setErr(null);
    try {
      const r = await fetch("/api/jobs" + q, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId: step.id, kind: "stop" }) });
      if (!r.ok) setErr((await r.json().catch(() => ({}))).error || r.statusText);
    } catch (e) {
      setErr(e.message);
    }
    refresh();
  }
  return (
    <div className="sect agentnews" role="status">
      <span className="dot queued" />
      <div>
        <p><b>Waiting for {waiting.name}</b>{waiting.help ? `: ${waiting.help}` : ""}</p>
        <p>Since {when(waiting.since)}. {waiting.jobs === 1 ? "It goes" : `${waiting.jobs} jobs go`} on without you as soon as it is there.</p>
        {err && <p className="uniterr" role="alert">{err}</p>}
      </div>
      <button className="link" onClick={stop}>Stop waiting</button>
    </div>
  );
}
