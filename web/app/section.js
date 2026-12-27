"use client";
import { useId, useState } from "react";

// A "?" that opens an explanation of what the buttons beside it do.
// items: [name, what it does], as the buttons are called on screen.
export function useHelp(about, items) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const shown = items.filter(Boolean);
  if (!shown.length) return [null, null];
  return [
    <button key="b" type="button" className="help" aria-expanded={open} aria-controls={id} aria-label={`Help: ${about}`} title="What do these buttons do?" onClick={() => setOpen(!open)}>?</button>,
    <dl key="t" id={id} className="helptext" hidden={!open}>
      {shown.map(([name, what]) => <div key={name}><dt>{name}</dt><dd>{what}</dd></div>)}
    </dl>,
  ];
}

export default function Section({ title, note, help = [], children }) {
  const [button, text] = useHelp(title, help);
  return (
    <section className="section">
      <header><h3>{title}</h3>{button}{note && <span className="note">{note}</span>}</header>
      {text}
      {children}
    </section>
  );
}
