import { NextResponse } from "next/server";
import { loadPipeline } from "../../../lib/pipeline";
import { readDb } from "../../../lib/store";
import { projectFrom } from "../../../lib/projects";
import { hasUnits, stepStatus, unitStates } from "../../../lib/units";
import { readBrief, statusWithBrief } from "../../../lib/brief";
import { filesToApprove, isSignedByPerson, lapsed, signoffFile, withSignoff } from "../../../lib/signoff";
import { agentOf } from "../../../lib/agents";
import { workerLastSeen } from "../../../lib/presence";
import { autoGateOn, waitingOf } from "../../../lib/jobs";
import { watchView } from "../../../lib/watch";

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
  // A sign-off is in the game's repo; the rest is what this board remembers.
  const states = Object.fromEntries(pipeline.steps.map(s => [s.id, withSignoff(project.root, s, db.steps[s.id] || {})]));
  // Its result belongs to the inputs it was given for, as a unit's belongs to a version.
  const stale = Object.fromEntries(pipeline.steps.map(s => [s.id, hasUnits(s) ? null : lapsed(project.root, s, states[s.id])]));
  const statusOf = s => {
    if (hasUnits(s)) return stepStatus(s, db);
    const status = statusWithBrief(states[s.id], briefs[s.id]);
    return stale[s.id] && ["passed", "failed"].includes(status) ? "outdated" : status;
  };
  const own = Object.fromEntries(pipeline.steps.map(s => [s.id, statusOf(s)]));
  const status = {};
  const units = {};
  for (const s of pipeline.steps) {
    const st = states[s.id];
    const did = db.jobs.findLast(j => j.stepId === s.id && j.kind === "action" && !j.unitId);
    status[s.id] = {
      worker: st.worker || (s.automated ? "auto" : "llm"),
      status: own[s.id],
      note: st.note || null,
      signed: st.signed && own[s.id] !== "todo" ? { by: st.signed.by, at: st.signed.at, passed: st.signed.passed } : null,
      ...(isSignedByPerson(s) ? { approves: filesToApprove(project.root, s), signoffFile: signoffFile(s) } : {}),
      lastJobId: hasUnits(s) ? null : st.lastJobId || null,
      changed: own[s.id] === "outdated" ? stale[s.id] : null,
      agent: agentOf(db, s.id),
      waiting: waitingOf(db, s.id),
      autoGate: autoGateOn(db, s),
      action: did ? { status: did.status, jobId: did.id } : null,
      ready: s.depends_on.every(d => own[d] === "passed") && !(briefs[s.id] && briefs[s.id].missing),
      brief: briefs[s.id] || null,
    };
    if (hasUnits(s)) units[s.id] = { ...((db.units || {})[s.id] || { units: [], unmatched: [], readAt: null }), states: unitStates(s, db), autoGate: autoGateOn(db, s), ...(s.watch ? { watch: watchView(db, s) } : {}) };
  }
  return NextResponse.json({
    project: { id: project.id, name: project.name, root: project.root },
    pipeline,
    status,
    units,
    workerSeen: workerLastSeen(),
  });
}
