"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cellOf, frameAt, marksOf, sheetProblem, viewProblem } from "../lib/play";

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
export default function Player({ view: latest, title, src }) {
  // The board is read again every few seconds; the view stays the first one.
  const [view] = useState(latest);
  const { img, err } = usePicture(viewProblem(view) ? null : src);
  return <Playback view={view} title={title} img={img} err={err} />;
}

// The playing itself. The view may change while it plays, as it does when you
// pick frames. `img` is null until the picture is there.
export function Playback({ view, title, img, err = null }) {
  const bad = useMemo(() => viewProblem(view) || (img && sheetProblem(view, img.naturalWidth, img.naturalHeight)), [view, img]);
  const marks = useMemo(() => (bad ? [] : marksOf(view)), [view, bad]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const canvas = useRef(null);
  const from = useRef(0); // the frame on screen, for starting again from it
  const ready = Boolean(img) && !bad;
  const frame = bad ? 0 : Math.min(at, view.frames - 1);   // some may have been left out

  useEffect(() => {
    if (img) setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, [img]);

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

  useEffect(() => {
    if (!ready || !canvas.current) return;
    const [w, h] = view.cell;
    const g = canvas.current.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.drawImage(img, ...cellOf(view, frame), w, h, 0, 0, w, h);
  }, [img, ready, view, frame]);

  function show(f) {
    setPlaying(false);
    from.current = (f + view.frames) % view.frames;
    setAt(from.current);
  }

  if (bad || err) return <p className="hint">No picture: {bad || err}</p>;
  const here = marks.filter(m => m.frame === frame).map(m => m.name);
  const last = view.frames - 1;
  return (
    <div className="player">
      <div className="stage">
        <canvas ref={canvas} width={view.cell[0]} height={view.cell[1]} className={here.length ? "marked" : ""} role="img" aria-label={title} />
      </div>
      <div className="playrow">
        <button type="button" className="btn ghost" disabled={!img} onClick={() => setPlaying(p => !p)}>{playing ? "PAUSE" : "PLAY"}</button>
        <button type="button" className="btn ghost" disabled={!img} aria-label="Previous frame" onClick={() => show(frame - 1)}>‹</button>
        <button type="button" className="btn ghost" disabled={!img} aria-label="Next frame" onClick={() => show(frame + 1)}>›</button>
        <span className="frameno">{img ? <>frame {frame} of {last}{view.order ? ` (tile ${view.order[frame]})` : ""}{here.length ? <b> · {here.join(", ")}</b> : null}</> : "loading ..."}</span>
      </div>
      <input type="range" min="0" max={last} value={frame} disabled={!img} aria-label="Frame" onChange={e => show(Number(e.target.value))} />
      <div className="marks">
        {marks.map(m => (
          <button type="button" key={m.name + m.frame} disabled={!img} className={m.frame === frame ? "on" : ""} onClick={() => show(m.frame)}>{m.name} {m.frame}</button>
        ))}
        <span>{+view.fps.toFixed(1)} frames a second{view.loop ? ", loops" : ""}</span>
      </div>
    </div>
  );
}
