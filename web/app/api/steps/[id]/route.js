import { NextResponse } from "next/server";
import { update } from "../../../../lib/store";
import { loadPipeline } from "../../../../lib/pipeline";
import { readBrief } from "../../../../lib/brief";
import { activeAction, resetStep, signOff } from "../../../../lib/jobs";
import { isSignedByPerson, writeSignoff } from "../../../../lib/signoff";
import { projectFrom } from "../../../../lib/projects";

export const dynamic = "force-dynamic";

// PATCH {worker} — choose llm/human/auto for a step
// PATCH {autoGate: true|false} — whether the gate, or that of a unit, runs by itself after a change
// POST {action: "review_pass"|"review_fail"|"reset", by, note}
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
  const { action, by, note = "" } = await req.json();
  const step = loadPipeline(project).steps.find(s => s.id === id);
  if (!step) return NextResponse.json({ error: "unknown step" }, { status: 400 });
  const brief = readBrief(project.root, step);
  if (action === "review_pass" && brief && brief.missing) {
    return NextResponse.json({ error: `${brief.name} is missing: ${brief.missing}` }, { status: 400 });
  }
  try {
    update(project, db => {
      if (action === "review_pass" || action === "review_fail") {
        if (!isSignedByPerson(step)) throw new Error("this step is not signed off by a person");
        const passed = action === "review_pass";
        if (passed && activeAction(db, step.id)) throw new Error("the game is still at work on this step; wait for it, then look again");
        const one = writeSignoff(project.root, step, { passed, by, note, brief: brief && brief.version });
        signOff(db, project, step, { passed, by: one.by, note: one.note, briefVersion: brief && brief.version, signed: true });
      }
      if (action === "reset") {
        db.steps[id] = { ...db.steps[id], status: "todo", note: null, signed: false, resetAt: Date.now() };
        resetStep(db, step);
      }
    });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
