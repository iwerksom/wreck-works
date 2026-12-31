"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Playback, usePicture } from "./player";
import { marksOn, pickProblem, rangeOf, takeRange, toggleFrame, toggleMark, viewOfPick } from "../lib/frames";
import { sheetProblem } from "../lib/play";

// "ui:field": "frames". Edits one object: which frames of a clip are used, the
// marks on them, the speed and the loop, because each of them changes what you
// see playing. The game names the sheet; see "Picking frames" in
// docs/PIPELINE-SCHEMA.md. What the schema doesn't have isn't drawn.
export default function FramePicker({ schema, uiSchema, formData, onChange, fieldPathId, disabled, readonly, rawErrors, errorSchema, registry }) {
  const { sheets, pictureOf } = registry.formContext || {};
  const name = (uiSchema["ui:options"] || {}).sheet;
  // The list is read again every few seconds; the clip you are working on stays.
  const [sheet] = useState(() => (sheets && Object.hasOwn(sheets, name) ? sheets[name] : null));
  const [src] = useState(() => (sheet ? pictureOf(name) : null));
  const bad = sheet ? pickProblem(sheet) : "the game gives no sheet to pick from";
  const { img, err } = usePicture(bad ? null : src);
  const wrong = bad || err || (img && sheetProblem(sheet, img.naturalWidth, img.naturalHeight));

  const pick = formData || {};
  const has = schema.properties || {};
  const min = (has.frames && has.frames.minItems) || 1;
  const kinds = Object.entries((has.marks && has.marks.properties) || {});
  const [mode, setMode] = useState("");           // "" keeps or leaves out, else the mark that a click puts on
  const [range, setRange] = useState(() => rangeOf(pick, sheet ? sheet.frames : 1));
  const view = useMemo(() => (bad ? null : viewOfPick(sheet, pick)), [bad, sheet, pick]);

  // Open at the first frame that is used: a clip has many before it.
  const tiles = useRef(null);
  useEffect(() => {
    const first = tiles.current && tiles.current.querySelector(".tile.on");
    if (first) tiles.current.scrollTop = first.offsetTop - tiles.current.offsetTop - 4;
  }, [img]);

  if (wrong) return <div className="uniterr" role="alert">The frames can&apos;t be shown: {wrong}</div>;
  const off = disabled || readonly;
  const change = next => { if (next !== pick) onChange(next, fieldPathId.path); };
  const id = fieldPathId.$id;
  const titleOf = ([key, s]) => (s && s.title) || key;
  const frames = Array.isArray(pick.frames) ? pick.frames : [];
  const at = (i, n) => (n > 1 ? `${(i / (n - 1)) * 100}%` : "0%");
  const number = key => ({
    id: `${id}_${key}`, type: "number", min: key === "every" ? 1 : 0, max: sheet.frames - 1, disabled: off,
    value: Number.isNaN(range[key]) ? "" : range[key],
    onChange: e => setRange({ ...range, [key]: e.target.valueAsNumber }),
    // Enter in one of these takes the range; it must not send the whole form.
    onKeyDown: e => { if (e.key === "Enter") { e.preventDefault(); change(takeRange(pick, range, sheet.frames, min)); } },
  });
  const problems = [...(rawErrors || []), ...Object.entries(errorSchema || {}).flatMap(([key, e]) => ((e && e.__errors) || []).map(m => `${titleOf([key, has[key]])} ${m}`))];

  return (
    <div className="framepick">
      <div className="pickside">
        {sheet.title && <p>{sheet.title}</p>}
        {sheet.message && <p className="notice">{sheet.message}</p>}
        <div className="pickrow">
          {kinds.length > 0 && (
            <label htmlFor={`${id}_mode`}>A click on a frame
              <select id={`${id}_mode`} value={mode} disabled={off} onChange={e => setMode(e.target.value)}>
                <option value="">keeps it or leaves it out</option>
                {kinds.map(k => <option key={k[0]} value={k[0]}>marks it: {titleOf(k)}</option>)}
              </select>
            </label>
          )}
          <label htmlFor={`${id}_first`}>First<input {...number("first")} /></label>
          <label htmlFor={`${id}_last`}>Last<input {...number("last")} /></label>
          <label htmlFor={`${id}_every`}>Every<input {...number("every")} /></label>
          <button type="button" className="btn ghost" disabled={off} onClick={() => change(takeRange(pick, range, sheet.frames, min))}>TAKE THESE</button>
        </div>
        <div className="tiles" ref={tiles} role="group" aria-label="Every frame of the clip">
          {Array.from({ length: sheet.frames }, (_, f) => {
            const on = frames.includes(f);
            const marks = kinds.filter(([key]) => marksOn(pick, key).includes(f)).map(titleOf);
            return (
              <button key={f} type="button" className={"tile" + (on ? " on" : "") + (marks.length ? " marked" : "")} disabled={off || !img}
                aria-pressed={on} aria-label={`Frame ${f}${marks.length ? `, ${marks.join(", ")}` : ""}`} title={marks.join(", ") || undefined}
                onClick={() => change(mode ? toggleMark(pick, mode, f) : toggleFrame(pick, f, min))}>
                <span className="cell" style={{
                  aspectRatio: `${sheet.cell[0]} / ${sheet.cell[1]}`,
                  backgroundImage: img ? `url("${img.src}")` : undefined,
                  // The picture may be larger than its cells need, so measure it.
                  backgroundSize: img ? `${(img.naturalWidth / sheet.cell[0]) * 100}% ${(img.naturalHeight / sheet.cell[1]) * 100}%` : undefined,
                  backgroundPosition: img ? `${at(f % sheet.columns, img.naturalWidth / sheet.cell[0])} ${at(Math.floor(f / sheet.columns), img.naturalHeight / sheet.cell[1])}` : undefined,
                }} />
                <span className="no">{f}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="pickside">
        <Playback view={view} title="What you picked, playing" img={img} />
        <p>{frames.length} frames{view.fps ? `, ${(frames.length / view.fps).toFixed(1)} seconds in the game` : ""}</p>
        <div className="pickrow">
          {has.fps && (
            <label htmlFor={`${id}_fps`}>{has.fps.title || "Frames a second"}
              {Array.isArray(has.fps.enum)
                ? (
                  <select id={`${id}_fps`} disabled={off} value={has.fps.enum.indexOf(pick.fps)} onChange={e => change({ ...pick, fps: has.fps.enum[Number(e.target.value)] })}>
                    {!has.fps.enum.includes(pick.fps) && <option value={-1}>choose</option>}
                    {has.fps.enum.map((n, i) => <option key={n} value={i}>{n}</option>)}
                  </select>
                )
                : <input id={`${id}_fps`} type="number" min="1" disabled={off} value={pick.fps ?? ""} onChange={e => change({ ...pick, fps: Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber })} />}
            </label>
          )}
          {has.loop && (
            <label className="check"><input type="checkbox" disabled={off} checked={Boolean(pick.loop)} onChange={e => change({ ...pick, loop: e.target.checked })} />{has.loop.title || "Loops"}</label>
          )}
        </div>
        {problems.length > 0 && <div className="uniterr" role="alert">{problems.join("; ")}</div>}
      </div>
    </div>
  );
}
