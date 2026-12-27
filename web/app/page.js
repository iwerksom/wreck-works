"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import NewProject from "./new-project";
import Units, { countUnits } from "./units";
import JobLog from "./job-log";
import { statusWord } from "../lib/units";

// A step is a whole piece of work; "not judged" is a word for one unit.
const stepWord = s => (s === "todo" ? "not started" : statusWord(s));

export default function Factory() {
  const [projects, setProjects] = useState([]);
  const [proj, setProj] = useState(null);      // active project id
  const [data, setData] = useState(null);      // {project, pipeline, status}
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);        // selected step id
  const [first, setFirst] = useState(null);    // the unit to open the step on
  const [llmStream, setLlmStream] = useState(null);
  const [link, setLink] = useState("ok");   // panel reachable? "ok" | "down"
  const [booted, setBooted] = useState(false); // has /api/projects answered once?
  const [showNew, setShowNew] = useState(false);
  const [configErr, setConfigErr] = useState(null); // projects.json exists but is unusable
  const streamRef = useRef(null);

  const q = proj ? `?project=${encodeURIComponent(proj)}` : "";

  const loadProjects = useCallback(async () => {
    try {
      const r = await fetch("/api/projects").then(r => r.json());
      setConfigErr(r.configError || null);
      setProjects(r.projects || []);
      setProj(cur => cur || r.active);
      if (r.error) setErr(r.error);
      return r;
    } catch {
      setLink("down");   // the poll below retries
      return null;
    } finally {
      setBooted(true);
    }
  }, []);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  async function projectCreated(created) {
    await loadProjects();
    setProj(created.id);
    setSel(null);
    setData(null);
    setShowNew(false);
  }

  const refresh = useCallback(async () => {
    let p;
    try {
      p = await fetch("/api/pipeline" + q).then(r => r.json());
    } catch {
      // The panel is restarting, or this tab has outlived it. Keep the last
      // board on screen rather than throwing: this runs every 2.5s, so an
      // unhandled rejection here is a crash overlay on every dev reload, and
      // the next tick is already the retry.
      setLink("down");
      return;
    }
    setLink("ok");
    if (p.error) { setErr(p.error); setData(null); return; }
    setErr(null);
    setData(p);
  }, [q]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [refresh]);

  // The wizard is an overlay, so it has to survive the early returns below —
  // the commonest time to want it is when there is no pipeline to show.
  // A broken projects.json is not a first run: offering to create a game there
  // would invite the one action that could overwrite the file.
  const firstRun = booted && !configErr && projects.length === 0;
  const overlay = (showNew || firstRun) ? (
    <NewProject firstRun={firstRun} onClose={() => setShowNew(false)} onCreated={projectCreated} />
  ) : null;

  if (!booted) return <div className="empty">starting ...</div>;
  if (configErr) {
    return (
      <div className="empty">
        {configErr}
        <br />
        Fix the file by hand, then reload. The panel will not write to it while it is broken.
      </div>
    );
  }
  if (firstRun) return overlay;
  if (err) return <>{overlay}<div className="empty">{err}</div></>;
  if (!data) return <>{overlay}<div className="empty">reading pipeline ...</div></>;
  const { pipeline, status, units } = data;
  const step = pipeline.steps.find(s => s.id === sel);
  const st = sel ? status[sel] : null;
  // The worker heartbeats on every poll of /api/jobs/claim (POLL_MS, 2s by
  // default), so anything inside a few missed polls is live. This used to be
  // inferred from job timestamps, which called a healthy idle worker offline
  // 60s after its last job.
  const workerAlive = data.workerSeen > 0 && Date.now() - data.workerSeen < 10000;

  async function setWorker(id, worker) {
    await fetch(`/api/steps/${id}${q}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ worker }) });
    refresh();
  }
  async function runGate(id) {
    await fetch("/api/jobs" + q, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId: id, kind: "gate" }) });
    refresh();
  }
  async function review(id, action) {
    const note = action === "review_pass" ? prompt("Sign-off note (who approved, what was checked):") : prompt("What failed?");
    if (note === null) return;
    await fetch(`/api/steps/${id}${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, note }) });
    refresh();
  }
  async function resetStep(id) {
    await fetch(`/api/steps/${id}${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset" }) });
    refresh();
  }
  async function runLLM(id) {
    setLlmStream("");
    const res = await fetch("/api/llm" + q, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId: id }) });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      setLlmStream("ERROR: " + (e.error || res.statusText));
      return;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let acc = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      acc += dec.decode(value);
      setLlmStream(acc);
      if (streamRef.current) streamRef.current.scrollTop = streamRef.current.scrollHeight;
    }
    refresh();
  }

  function effStatus(id) {
    const s = status[id];
    if (s.status === "todo" && !s.ready) return "blocked";
    return s.status;
  }

  const done = pipeline.steps.filter(s => status[s.id].status === "passed").length;
  // What to do next: the first step in pipeline order that is unblocked and not
  // already finished. Pipeline order is dependency order, so the first match is
  // also the earliest useful one.
  const next = pipeline.steps.find(s => {
    const es = effStatus(s.id);
    return es !== "passed" && es !== "blocked" && es !== "running" && es !== "queued";
  });

  const attention = pipeline.steps.filter(s => ["failed", "norun", "outdated", "review"].includes(effStatus(s.id)));

  function open(id, unit = null) {
    setSel(id);
    setFirst(unit);
    setLlmStream(null);
  }

  const recipe = step && (st.worker === "human" ? step.manual_recipe : step.llm_recipe);
  const about = step && (
    <div className="facts">
      <div className="sect">
        <h3>Gate{step.gate.kind === "review" ? ": a person decides" : ""}</h3>
        <p>{step.gate.criteria}</p>
        {(step.gate.unit_cmd || step.gate.cmd) && <p><code>{step.gate.unit_cmd || step.gate.cmd}</code></p>}
      </div>
      {step.why && <div className="sect why"><h3>Why this step exists</h3><p>{step.why}</p></div>}
      <div className="sect">
        <h3>{st.worker === "human" ? "Manual recipe" : "LLM recipe"}</h3>
        <p>{recipe || "Fully automated; no recipe needed."}</p>
      </div>
      <div className="sect">
        <h3>Files</h3>
        <div className="filelist">in: {step.inputs.join(", ") || "none"}</div>
        <div className="filelist">out: {step.outputs.join(", ") || "none"}</div>
      </div>
    </div>
  );

  return (
    <>
      {overlay}
      <div className="top">
        <h1>THE WRECK WORKS</h1>
        <select className="projsel" value={proj || ""} onChange={e => { setProj(e.target.value); setSel(null); setData(null); }}>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="newbtn" onClick={() => setShowNew(true)}>+ NEW GAME</button>
        <span className="sub">{pipeline.steps.length} steps · pipeline v{pipeline.version}{data.project ? " · " + data.project.root : ""}</span>
        <span className="spacer" />
        <span className={"workerdot " + (link === "ok" && workerAlive ? "on" : "off")}>
          {link === "down"
            ? "○ panel unreachable — is npm run up still running?"
            : workerAlive ? "● worker active" : "○ worker offline — run: npm run worker"}
        </span>
      </div>
      <div className="wrap">
        <nav className="rail" aria-label="Steps">
          <button className={"railstep" + (step ? "" : " sel")} aria-current={!step} onClick={() => open(null)}>
            <span className="name">Overview</span>
            <span className="word">{done} of {pipeline.steps.length} passed</span>
          </button>
          {pipeline.phases.map(ph => (
            <div className="phase" key={ph}>
              <h2>{ph}</h2>
              {pipeline.steps.filter(s => s.phase === ph).map(s => {
                const es = effStatus(s.id);
                const n = units[s.id] && units[s.id].readAt ? countUnits(units[s.id]) : null;
                return (
                  <button className={"railstep" + (sel === s.id ? " sel" : "")} aria-current={sel === s.id} key={s.id} onClick={() => open(s.id)}>
                    <span className={"dot " + es} />
                    <span className="name">{s.name}</span>
                    <span className="word">{stepWord(es)}</span>
                    {n && <span className="count">{n.passed} of {n.made} passed{n.failed ? ` · ${n.failed} failed` : ""} · {n.all - n.made} not made</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <main className="work" key={proj + "/" + sel}>
          {step ? (
            <>
              <header className="workhead">
                <div className="titles">
                  <h2>{step.name}</h2>
                  <p>
                    <span className={"status " + effStatus(step.id)}>{stepWord(effStatus(step.id))}</span>
                    {st.note ? " · " + st.note : ""}
                    {step.depends_on.length > 0 && <span className="deps"> · needs {step.depends_on.map(d => (
                      <button key={d} className={(status[d] || {}).status === "passed" ? "met" : "unmet"} onClick={() => open(d)}>
                        {(pipeline.steps.find(s => s.id === d) || { name: d }).name}
                      </button>
                    ))}</span>}
                  </p>
                </div>
                <label className="workerpick">Done by
                  <select value={st.worker} onChange={e => setWorker(step.id, e.target.value)}>
                    <option value="llm">LLM</option>
                    <option value="human">human (manual)</option>
                    <option value="auto">automated</option>
                  </select>
                </label>
                <div className="btnrow">
                  {step.gate.cmd && step.gate.kind !== "review" && !units[step.id] && <button className="btn" onClick={() => runGate(step.id)} disabled={st.status === "running" || st.status === "queued"}>RUN GATE</button>}
                  {st.worker === "llm" && step.llm_recipe && <button className="btn purple" onClick={() => runLLM(step.id)}>RUN LLM STEP</button>}
                  {step.gate.kind === "review" && <button className="btn" onClick={() => review(step.id, "review_pass")}>SIGN OFF: PASS</button>}
                  {step.gate.kind === "review" && <button className="btn red" onClick={() => review(step.id, "review_fail")}>SIGN OFF: FAIL</button>}
                  <button className="btn ghost" onClick={() => resetStep(step.id)}>RESET</button>
                </div>
              </header>

              {llmStream !== null && (
                <div className="sect">
                  <h3>LLM proposal (saved under the project&apos;s .factory/proposals/)</h3>
                  <div className="log" ref={streamRef}>{llmStream || "thinking ..."}</div>
                </div>
              )}

              {units[step.id] ? (
                <>
                  <details className="about"><summary>About this step</summary>{about}</details>
                  <Units step={step} list={units[step.id]} first={first} project={data.project.id} q={q} refresh={refresh} />
                </>
              ) : (
                <div className={st.lastJobId ? "split" : ""}>
                  {st.lastJobId && <JobLog id={st.lastJobId} status={st.status} q={q} title="Last run" />}
                  {about}
                </div>
              )}
            </>
          ) : (
            <>
              <header className="workhead"><div className="titles">
                <h2>{data.project ? data.project.name : "This factory"}</h2>
                <p>{done} of {pipeline.steps.length} gates passed</p>
              </div></header>
              {attention.length > 0 && (
                <div className="sect attention">
                  <h3>Needs a look</h3>
                  {attention.map(s => {
                    const es = effStatus(s.id);
                    const bad = units[s.id] ? units[s.id].units.filter(u => ["failed", "norun", "outdated"].includes(units[s.id].states[u.id].status)) : [];
                    return (
                      <div key={s.id}>
                        <button className="lead" onClick={() => open(s.id)}>
                          <span className={"dot " + es} /><b>{s.name}</b><span className={"status " + es}>{stepWord(es)}</span>
                        </button>
                        {bad.length > 0 && <div className="picks">{bad.map(u => (
                          <button key={u.id} onClick={() => open(s.id, u.id)}><span className={"dot " + units[s.id].states[u.id].status} />{u.title || u.id}</button>
                        ))}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="facts">
                {!attention.includes(next) && <div className="sect why">
                  <h3>{next ? "Start here" : "Nothing to start"}</h3>
                  {next ? (
                    <>
                      <p><b>{next.name}</b> {next.why || next.gate.criteria}</p>
                      <div className="btnrow"><button className="btn" onClick={() => open(next.id)}>OPEN THIS STEP</button></div>
                    </>
                  ) : (
                    <p>Every remaining step is waiting for another one. Open one to see what it needs, or run a failed gate again.</p>
                  )}
                </div>}
                <div className="sect">
                  <h3>How this works</h3>
                  <p>
                    A step is done when its <b>gate</b> passes, whoever did the work. Pick who does each step
                    (Claude, yourself, or a script), do the work, then run the gate. That is the whole loop.
                  </p>
                </div>
                <div className="sect">
                  <h3>What the dots mean</h3>
                  <ul className="legend">
                    <li><span className="dot todo" /> not started</li>
                    <li><span className="dot blocked" /> blocked: a step it needs has not passed</li>
                    <li><span className="dot running" /> gate running</li>
                    <li><span className="dot review" /> a proposal is waiting for you to apply it</li>
                    <li><span className="dot passed" /> gate passed</li>
                    <li><span className="dot failed" /> gate failed: open it for the log</li>
                    <li><span className="dot norun" /> the gate could not run, so nothing was checked</li>
                    <li><span className="dot outdated" /> out of date: the file changed after its gate ran</li>
                  </ul>
                </div>
                <div className="sect">
                  <h3>If nothing runs</h3>
                  <p>
                    Gates execute on the worker, not in this tab: <code>npm run worker</code> (or
                    <code> npm run up</code> for both). LLM steps need <code>ANTHROPIC_API_KEY</code> in
                    <code> web/.env.local</code>. Every gate is a plain command, so you can run the identical
                    one in a terminal.
                  </p>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </>
  );
}
