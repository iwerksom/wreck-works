"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cellOf, frameAt, marksOf, sheetProblem, viewProblem } from "../lib/play";

// Plays one unit's sheet at its speed in the game. Give it a key that changes
// with the unit and its version, so a replaced sheet is loaded again.
export default function Player({ view: latest, title, src }) {
  // The board is read again every few seconds; the view stays the first one.
  const [view] = useState(latest);
  const bad = useMemo(() => viewProblem(view), [view]);
  const marks = useMemo(() => (bad ? [] : marksOf(view)), [view, bad]);
  const [img, setImg] = useState(null);
  const [err, setErr] = useState(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const canvas = useRef(null);
  const at = useRef(0); // the frame on screen, for starting again from it

  useEffect(() => {
    if (bad) return;
    let gone = false;
    let url = null;
    (async () => {
      try {
        const r = await fetch(src);
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
        const blob = await r.blob();
        if (gone) return;
        url = URL.createObjectURL(blob);
        const i = new Image();
        i.src = url;
        await i.decode();
        if (gone) return;
        const wrong = sheetProblem(view, i.naturalWidth, i.naturalHeight);
        if (wrong) throw new Error(wrong);
        setImg(i);
        setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      } catch (e) {
        if (!gone) setErr(e.message);
      }
    })();
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [src, view, bad]);

  useEffect(() => {
    if (!playing || !img) return;
    const from = performance.now() - (at.current / view.fps) * 1000;
    let id;
    const tick = now => {
      at.current = frameAt(view, Math.max(0, now - from));
      setFrame(at.current);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, img, view]);

  useEffect(() => {
    if (!img || !canvas.current) return;
    const [w, h] = view.cell;
    const g = canvas.current.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.drawImage(img, ...cellOf(view, frame), w, h, 0, 0, w, h);
  }, [img, view, frame]);

  function show(f) {
    setPlaying(false);
    at.current = (f + view.frames) % view.frames;
    setFrame(at.current);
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
        <button className="btn ghost" disabled={!img} onClick={() => setPlaying(p => !p)}>{playing ? "PAUSE" : "PLAY"}</button>
        <button className="btn ghost" disabled={!img} aria-label="Previous frame" onClick={() => show(frame - 1)}>‹</button>
        <button className="btn ghost" disabled={!img} aria-label="Next frame" onClick={() => show(frame + 1)}>›</button>
        <span className="frameno">{img ? <>frame {frame} of {last}{here.length ? <b> · {here.join(", ")}</b> : null}</> : "loading ..."}</span>
      </div>
      <input type="range" min="0" max={last} value={frame} disabled={!img} aria-label="Frame" onChange={e => show(Number(e.target.value))} />
      <div className="marks">
        {marks.map(m => (
          <button key={m.name + m.frame} disabled={!img} className={m.frame === frame ? "on" : ""} onClick={() => show(m.frame)}>{m.name} {m.frame}</button>
        ))}
        <span>{+view.fps.toFixed(1)} frames a second{view.loop ? ", loops" : ""}</span>
      </div>
    </div>
  );
}
