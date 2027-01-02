// The programs a step needs, such as a local server that isn't always on. The
// game names them in pipeline.json, each with a command that says whether it
// answers (format in docs/PIPELINE-SCHEMA.md). Work that needs one waits for it.
//
// The worker runs the check, because only its machine can tell. What it found is
// kept in memory, like the worker's own presence: it is true now, and no history.
const KEY = Symbol.for("wreckworks.services");
const all = () => (globalThis[KEY] = globalThis[KEY] || new Map());

export const FRESH_MS = 15000;    // an answer counts this long
const ASK_MS = 30000;             // no answer after this: ask again
const TIMEOUT_S = 10;

const NAME = /^[A-Za-z0-9][\w-]*$/;
export const serviceState = (projectId, name) => all().get(`${projectId} ${name}`) || {};
const note = (projectId, name, what) => all().set(`${projectId} ${name}`, { ...serviceState(projectId, name), ...what });

// What one part of a step needs: the gate or an action. What the step itself needs counts for both.
export function demands(step, part) {
  const list = v => (v === undefined || v === null ? [] : [v].flat());
  const needs = [...new Set([...list(step.needs), ...list(part && part.needs)])];
  return { ...(needs.length ? { needs } : {}), ...(step.gpu || (part && part.gpu) ? { gpu: true } : {}) };
}

// Why a job can't start yet: { waitingFor } or { check }, a job that finds out.
// null when everything answers. Throws when pipeline.json doesn't describe one.
export function missingService(project, services, names = [], now = Date.now()) {
  let check = null;
  for (const name of names) {
    const s = Object.hasOwn(services, name) ? services[name] : null;
    if (!NAME.test(name) || !s || typeof s.check !== "string" || !s.check.trim()) throw new Error(`pipeline.json has no service "${name}" with a check`);
    const seen = serviceState(project.id, name);
    const current = now - (seen.at || 0) < FRESH_MS;
    if (current && !seen.up) return { waitingFor: { service: name, name: s.name || name, help: s.help || "" } };
    if (!current) check = check || name;
  }
  if (!check) return null;
  if (now - (serviceState(project.id, check).asked || 0) < ASK_MS) return { asked: true };
  note(project.id, check, { asked: now });
  const quoted = services[check].check.replaceAll("'", "'\\''");
  return { check: { id: `check-${check}`, projectId: project.id, cwd: project.root, stepId: `service ${check}`, kind: "check", cmd: `timeout ${TIMEOUT_S} bash -c '${quoted}'` } };
}

// What the worker found. Not a job in the history: it is asked again and again.
export const isCheck = id => String(id).startsWith("check-");
export function answer(projectId, id, { status, exitCode }, now = Date.now()) {
  if (status === "done" || status === "failed") note(projectId, String(id).slice("check-".length), { up: exitCode === 0, at: now, asked: 0 });
}
