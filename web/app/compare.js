"use client";
import { useEffect, useRef, useState } from "react";
import Actions, { busy, How, nameOf, startAction } from "./actions";
import CopyPrompt from "./copy-prompt";
import SideBySide from "./versions";
import { costNote } from "../lib/cost";
import { choicesFor } from "../lib/offers";
import { redoPrompt } from "../lib/report";

const SAYS = {
  queued: "Waiting for its turn ...",
  running: "Working ...",
  done: "Done. You can close this window.",
  choose: "The game has a question first: see the action log.",
  failed: "It didn't work. The action log says why.",
  norun: "It could not run. The action log says why.",
  cancelled: "It was stopped.",
};
const AGAIN = ["failed", "norun", "cancelled"];    // then you may choose again

// The version in the game and another one, side by side, each with its own button.
// A click on a picture does what its button does. It stays open after a choice and
// says how that went, until you close it. When a new version won't do, you say
// what is wrong and take that to an agent.
export default function Compare({ step, unit, did, now, other, actions, project, projectName, q, refresh, onClose }) {
  const box = useRef(null);
  const [words, setWords] = useState("");
  const [job, setJob] = useState(null);         // what made the new version
  const [pair, setPair] = useState({ now, other, made: did ? did.jobId : null });
  const [choice, setChoice] = useState(null);   // { action, side, sides, jobId }
  const [err, setErr] = useState(null);

  // The window itself gets the focus, not its first button, or Space would press that.
  useEffect(() => { box.current.showModal(); box.current.focus(); }, []);

  // While nothing is chosen it follows the game, so that a choice is about what you see.
  // After that it keeps the two you chose between.
  const status = choice && (choice.jobId && did && did.jobId === choice.jobId ? did.status : "queued");
  const chosen = Boolean(choice) && !AGAIN.includes(status);
  const version = v => (v ? v.version : null);
  const same = version(now) === version(pair.now) && version(other) === version(pair.other);
  useEffect(() => {
    if (!chosen && now && other && !same) { setPair({ now, other, made: did ? did.jobId : null }); setChoice(null); }
  }, [chosen, same]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pair.made) return undefined;
    let gone = false;
    fetch(`/api/jobs/${pair.made}${q}`).then(r => r.json()).then(r => { if (!gone) setJob(r.job); }).catch(() => {});
    return () => { gone = true; };
  }, [pair.made, q]);

  const sides = chosen ? choice.sides : choicesFor(step, unit, other);
  const blocked = chosen || busy(did) || !same;
  async function choose(action, side) {
    setErr(null);
    setChoice({ action, side, sides, jobId: null });
    try {
      const started = await startAction(q, { stepId: step.id, actionId: action.id, unitId: unit.id, ...(pair.other.kind === "kept" ? { version: pair.other.version } : {}) });
      setChoice({ action, side, sides, jobId: started.id });
    } catch (e) {
      setChoice(null);
      setErr(e.message);
    }
    refresh();
  }

  const isNext = pair.other.kind === "next";
  const picks = sides.map((list, i) => (isNext && list.length === 1
    ? { does: nameOf(list[0]), on: chosen && choice.side === i, onPick: blocked ? null : () => choose(list[0], i) } : null));
  const feet = sides.map((list, i) => list.length > 0 && (
    <div className="choice">
      <div className="btnrow">
        {list.map(a => <button type="button" key={a.id} className="btn purple action" disabled={blocked} onClick={() => choose(a, i)}>{nameOf(a)}</button>)}
      </div>
      {choice && choice.side === i
        ? <div role="status" className={AGAIN.includes(status) ? "uniterr" : undefined}>{SAYS[status] || status}</div>
        : list.map(a => (a.help || costNote(a.cost)) && <p key={a.id} className="note">{[a.help, costNote(a.cost)].filter(Boolean).join(" ")}</p>)}
      {choice && choice.side === i && status === "done" && choice.action.how && <div className="after"><h4>What is left to do</h4><How how={choice.action.how} /></div>}
    </div>
  ));

  // The headings say what is true now, not what was when the window opened.
  const took = isNext && status === "done" ? choice.action.id : null;
  const left = took === "use" ? { ...pair.now, title: "Was in the game" } : pair.now;
  const right = took ? { ...pair.other, note: took === "use" ? "In the game now" : "Not used" } : pair.other;

  return (
    <dialog className="compare" ref={box} tabIndex={-1} onClose={onClose} aria-labelledby="compare-title">
      <header>
        <h2 id="compare-title">{unit.title || unit.id}</h2>
        <button type="button" className="btn ghost" aria-keyshortcuts="Escape" title="Esc does the same" onClick={() => box.current.close()}>CLOSE (ESC)</button>
      </header>
      <SideBySide key={version(pair.now) + " " + version(pair.other)} left={left} right={right} picks={picks} feet={feet} />
      {err && <div className="uniterr" role="alert">{err}</div>}
      {!chosen && !other && <p className="note">There is nothing left to choose here.</p>}
      {!chosen && other && <Actions {...actions} version={isNext ? null : pair.other.version} skip={sides.flat().map(a => a.id)} />}
      {isNext && !chosen && other && <div className="redo">
        <label className="ask">Not good enough? Say what is wrong, and give the task to your AI agent
          <textarea rows={3} value={words} onChange={e => setWords(e.target.value)} placeholder="What looks wrong, and where" />
        </label>
        <CopyPrompt disabled={!words.trim()} text={redoPrompt({ step, unit, job, projectName, words, board: { origin: window.location.origin, project } })} />
      </div>}
    </dialog>
  );
}
