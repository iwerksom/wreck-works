import { NextResponse } from "next/server";
import { loadPipeline } from "../../../lib/pipeline";
import { update, readDb } from "../../../lib/store";
import { projectFrom } from "../../../lib/projects";
import { readBrief } from "../../../lib/brief";
import { hasUnits } from "../../../lib/units";
import { queueAccept, queueRun, queueStepGate, queueUnitGates, queueUnitList, runsOf } from "../../../lib/jobs";

export const dynamic = "force-dynamic";

const refuse = error => NextResponse.json({ error }, { status: 400 });

// GET                  the most recent jobs, with their logs
// GET ?step=&unit=     every gate run of one step or one unit, without logs
// GET ?step=&kind=run  every run of the step's tool
export async function GET(req) {
  const project = projectFrom(req);
  const db = readDb(project);
  const ask = new URL(req.url).searchParams;
  if (ask.get("step")) return NextResponse.json({ runs: runsOf(db, ask.get("step"), ask.get("unit"), ask.get("kind")) });
  return NextResponse.json({ jobs: db.jobs.slice(-100).reverse() });
}

// enqueue work:
//   {stepId, kind: "gate"}                         a step's gate
//   {stepId, kind: "run"}                          the step's tool, which makes and doesn't judge
//   {stepId, kind: "units"}                        read a step's units again
//   {stepId, kind: "gate", unitId}                 the gate for one unit
//   {stepId, kind: "gate", units: "due" | "all"}   the gate for many units
//   {stepId, kind: "accept", unitIds, by, why}     a person accepts the faults found
export async function POST(req) {
  const project = projectFrom(req);
  const { stepId, kind = "gate", unitId, units, unitIds, by, why } = await req.json();
  const step = loadPipeline(project).steps.find(s => s.id === stepId);
  if (!step) return refuse("unknown step");
  if (!["gate", "run", "units", "accept"].includes(kind)) return refuse(`unknown kind "${kind}"`);

  if (kind === "run") {
    if (!step.run || typeof step.run.cmd !== "string" || !step.run.cmd.trim()) return refuse("this step has no run.cmd");
    let job;
    try {
      update(project, db => { job = queueRun(db, project, step); });
    } catch (e) {
      return refuse(e.message);
    }
    return NextResponse.json({ job });
  }

  if (kind === "accept") {
    if (!hasUnits(step) || !step.gate.accept) return refuse("this step has no gate.accept");
    if (!Array.isArray(unitIds)) return refuse("say which units: unitIds");
    let jobs;
    try {
      update(project, db => { jobs = queueAccept(db, project, step, { unitIds, by, why }); });
    } catch (e) {
      return refuse(e.message);
    }
    return NextResponse.json({ jobs });
  }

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
  const brief = readBrief(project.root, step);
  if (brief && brief.missing) return refuse(`${brief.name} is missing: ${brief.missing}`);
  let job;
  update(project, db => { job = queueStepGate(db, project, step, brief && brief.version); });
  return NextResponse.json({ job });
}
