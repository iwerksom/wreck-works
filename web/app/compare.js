"use client";
import { useEffect, useRef, useState } from "react";
import CopyPrompt from "./copy-prompt";
import SideBySide from "./versions";
import { redoPrompt } from "../lib/report";

// The version in the game and another one, side by side, with what can be done
// about it (`children`). When a new version won't do, you say what is wrong and
// take that to an agent. It closes by itself after a choice.
export default function Compare({ step, unit, did, now, other, project, projectName, q, onClose, children }) {
  const box = useRef(null);
  const [words, setWords] = useState("");
  const [job, setJob] = useState(null);     // what made the new version
  const made = did ? did.jobId : null;

  // The window itself gets the focus, not its first button, or Space would press that.
  useEffect(() => { box.current.showModal(); box.current.focus(); }, []);
  useEffect(() => {
    if (!made) return undefined;
    let gone = false;
    fetch(`/api/jobs/${made}${q}`).then(r => r.json()).then(r => { if (!gone) setJob(r.job); }).catch(() => {});
    return () => { gone = true; };
  }, [made, q]);

  return (
    <dialog className="compare" ref={box} tabIndex={-1} onClose={onClose} aria-labelledby="compare-title">
      <header>
        <h2 id="compare-title">{unit.title || unit.id}</h2>
        <button type="button" className="btn ghost" onClick={() => box.current.close()}>CLOSE</button>
      </header>
      {children}
      <SideBySide left={now} right={other} />
      {other.kind === "next" && <div className="redo">
        <label className="ask">Not good enough? Say what is wrong, and give the task to your AI agent
          <textarea rows={3} value={words} onChange={e => setWords(e.target.value)} placeholder="What looks wrong, and where" />
        </label>
        <CopyPrompt disabled={!words.trim()} text={redoPrompt({ step, unit, job, projectName, words, board: { origin: window.location.origin, project } })} />
      </div>}
    </dialog>
  );
}
