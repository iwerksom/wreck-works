import { NextResponse } from "next/server";
import { update } from "../../../../lib/store";
import { listProjects, getProject } from "../../../../lib/projects";
import { claimJob } from "../../../../lib/jobs";
import { loadPipeline } from "../../../../lib/pipeline";
import { look } from "../../../../lib/watch";
import { markWorkerSeen } from "../../../../lib/presence";

export const dynamic = "force-dynamic";

// New files in the folders that a person has the board watch. It never stops a worker from getting its job.
function lookAround(db, project) {
  if (!Object.values(db.watch || {}).some(w => w.on)) return;
  try {
    for (const step of loadPipeline(project).steps) look(db, project, step);
  } catch (e) {
    console.error(`[watch] ${project.id}: ${e.message}`);
  }
}

// A worker claims the oldest queued job. With no ?project= the worker serves
// every configured project, which is the point of a factory.
export async function POST(req) {
  // Every poll is a heartbeat, including the ones that claim nothing —
  // an idle worker is still a live worker.
  markWorkerSeen();
  let scope;
  try {
    const id = new URL(req.url).searchParams.get("project");
    scope = id ? [getProject(id)] : listProjects();
  } catch {
    scope = [];
  }
  for (const project of scope) {
    let claimed = null;
    update(project, db => { lookAround(db, project); claimed = claimJob(db, project); });
    if (claimed) return NextResponse.json({ job: claimed });
  }
  return NextResponse.json({ job: null });
}
