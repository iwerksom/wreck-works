"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cellOf, frameAt, marksOf, sheetProblem, viewProblem } from "../lib/play";
import { addPlayer, touchPlayer } from "../lib/space";

// Loads a picture once. Without `src` it loads nothing.
export function usePicture(src) {
  const [got, setGot] = useState({ img: null, err: null });
  useEffect(() => {
    setGot({ img: null, err: null });
    if (!src) return undefined;
    let gone = false;
    let url = null;
    (async () => {
      try {
        const r = await fetch(src);
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
        const blob = await r.blob();
        if (gone) return;
        url = URL.createObjectURL(blob);
        const img = new Image();
        img.src = url;
        await img.decode();
        if (!gone) setGot({ img, err: null });
      } catch (e) {
        if (!gone) setGot({ img: null, err: e.message });
      }
    })();
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [src]);
  return got;
}

// Plays one unit's sheet at its speed in the game. Give it a key that changes
// with the unit and its version, so a replaced sheet is loaded again.
export default function Player({ view: latest, title, src, hold = false }) {
  // The board is read again every few seconds; the view stays the first one.
  const [view] = useState(latest);
  const { img, err } = usePicture(viewProblem(view) ? null : src);
  return <Playback view={view} title={title} img={img} err={err} hold={hold} />;
}

// Which frame is on screen, and what moves it. It starts paused, and `hold`
// pauses it, for when something else is in front of it.
export function usePlay(view, ready, hold = false) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const from = useRef(0); // the frame on screen, for starting again from it

  useEffect(() => { if (hold) setPlaying(false); }, [hold]);

  // Space: see lib/space.js. The controls carry the ref, so that it knows where this player is.
  const controls = useRef(null);
  const isPlaying = useRef(false);
  isPlaying.current = playing;
  const me = useRef(null);
  if (!me.current) me.current = { el: () => controls.current, playing: () => isPlaying.current, set: setPlaying };
  useEffect(() => (ready ? addPlayer(me.current) : undefined), [ready]);

  useEffect(() => {
    if (!playing || !ready) return undefined;
    const start = performance.now() - (Math.min(from.current, view.frames - 1) / view.fps) * 1000;
    let id;
    const tick = now => {
      from.current = frameAt(view, Math.max(0, now - start));
      setAt(from.current);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, ready, view]);

  function show(f) {
    setPlaying(false);
    from.current = (f + view.frames) % view.frames;
    setAt(from.current);
  }
  const frame = ready ? Math.min(at, view.frames - 1) : 0;   // some may have been left out
  return { frame, playing, show, toggle: () => setPlaying(p => !p), controls, touched: () => touchPlayer(me.current) };
}

const marksAt = (marks, frame) => marks.filter(m => m.frame === frame).map(m => m.name);

// One frame of a sheet. `img` is null until the picture is there. With `pick`,
// { does, onPick, on }, a click on it chooses it; the button that does the same is
// the page's, so the keyboard has that one.
export function Stage({ view, img, frame, title, pick = null }) {
  const canvas = useRef(null);
  const marks = useMemo(() => marksOf(view), [view]);
  useEffect(() => {
    if (!img) return;
    const [w, h] = view.cell;
    const g = canvas.current.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.drawImage(img, ...cellOf(view, frame), w, h, 0, 0, w, h);
  }, [img, view, frame]);
  return (
    <div className={"stage" + (pick && pick.onPick ? " pick" : "") + (pick && pick.on ? " picked" : "")} title={pick && pick.onPick ? pick.does : undefined} onClick={(pick && pick.onPick) || undefined}>
      <canvas ref={canvas} width={view.cell[0]} height={view.cell[1]} className={marksAt(marks, frame).length ? "marked" : ""} role="img" aria-label={title} />
    </div>
  );
}

// The controls. `play` is from usePlay.
export function Transport({ view, play, ready }) {
  const { frame, playing, show, toggle, controls, touched } = play;
  const marks = useMemo(() => marksOf(view), [view]);
  const here = marksAt(marks, frame);
  const last = view.frames - 1;
  return (
    <div className="player" ref={controls} onPointerDown={touched} onFocus={touched}>
      <div className="playrow">
        <button type="button" className="btn ghost" disabled={!ready} aria-keyshortcuts="Space" title="Space does the same" onClick={toggle}>{playing ? "PAUSE" : "PLAY"}</button>
        <button type="button" className="btn ghost" disabled={!ready} aria-label="Previous frame" onClick={() => show(frame - 1)}>‹</button>
        <button type="button" className="btn ghost" disabled={!ready} aria-label="Next frame" onClick={() => show(frame + 1)}>›</button>
        <span className="frameno">{ready ? <>frame {frame} of {last}{view.order ? ` (tile ${view.order[frame]})` : ""}{here.length ? <b> · {here.join(", ")}</b> : null}</> : "loading ..."}</span>
      </div>
      <input type="range" min="0" max={last} value={frame} disabled={!ready} aria-label="Frame" onChange={e => show(Number(e.target.value))} />
      <div className="marks">
        {marks.map(m => (
          <button type="button" key={m.name + m.frame} disabled={!ready} className={m.frame === frame ? "on" : ""} onClick={() => show(m.frame)}>{m.name} {m.frame}</button>
        ))}
        <span>{+view.fps.toFixed(1)} frames a second{view.loop ? ", loops" : ""} · Space plays and pauses</span>
      </div>
    </div>
  );
}

// The playing itself. The view may change while it plays, as it does when you
// pick frames. `img` is null until the picture is there.
export function Playback({ view, title, img, err = null, hold = false, pick = null }) {
  const bad = useMemo(() => viewProblem(view) || (img && sheetProblem(view, img.naturalWidth, img.naturalHeight)), [view, img]);
  const ready = Boolean(img) && !bad;
  const play = usePlay(view, ready, hold);
  if (bad || err) return <p className="hint">No picture: {bad || err}</p>;
  return (
    <div className="player">
      <Stage view={view} img={img} frame={play.frame} title={title} pick={pick} />
      <Transport view={view} play={play} ready={ready} />
    </div>
  );
}
