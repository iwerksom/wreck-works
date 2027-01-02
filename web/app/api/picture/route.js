import { NextResponse } from "next/server";
import { readDb } from "../../../lib/store";
import { projectFrom } from "../../../lib/projects";
import { fileOf, readPicture } from "../../../lib/picture";

export const dynamic = "force-dynamic";

// GET ?project=&step=&unit=             the picture of one unit, as the game listed it
// GET ?project=&step=&unit=&which=next  the one of the version that waits for a choice
// GET ?project=&step=&unit=&version=    the one of a version that the game kept
// GET ?project=&step=&unit=&sheet=      one of its `sheets`, by the name the game gave it
export async function GET(req) {
  const ask = new URL(req.url).searchParams;
  try {
    const project = projectFrom(req);
    const lists = readDb(project).units || {};
    const step = ask.get("step");
    const list = Object.hasOwn(lists, step) ? lists[step] : null;
    const unit = list && list.units.find(u => u.id === ask.get("unit"));
    if (!unit) throw new Error("no such unit");
    const { body, type } = readPicture(project.root, fileOf(unit, { which: ask.get("which"), sheet: ask.get("sheet"), version: ask.get("version") }));
    return new Response(body, {
      headers: { "content-type": type, "x-content-type-options": "nosniff", "cache-control": "no-store" },
    });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 404 });
  }
}
