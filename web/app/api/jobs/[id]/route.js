import { NextResponse } from "next/server";
import { update, readDb } from "../../../../lib/store";
import { projectFrom, getProject } from "../../../../lib/projects";
import { autoGate, finishJob } from "../../../../lib/jobs";
import { loadPipeline } from "../../../../lib/pipeline";
import { answer, isCheck } from "../../../../lib/services";

export const dynamic = "force-dynamic";

// The worker posts back with ?project=<id> (it learns the id from the claimed
// job); without one we fall back to the active project.
function resolve(req, body) {
  if (body && body.projectId) {
    try { return getProject(body.projectId); } catch {}
  }
  return projectFrom(req);
}

// Never at the cost of the result that the worker just sent.
function gateChanged(db, project, job, changed) {
  if (!changed || !changed.length) return;
  try {
    autoGate(db, project, loadPipeline(project).steps.find(s => s.id === job.stepId) || {}, changed);
  } catch (e) {
    console.error(`[auto gate] ${project.id}: ${e.message}`);
  }
}

// params is a promise from Next 15 on, so it must be awaited before use. The
// old synchronous form does not throw — `params.id` is simply undefined, and
// Number(undefined) is NaN, so every lookup silently misses.
export async function GET(req, { params }) {
  const { id } = await params;
  const project = resolve(req, null);
  const db = readDb(project);
  const job = db.jobs.find(j => j.id === Number(id));
  return NextResponse.json({ job: job || null });
}

// worker posts progress/result: {log?, status?, exitCode?, output?, alive?, projectId?}
// output is the whole stdout, sent only for a job that lists units
export async function POST(req, { params }) {
  const { id } = await params;
  const body = await req.json();
  const project = resolve(req, body);
  if (isCheck(id)) {
    answer(project.id, id, body);
    return NextResponse.json({ job: null });
  }
  let out = null;
  update(project, db => {
    const job = db.jobs.find(j => j.id === Number(id));
    if (!job) return;
    if (body.alive) job.alive = Date.now();
    if (body.log) job.log = (job.log + body.log).slice(-100000);
    // A cancelled job may still be running on a worker; its result no longer counts.
    if (job.status === "cancelled") { out = job; return; }
    if (body.status === "done" || body.status === "failed") gateChanged(db, project, job, finishJob(db, job, body));
    else if (body.status) job.status = body.status;
    out = job;
  });
  return NextResponse.json({ job: out });
}
