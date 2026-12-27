"use client";
import { useEffect, useState } from "react";
import Markdown from "./markdown";
import Section from "./section";

// What a step needs to know first, such as the coming playtest.
export default function Brief({ brief }) {
  return (
    <Section title={brief.name}>
      {brief.missing ? (
        <div className="sect missing" role="status">
          <h4>{brief.name} is missing</h4>
          <p>This step is blocked until the game provides it: {brief.missing}.</p>
          {brief.file && <p>Write <code>{brief.file}</code> in the game&apos;s folder{brief.needs.length > 0 && <>, with text under {brief.needs.length === 1 ? "this heading" : "each of these headings"}</>}. The board reads it by itself.</p>}
          {brief.needs.length > 0 && <div className="log">{brief.needs.map(n => `## ${n}\n\n...`).join("\n\n")}</div>}
        </div>
      ) : (
        <div className="sect"><Markdown text={brief.text} /><div className="filelist">{brief.file}</div></div>
      )}
    </Section>
  );
}

// The earlier ones: the files the game kept, newest first. One opens at a time.
export function Past({ name, step, q }) {
  const [files, setFiles] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null);    // { file, text }

  useEffect(() => {
    let gone = false;
    fetch(`/api/brief${q}&${new URLSearchParams({ step })}`).then(r => r.json())
      .then(r => { if (!gone) { setFiles(r.files || []); setErr(r.error || null); } })
      .catch(e => { if (!gone) setErr(e.message); });
    return () => { gone = true; };
  }, [step, q]);

  async function show(file) {
    if (open && open.file === file) { setOpen(null); return; }
    try {
      const r = await fetch(`/api/brief${q}&${new URLSearchParams({ step, file })}`).then(r => r.json());
      setErr(r.error || null);
      setOpen(r.error ? null : { file, text: r.text });
    } catch (e) {
      setErr(e.message);
    }
  }

  return (
    <Section title={name} note={files ? `${files.length} in the game's folder` : null}>
      {err && <div className="uniterr" role="alert">{err}</div>}
      {files && !files.length && !err && <p className="hint">None yet.</p>}
      {files && files.length > 0 && (
        <div className="sect past">
          {files.map(f => {
            const isOpen = open && open.file === f.file;
            return (
              <div key={f.file}>
                <button aria-expanded={Boolean(isOpen)} onClick={() => show(f.file)}>
                  <span aria-hidden="true">{isOpen ? "▾" : "▸"}</span><b>{f.title}</b><span className="what">{f.file.split("/").pop()}</span>
                </button>
                {isOpen && <Markdown text={open.text.replace(/^\s*#\s+.*/, "")} />}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}
