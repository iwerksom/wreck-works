"use client";
import { useState } from "react";

// What you choose once for a game, so that it doesn't take up room on the steps.
// Each choice is saved when you make it.
export default function Settings({ name, steps, status, units, q, refresh }) {
  const [err, setErr] = useState(null);
  const gated = steps.filter(s => s.gate && (units[s.id] ? s.gate.unit_cmd : s.gate.cmd && s.gate.kind !== "review"));

  async function save(stepId, change) {
    setErr(null);
    try {
      const r = await fetch(`/api/steps/${encodeURIComponent(stepId)}${q}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
      if (!r.ok) setErr((await r.json().catch(() => ({}))).error || r.statusText);
    } catch (e) {
      setErr(e.message);
    }
    refresh();
  }

  return (
    <>
      <header className="workhead"><div className="titles">
        <h2>Settings</h2>
        <p>For {name}. A change is saved at once.</p>
      </div></header>
      {err && <div className="uniterr" role="alert">{err}</div>}
      <div className="sect settings">
        <h3>Run the gate by itself when something changed</h3>
        <p>After a repair, for example, or when you replaced a file, the gate starts without a click. When more than ten units of a step changed at once, you start it yourself. A step's gate that took over a minute last time is off until you turn it on here.</p>
        {gated.map(s => (
          <label key={s.id}><input type="checkbox" checked={status[s.id].autoGate} onChange={e => save(s.id, { autoGate: e.target.checked })} />{s.name}</label>
        ))}
        {!gated.length && <p>No step of this game has a gate that the board can run, so there is nothing to choose yet.</p>}
      </div>
    </>
  );
}
