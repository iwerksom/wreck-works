"use client";
import { isQuiet } from "../lib/agents";
import { when } from "../lib/versions";

const WORDS = { working: "An AI agent is working on this", done: "An AI agent is done", stopped: "An AI agent stopped" };

// What an AI agent last said about a step or a unit.
export default function AgentNews({ agent, step, unit = null, q, refresh }) {
  if (!agent) return null;
  async function dismiss() {
    await fetch(`/api/agent${q}&${new URLSearchParams({ step: step.id, ...(unit ? { unit: unit.id } : {}) })}`, { method: "DELETE" }).catch(() => {});
    refresh();
  }
  return (
    <div className="sect agentnews" role="status">
      <span className={"dot " + (agent.state === "working" ? (isQuiet(agent) ? "norun" : "running") : agent.state === "done" ? "done" : "failed")} />
      <div>
        <p><b>{WORDS[agent.state]}</b>{agent.say ? `: ${agent.say}` : ""}</p>
        <p>{agent.state === "working" ? `Since ${when(agent.since)}. ${isQuiet(agent) ? "Nothing heard since" : "Last heard"} ${when(agent.at)}` : when(agent.at)}</p>
      </div>
      <button className="link" onClick={dismiss}>Dismiss</button>
    </div>
  );
}
