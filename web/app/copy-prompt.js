"use client";
import { useState } from "react";

// Copies a task for an AI agent.
export default function CopyPrompt({ text, disabled = false, label = "COPY PROMPT" }) {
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
        <button type="button" className="btn purple" disabled={disabled} title="A task with everything your AI agent needs to start" onClick={copy}>{label}</button>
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
