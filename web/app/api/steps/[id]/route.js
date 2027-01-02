import { NextResponse } from "next/server";
import { update } from "../../../../lib/store";
import { loadPipeline } from "../../../../lib/pipeline";
import { readBrief } from "../../../../lib/brief";
import { resetStep, signOff } from "../../../../lib/jobs";
import { projectFrom } from "../../../../lib/projects";

export const dynamic = "force-dynamic";

// PATCH {worker} — choose llm/human/auto for a step
// PATCH {autoGate: true|false} — whether a unit's gate runs by itself when it changed
// POST {action: "review_pass"|"review_fail"|"reset", note}
// params is a promise from Next 15 on, so it must be awaited before use. The
// old synchronous form does not throw — `params.id` is simply undefined, so
// writes land on db.steps["undefined"] and the real step is never touched.
export async function PATCH(req, { params }) {
  const { id } = await params;
  const project = projectFrom(req);
  const { worker, autoGate } = await req.json();
  if (autoGate !== undefined && typeof autoGate !== "boolean") return NextResponse.json({ error: "say autoGate: true or false" }, { status: 400 });
  if (autoGate !== undefined && !loadPipeline(project).steps.some(s => s.id === id)) return NextResponse.json({ error: "unknown step" }, { status: 400 });
  update(project, db => {
    db.steps[id] = Object.assign({}, db.steps[id], autoGate === undefined ? { worker } : { autoGate });
  });
  return NextResponse.json({ ok: true });
}

export async function POST(req, { params }) {
  const { id } = await params;
  const project = projectFrom(req);
  const { action, note = "" } = await req.json();
  const step = loadPipeline(project).steps.find(s => s.id === id);
  if (!step) return NextResponse.json({ error: "unknown step" }, { status: 400 });
  const brief = readBrief(project.root, step);
  if (action === "review_pass" && brief && brief.missing) {
    return NextResponse.json({ error: `${brief.name} is missing: ${brief.missing}` }, { status: 400 });
  }
  try {
    update(project, db => {
      if (action === "review_pass" || action === "review_fail") {
        signOff(db, project, step, { passed: action === "review_pass", note, briefVersion: brief && brief.version });
      }
      if (action === "reset") {
        db.steps[id] = { ...db.steps[id], status: "todo", note: null };
        resetStep(db, step);
      }
    });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
