# The Wreck Works

An LLM game factory. Every step of making a game is defined by its input
artifacts, its output artifacts, two recipes (one written for an LLM worker,
one for a human), and **a quality gate**. A step is done when its gate passes —
whoever or whatever did the work.

That last part is the whole idea. The deep lesson from building the pilot game
was that **the gates matter more than the workers**: the same validators that
caught LLM mistakes (format parser, map lint, parity test, calibration harness,
playtest squad) catch human mistakes identically. Once the gates are solid,
LLM-vs-manual stops being a trust decision and becomes a per-step convenience
choice.

The factory knows nothing about any particular game. It renders whatever a
project's `pipeline.json` says. A second game is a second `pipeline.json`.

- Pilot project: [Ghost in the Wreck](../ghost-in-the-wreck) — 19 steps, an
  embedded 2.9M-param transformer, shipped.
- Why the steps are the steps: [`docs/WHY-THESE-STEPS.md`](docs/WHY-THESE-STEPS.md)
  — the five rules the pilot's pipeline turns out to obey, and the condition
  that decides whether a new project needs each step.
- The design behind the pipeline: [`docs/FACTORY-PIPELINE.md`](docs/FACTORY-PIPELINE.md)
- Writing a `pipeline.json`: [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md)
- What building the pilot actually taught us: [`docs/AGENT-LEARNINGS.md`](docs/AGENT-LEARNINGS.md)
  — the playbook for the next one. Read this first if you are starting a game.
- Working from a laptop with no toolchain: [`docs/CLOUD-SANDBOX.md`](docs/CLOUD-SANDBOX.md)

## Layout

    web/        Next.js control panel: pipeline board, step pages, job queue
                API, LLM step runner (Vercel AI SDK + Anthropic)
    worker/     Job runner daemon. Executes gate commands in the project repo.
                node, python+torch, godot and playwright live HERE, not on Vercel.
    projects.json        which projects this factory builds (gitignored; local)
    projects.example.json  the committed template
    templates/  a real, complete pipeline.json to copy for a new game
    PLAN.md     what this is for: goal, limits, rules and decisions. The roadmap
                and its status are on the GitHub project
    docs/       pipeline design, schema reference, the build playbook, and
                per-toolchain setup notes

Run state is **not** stored here. Each project keeps its own at
`<project>/.factory/`, so the factory stays stateless and a project carries its
own history.

## Running it

Needs bash: the worker spawns `bash -lc` and gates are shell commands. WSL
Ubuntu or Linux, node 22+ — the `ai` and `@ai-sdk` packages declare
`engines.node >= 22`.

    git clone <this repo> ~/projects/wreck-works
    git clone <game repo>  ~/projects/ghost-in-the-wreck
    cd ~/projects/wreck-works
    cp projects.example.json projects.json     # roots are relative — siblings just work
    npm run setup

One terminal:

    npm run up         # panel on http://localhost:3100, plus the worker

Or separately, if you want to restart one without the other:

    npm run dev        # panel on http://localhost:3100
    npm run worker     # the hands

Then pick a step and:

- **RUN GATE** — enqueues the step's gate; the worker runs it in the *project*
  directory and streams the log back. Green dot = gate passed, blue square = the gate could not run.
- The last run has a **summary** on the left and the console on the right. When the gate did not pass, **COPY PROMPT** copies the
  task for your AI agent: see [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#what-the-board-reads-from-the-output).
- **Actions** — what the game itself can do for a step or a unit, such as importing a clip. The game describes them with a command and a
  JSON Schema, and the board draws the buttons and forms: see [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#actions). Only the gate
  can mark anything as passed.
- A step goes **out of date** when an input changed, or an action ran, after the last result: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#when-a-result-goes-out-of-date).
- A step can have **many units**, such as one per clip or level, each with its own gate
  result: see [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#a-step-with-units).
  A made unit plays on the board at the speed it has in the game. It starts paused; PLAY or Space starts and stops it.
- **COMPARE AND CHOOSE** — a new version waits: see it beside the one in the game, use it or not, or copy a prompt that says what is wrong.
- **Version** — pick an earlier version with its date and its own gate runs, and put it back: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#earlier-versions).
- An AI agent that got its task from the board can say there how it goes: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#when-an-ai-agent-works-on-it).
- **WATCH THIS FOLDER** — a new file in a step's inbox starts its import, and the board asks what an unknown file is: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#watching-a-folder).
- Work that needs a program that is off, or the graphics card while another job uses it, waits and says what for: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#what-a-step-needs-to-run).
- What something costs is shown before you start it: see [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#what-it-costs).
- **ACCEPT** — a person accepts known faults by name and with a reason, through the game's own gate.
- Every run is kept: pick an earlier one under the last run's log.
- A step such as a playtest can need a **brief**, and is blocked until the game has one: see
  [`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#a-step-that-needs-a-brief).
- **RUN LLM STEP** — streams a proposal from Claude. Needs `ANTHROPIC_API_KEY`
  in `web/.env.local`; model override via `FACTORY_MODEL`. Proposals are saved
  to `<project>/.factory/proposals/` and the step moves to *review* — a human
  applies the proposal, then runs the gate. The harness deliberately never
  writes game artifacts itself.
- **SIGN OFF** — for human-gated steps (concept, canon, art, and always audio),
  records who approved what, and when, in the game's own repo. It lapses when an approved file changes.

The worker serves every project in `projects.json` unless you pin one with
`FACTORY_PROJECT=<id>`. Each job carries the project root it must run in, so one
worker can drive several games.

Toolchain the worker machine needs for the pilot's gates: node 22+, python3 with
torch, `godot` on PATH, and Playwright (`cd ../ghost-in-the-wreck/test && npm install`).
Gates degrade individually — a missing tool fails only its own steps.

## Starting a game

Press **+ NEW GAME** in the panel. Answer what the game is and whether it has a
language model in it — embedded, a hosted API, or none — and the factory picks
the steps: each one is included only when the condition that justifies it holds.
The preview updates as you answer, and says which steps it is leaving out and
why.

Step *selection* is deterministic and needs no API key. **REFINE RECIPES WITH
CLAUDE** is optional and only rewrites the prose inside the steps already
chosen, so the recipes talk about your game instead of the pilot's.

Creating writes a sibling directory:

    ../<slug>/
      pipeline.json   the steps, with the `why` behind each one
      Makefile        `make gate-<id>` per automated gate, each failing until
                      you implement it — an unwritten gate has not passed
      README.md       the profile it was generated from, and the step list

and registers it in `projects.json`. The rules behind the choices are in
[`docs/WHY-THESE-STEPS.md`](docs/WHY-THESE-STEPS.md); the mapping itself is
`web/lib/catalogue.js`.

To bring in a game that already exists, add it to `projects.json` by hand and
put a `pipeline.json` at its root —
`templates/ghost-in-the-wreck.pipeline.json` is a complete one to copy.

## Deploying the panel

`web/` deploys as a normal Next.js app, with two consequences.

**The store assumes a persistent disk.** `web/lib/store.js` is four small
functions over JSON files; on Vercel, replace them with Vercel KV or Postgres.
They are the only storage touchpoint.

**The worker still runs on your machine** — it must, since it runs training,
Godot and Playwright. Point it at the deployment:

    HARNESS=https://your-app.vercel.app npm run worker

**List the deployment's hostname.** The panel answers only `localhost`, IP
addresses and the names in `FACTORY_ALLOWED_HOSTS`, so set
`FACTORY_ALLOWED_HOSTS=your-app.vercel.app` in the deployment's environment, or
every API request, the worker's included, gets a 403. This is DNS-rebinding
protection, not authentication; see `docs/CLOUD-SANDBOX.md`.

A deployed panel also cannot read project files for artifact previews or LLM
step inputs, or notice that an input changed; that path assumes the panel and the projects share a filesystem.
Run the panel locally while that matters. LLM steps themselves are fine
serverless — they are just API calls.

## Where this could go

Replace the proposal flow with spawning a Claude Code session per step
(multi-file edits, self-verification against the gate before it ever reports
back). The queue and status model already accommodate it: a job is a command, a
cwd, and an exit code.
