// The layout of everything that is judged: the work or its summary on the left,
// its gate or console on the right. Below about 850 px they go under each other.
export function Duo({ children }) {
  return <div className="duo">{children}</div>;
}

// One side: a heading with its status and a short note beside it, then the
// buttons, then the content. `status` is a unit's or a step's: { is, word }.
export function Pane({ title, status = null, note = null, actions = null, children }) {
  return (
    <section className="pane" aria-label={title}>
      <header>
        <h4>{title}</h4>
        {status && <span className={"status " + status.is}>{status.word}</span>}
        {note && <span className="note">{note}</span>}
      </header>
      {actions}
      {children}
    </section>
  );
}
