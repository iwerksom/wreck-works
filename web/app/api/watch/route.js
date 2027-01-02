import { NextResponse } from "next/server";
import { readJson } from "../../../lib/http";
import { loadPipeline } from "../../../lib/pipeline";
import { projectFrom } from "../../../lib/projects";
import { update } from "../../../lib/store";
import { switchWatch } from "../../../lib/watch";

export const dynamic = "force-dynamic";

// { stepId, on }: a person switches the watch of a step's folder on or off.
export async function POST(req) {
  try {
    const { stepId, on } = await readJson(req);
    const project = projectFrom(req);
    const step = loadPipeline(project).steps.find(s => s.id === stepId);
    if (!step) throw new Error("unknown step");
    if (typeof on !== "boolean") throw new Error("say on: true or false");
    update(project, db => { switchWatch(db, project, step, on); });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: e.status || 400 });
  }
}
