import { NextResponse } from "next/server";
import { forgetAgent, hearAgent } from "../../../lib/agents";
import { queueUnitList } from "../../../lib/jobs";
import { loadPipeline } from "../../../lib/pipeline";
import { getProject } from "../../../lib/projects";
import { update } from "../../../lib/store";
import { hasUnits } from "../../../lib/units";

export const dynamic = "force-dynamic";

// POST ?project=&step=&unit=   an AI agent says how far it is
//   state=working|done|stopped&say=...   as a form, so that plain curl can send it
// DELETE, the same address     a person has read it
async function handle(req, change) {
  const ask = new URL(req.url).searchParams;
  try {
    if (!ask.get("project")) throw new Error("say which project");
    const project = getProject(ask.get("project"));
    const step = loadPipeline(project).steps.find(s => s.id === ask.get("step"));
    if (!step) throw new Error("unknown step");
    const unitId = ask.get("unit") || null;
    let out;
    const said = await req.text();
    update(project, db => {
      const list = (db.units || {})[step.id];
      if (unitId && !(list && list.units.some(u => u.id === unitId))) throw new Error(`no unit "${unitId}" in the list`);
      out = change(db, project, step, unitId, Object.fromEntries(new URLSearchParams(said)));
    });
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

export const POST = req => handle(req, (db, project, step, unitId, said) => {
  const agent = hearAgent(db, step.id, unitId, said);
  // What it made should be on the board when you go and look.
  if (agent.state !== "working" && hasUnits(step)) queueUnitList(db, project, step);
  return { agent };
});

export const DELETE = req => handle(req, (db, project, step, unitId) => { forgetAgent(db, step.id, unitId); return {}; });
