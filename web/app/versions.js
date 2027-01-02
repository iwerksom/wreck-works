"use client";
import { useState } from "react";
import { Playback, Stage, Transport, usePicture, usePlay } from "./player";
import { inStep, viewProblem } from "../lib/play";
import { when } from "../lib/versions";

const Caption = ({ v }) => <header><h4>{v.title}</h4><span className="note">{[v.at && when(v.at), v.note].filter(Boolean).join(" · ")}</span></header>;

// Two versions of one thing, side by side. Each is { title, at, note, view, src }.
// When they have the same frames and speed, one set of controls moves both, so the
// same frame of each is what you compare. Give it a key that changes with either.
// `picks` and `feet` are per side: what a click on the picture does, and what is under it.
export default function SideBySide({ left, right, picks = [], feet = [] }) {
  const [pair] = useState([left, right]);    // the board is read again every few seconds; these stay
  const pictures = [usePicture(viewProblem(pair[0].view) ? null : pair[0].src), usePicture(viewProblem(pair[1].view) ? null : pair[1].src)];
  const together = pictures.every(p => p.img) && inStep(pair[0].view, pair[1].view);
  const play = usePlay(pair[0].view, together);

  return (
    <div className="versions" data-together>
      <div className="sidebyside">
        {pair.map((v, i) => (
          <div key={i}>
            <Caption v={[left, right][i]} />
            {together
              ? <Stage view={v.view} img={pictures[i].img} frame={play.frame} title={v.title} pick={picks[i]} />
              : <Playback view={v.view} title={v.title} img={pictures[i].img} err={pictures[i].err} pick={picks[i]} />}
            {feet[i]}
          </div>
        ))}
      </div>
      {together && <Transport view={pair[0].view} play={play} ready />}
    </div>
  );
}
