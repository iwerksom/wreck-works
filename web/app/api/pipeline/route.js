import { NextResponse } from "next/server";
import { loadPipeline } from "../../../lib/pipeline";
import { readDb } from "../../../lib/store";
import { projectFrom } from "../../../lib/projects";
import { hasUnits, stepStatus, unitStates } from "../../../lib/units";
import { readBrief, statusWithBrief } from "../../../lib/brief";
import { workerLastSeen } from "../../../lib/presence";

export const dynamic = "force-dynamic";

export async function GET(req) {
  let project;
  try {
    project = projectFrom(req);
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
  let pipeline;
  try {
    pipeline = loadPipeline(project);
  } catch {
    return NextResponse.json(
      { error: `No pipeline found for "${project.id}" at ${project.root}.` },
      { status: 400 }
    );
  }
  const db = readDb(project);
  // A step with units has no status of its own: it follows from its units.
  const briefs = Object.fromEntries(pipeline.steps.filter(s => s.brief).map(s => [s.id, readBrief(project.root, s)]));
  const statusOf = s => (hasUnits(s) ? stepStatus(s, db) : statusWithBrief(db.steps[s.id] || {}, briefs[s.id]));
  const own = Object.fromEntries(pipeline.steps.map(s => [s.id, statusOf(s)]));
  const status = {};
  const units = {};
  for (const s of pipeline.steps) {
    const st = db.steps[s.id] || {};
    status[s.id] = {
      worker: st.worker || (s.automated ? "auto" : "llm"),
      status: own[s.id],
      note: st.note || null,
      lastJobId: hasUnits(s) ? null : st.lastJobId || null,
      ready: s.depends_on.every(d => own[d] === "passed") && !(briefs[s.id] && briefs[s.id].missing),
      brief: briefs[s.id] || null,
    };
    if (hasUnits(s)) units[s.id] = { ...((db.units || {})[s.id] || { units: [], unmatched: [], readAt: null }), states: unitStates(s, db) };
  }
  return NextResponse.json({
    project: { id: project.id, name: project.name, root: project.root },
    pipeline,
    status,
    units,
    workerSeen: workerLastSeen(),
  });
}
