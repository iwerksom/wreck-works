"use client";
import { useEffect, useRef, useState } from "react";

// A person accepts known faults, by name and with a reason. The game's own gate
// writes it down, for exactly the files that were looked at.
export default function Accept({ units, states, chosen, onClose, onAccept }) {
  const [ids, setIds] = useState(chosen);
  const [by, setBy] = useState("");
  const [why, setWhy] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    try { setBy(localStorage.getItem("acceptedBy") || ""); } catch { /* no storage: type it */ }
    box.current.showModal();
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { localStorage.setItem("acceptedBy", by.trim()); } catch { /* not kept */ }
    const problem = await onAccept({ unitIds: ids, by, why });
    if (problem) { setErr(problem); setBusy(false); } else onClose();
  }
  const flip = id => setIds(ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]);

  return (
    <dialog className="accept" ref={box} onClose={onClose} aria-labelledby="accept-title">
      <form onSubmit={submit}>
        <h2 id="accept-title">Accept known issues</h2>
        <p>Accept only what you have looked at. It counts for these exact files: a new version has to pass, or be accepted again.</p>
        <div className="faults">
          {units.map(u => (
            <label key={u.id}>
              <input type="checkbox" checked={ids.includes(u.id)} onChange={() => flip(u.id)} />
              <span><b>{u.title || u.id}</b>{states[u.id].faults.map(f => <span key={f.rule}>{f.what}</span>)}</span>
            </label>
          ))}
        </div>
        <label className="ask">Your name<input required maxLength={300} value={by} onChange={e => setBy(e.target.value)} /></label>
        <label className="ask">Why it is good enough<input required maxLength={300} value={why} onChange={e => setWhy(e.target.value)} placeholder="Hardly visible at game speed" /></label>
        {err && <div className="uniterr" role="alert">{err}</div>}
        <div className="btnrow">
          <button className="btn" disabled={busy || !ids.length}>ACCEPT {ids.length}</button>
          <button type="button" className="btn ghost" onClick={onClose}>CANCEL</button>
        </div>
        <p>The game writes this to its own files, so commit it there.</p>
      </form>
    </dialog>
  );
}
