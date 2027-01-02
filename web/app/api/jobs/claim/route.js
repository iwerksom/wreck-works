import { NextResponse } from "next/server";
import { readDb, update } from "../../../../lib/store";
import { listProjects, getProject } from "../../../../lib/projects";
import { claimJob, gpuUser } from "../../../../lib/jobs";
import { loadPipeline } from "../../../../lib/pipeline";
import { rerunGates } from "../../../../lib/rerun";
import { look } from "../../../../lib/watch";
import { markWorkerSeen } from "../../../../lib/presence";

export const dynamic = "force-dynamic";

// Gates whose inputs changed, and new files in the folders that a person has the
// board watch. It never stops a worker from getting its job.
function lookAround(db, project) {
  try {
    const { steps } = loadPipeline(project);
    rerunGates(db, project, steps);
    if (Object.values(db.watch || {}).some(w => w.on)) for (const step of steps) look(db, project, step);
  } catch (e) {
    // A game without a pipeline has nothing to look at, and the worker asks all the time.
    if (e.code !== "ENOENT") console.error(`[look around] ${project.id}: ${e.message}`);
  }
}

function servicesOf(project) {
  try {
    return loadPipeline(project).services || {};
  } catch {
    return {};
  }
}

// A worker claims the oldest queued job that can start. With no ?project= the worker
// serves every configured project, which is the point of a factory. With ?lane=gpu it
// gets only jobs that use the graphics card, and with ?lane=rest only the others.
export async function POST(req) {
  // Every poll is a heartbeat, including the ones that claim nothing —
  // an idle worker is still a live worker.
  markWorkerSeen();
  let scope, lane = null;
  try {
    const ask = new URL(req.url).searchParams;
    const id = ask.get("project");
    lane = ["gpu", "rest"].includes(ask.get("lane")) ? ask.get("lane") : null;
    scope = id ? [getProject(id)] : listProjects();
  } catch {
    scope = [];
  }
  for (const project of scope) {
    let claimed = null;
    update(project, db => { lookAround(db, project); claimed = claimJob(db, project, {
      lane,
      services: db.jobs.some(j => j.status === "queued" && j.needs) ? servicesOf(project) : {},
      // The card is shared by every game, also those that this worker doesn't serve.
      gpu: db.jobs.some(j => j.status === "queued" && j.gpu) ? gpuUser(listProjects().map(p => ({ project: p, db: p.id === project.id ? db : readDb(p) }))) : null,
    }); });
    if (claimed) return NextResponse.json({ job: claimed });
  }
  return NextResponse.json({ job: null });
}
