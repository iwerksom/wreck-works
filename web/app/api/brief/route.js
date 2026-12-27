import { NextResponse } from "next/server";
import { loadPipeline } from "../../../lib/pipeline";
import { projectFrom } from "../../../lib/projects";
import { pastBriefs } from "../../../lib/brief";

export const dynamic = "force-dynamic";

// GET ?project=&step=         the earlier briefs and reports of a step, newest first
// GET ?project=&step=&file=   the text of one of them, and of no other file
export async function GET(req) {
  const ask = new URL(req.url).searchParams;
  try {
    const project = projectFrom(req);
    const step = loadPipeline(project).steps.find(s => s.id === ask.get("step"));
    if (!step) throw new Error("unknown step");
    const files = pastBriefs(project.root, step);
    if (!ask.get("file")) return NextResponse.json({ files: files.map(({ text, ...f }) => f) });
    const one = files.find(f => f.file === ask.get("file"));
    if (!one) throw new Error("no such file");
    return NextResponse.json({ text: one.text });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 404 });
  }
}
