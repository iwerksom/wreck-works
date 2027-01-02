"use client";
import { useState } from "react";
import { Playback, Stage, Transport, usePicture, usePlay } from "./player";
import { inStep, viewProblem } from "../lib/play";

// Two versions of one thing. Each is { title, note, view, src }. With `both` they
// play side by side, else one at a time with a switch. When they have the same
// frames and speed, one set of controls moves both, so the same frame of each is
// what you compare. `hold` pauses them. Give it a key that changes with either version.
export default function Versions({ now: latestNow, next: latestNext, both = false, hold = false }) {
  const [pair] = useState([latestNow, latestNext]);    // the board is read again every few seconds; these stay
  const [on, setOn] = useState(0);
  const pictures = [usePicture(viewProblem(pair[0].view) ? null : pair[0].src), usePicture(viewProblem(pair[1].view) ? null : pair[1].src)];
  const together = pictures.every(p => p.img) && inStep(pair[0].view, pair[1].view);
  const play = usePlay(pair[0].view, together, hold);
  const shown = both ? [0, 1] : [on];

  return (
    <div className="versions" data-together>
      {!both && (
        <div className="toggle" role="group" aria-label="Which version">
          {pair.map((v, i) => <button key={i} type="button" aria-pressed={on === i} onClick={() => setOn(i)}>{v.title}</button>)}
          {pair[on].note && <span className="note">{pair[on].note}</span>}
        </div>
      )}
      <div className={both ? "sidebyside" : undefined}>
        {shown.map(i => (
          <div key={i}>
            {both && <header><h4>{pair[i].title}</h4>{pair[i].note && <span className="note">{pair[i].note}</span>}</header>}
            {together
              ? <Stage view={pair[i].view} img={pictures[i].img} frame={play.frame} title={pair[i].title} />
              : <Playback view={pair[i].view} title={pair[i].title} img={pictures[i].img} err={pictures[i].err} hold={hold} />}
          </div>
        ))}
      </div>
      {together && <Transport view={pair[0].view} play={play} ready />}
    </div>
  );
}
