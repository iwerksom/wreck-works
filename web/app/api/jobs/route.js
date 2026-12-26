import { NextResponse } from "next/server";
import { loadPipeline } from "../../../lib/pipeline";
import { update, readDb } from "../../../lib/store";
import { projectFrom } from "../../../lib/projects";
import { hasUnits } from "../../../lib/units";
import { queueStepGate, queueUnitGates, queueUnitList } from "../../../lib/jobs";

export const dynamic = "force-dynamic";

const refuse = error => NextResponse.json({ error }, { status: 400 });

export async function GET(req) {
  const project = projectFrom(req);
  const db = readDb(project);
  return NextResponse.json({ jobs: db.jobs.slice(-100).reverse() });
}

// enqueue work:
//   {stepId, kind: "gate"}                         a step's gate
//   {stepId, kind: "units"}                        read a step's units again
//   {stepId, kind: "gate", unitId}                 the gate for one unit
//   {stepId, kind: "gate", units: "due" | "all"}   the gate for many units
export async function POST(req) {
  const project = projectFrom(req);
  const { stepId, kind = "gate", unitId, units } = await req.json();
  const step = loadPipeline(project).steps.find(s => s.id === stepId);
  if (!step) return refuse("unknown step");
  if (!["gate", "units"].includes(kind)) return refuse(`unknown kind "${kind}"`);

  if (kind === "units" || hasUnits(step)) {
    if (!hasUnits(step)) return refuse("this step has no units");
    if (kind === "gate" && !(step.gate && step.gate.unit_cmd)) return refuse("this step has no gate.unit_cmd");
    if (kind === "gate" && !unitId && !["due", "all"].includes(units)) return refuse("say which units: unitId, or units: due or all");
    let jobs;
    try {
      update(project, db => {
        jobs = kind === "units" ? [queueUnitList(db, project, step)] : queueUnitGates(db, project, step, { unitId, units });
      });
    } catch (e) {
      return refuse(e.message);
    }
    return NextResponse.json({ jobs });
  }

  if (!step.gate || !step.gate.cmd) return refuse("this step's gate is a human review; use the review buttons");
  let job;
  update(project, db => { job = queueStepGate(db, project, step); });
  return NextResponse.json({ job });
}
