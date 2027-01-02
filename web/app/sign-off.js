"use client";
import { useEffect, useRef, useState } from "react";

// A person signs a step off, by name. It is written in the game's own repo.
export default function SignOff({ step, passed, files, file, onClose, onSign }) {
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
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
    const problem = await onSign({ by, note });
    if (problem) { setErr(problem); setBusy(false); } else onClose();
  }

  return (
    <dialog className="accept" ref={box} onClose={onClose} aria-labelledby="signoff-title">
      <form onSubmit={submit}>
        <h2 id="signoff-title">{passed ? "Sign off" : "Not good enough"}: {step.name}</h2>
        <p>{step.gate.criteria}</p>
        {files.length > 0 && (
          <div>
            <p>{passed ? "You approve these as they are now. When one of them changes, it has to be signed off again:" : "This is about these files as they are now:"}</p>
            <div className="filelist">{files.join(", ")}</div>
          </div>
        )}
        <label className="ask">Your name<input required maxLength={300} value={by} onChange={e => setBy(e.target.value)} /></label>
        <label className="ask">{passed ? "What you checked" : "What is wrong"}<textarea required rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
        {err && <div className="uniterr" role="alert">{err}</div>}
        <div className="btnrow">
          <button className={"btn" + (passed ? "" : " red")} disabled={busy}>{passed ? "SIGN OFF" : "SAVE"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>CANCEL</button>
        </div>
        <p>It is saved with the date in <code>{file}</code> in the game&apos;s folder, so commit it there.</p>
      </form>
    </dialog>
  );
}
