// What an AI agent says about work it does outside the board. It is only news: it
// never changes a status, and a gate still judges what the agent made.
//   db.agents[stepId][unitId or ""] = { state, say, since, at }
export const AGENT_STATES = ["working", "done", "stopped"];
const QUIET = 30 * 60 * 1000;

export function hearAgent(db, stepId, unitId, { state = "working", say = "" }, now = Date.now()) {
  if (!AGENT_STATES.includes(state)) throw new Error(`unknown state "${state}": use ${AGENT_STATES.join(", ")}`);
  const text = String(say).replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 300);
  db.agents = db.agents || {};
  const mine = (db.agents[stepId] = db.agents[stepId] || {});
  const old = mine[unitId || ""];
  mine[unitId || ""] = { state, say: text, since: old && old.state === "working" ? old.since : now, at: now };
  return mine[unitId || ""];
}

export function forgetAgent(db, stepId, unitId) {
  if (db.agents && db.agents[stepId]) delete db.agents[stepId][unitId || ""];
}

export function agentOf(db, stepId, unitId = "") {
  const mine = (db.agents || {})[stepId] || {};
  return Object.hasOwn(mine, unitId || "") ? mine[unitId || ""] : null;
}

// An agent that crashed can't say so.
export const isQuiet = (agent, now = Date.now()) => agent.state === "working" && now - agent.at > QUIET;

// The part of a task that asks the agent to report. `board` is { origin, project }.
export function askToReport(board, stepId, unitId) {
  if (!board) return null;
  const url = `${board.origin}/api/agent?${new URLSearchParams({ project: board.project, step: stepId, ...(unitId ? { unit: unitId } : {}) })}`;
  return [
    "Tell the board how it goes, so that I can follow it there (on Linux or WSL the command is curl):",
    `curl.exe -s "${url}" -d "state=working" --data-urlencode "say=Looking at the pictures"`,
    "Send that when you start, and again when there is something new to say, in a few words of your own. End with state=done, or state=stopped if you could not finish or need me. If the board does not answer, go on without it.",
  ].join("\n");
}
