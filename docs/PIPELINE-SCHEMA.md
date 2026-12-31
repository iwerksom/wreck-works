# pipeline.json — the contract between a project and the factory

The factory has no knowledge of any particular game. It renders whatever a
project's `pipeline.json` says. A new game is a new `pipeline.json`, not a new
harness.

## Top level

```jsonc
{
  "name": "...",              // shown in the panel
  "version": "1.0",
  "description": "...",
  "profile": { /* see below */ },  // optional; what the steps were chosen from
  "phases": ["World", "Content", "Model", "Game", "Release"],
  "steps": [ /* see below */ ]
}
```

`phases` is the column order on the board. Every step names one of them. A
project only lists the phases it actually uses: a game with no language model
has no Model column, and the board simply does not draw one.

### `profile` — the answers a pipeline was generated from

The panel's new-game flow writes this block. It is a record, not an instruction:
nothing re-reads it to decide anything, and editing it changes no steps. It is
there so that six months later you can see *why* this pipeline has the steps it
has.

```jsonc
"profile": {
  "architecture": "embedded",  // "none" | "embedded" | "api"
  "levels": true,              // spatial levels -> maps
  "narrative": true,           // fixed story beats -> story_data
  "economy": true,             // resources -> tuning, balance
  "sound": true,               // -> audio, whose gate is always human
  "voices": true,              // more than one voice -> canon
  "modelGatesPlay": true,      // model decides outcomes -> calibrate
  "modelWritesText": true      // model writes player-facing text -> sample_review
}
```

The mapping from these answers to steps lives in `web/lib/catalogue.js` and is
deterministic — no model is involved in choosing steps, only in writing the
recipe prose inside them.

## A step

```jsonc
{
  "id": "calibrate",              // unique, stable; used in URLs and state
  "phase": "Model",
  "name": "Calibrate thresholds",
  "why": "...",                   // the failure this step exists to prevent
  "inputs":  ["game/weights.js"], // project-relative; attached to LLM prompts
  "outputs": ["game/calibration.js"],
  "llm_recipe": "...",            // the prompt, when an LLM does this step
  "manual_recipe": "...",         // instructions, when a human does it
  "run": { "cmd": "python tools/calibrate.py" },  // optional: the tool that makes the outputs
  "gate": {
    "kind": "automated",          // "automated" | "review"
    "cmd": "node test/calibrate.js",
    "criteria": "Top-1 accuracy on fresh paraphrases >= 80%."
  },
  "depends_on": ["export"]
}
```

### Rules the harness relies on

- **`why` is the step's justification, and the panel shows it** as *why this step
  exists*. Write the failure it prevents, not what it does — the name already
  says what it does. A step whose `why` you cannot write is a step that has not
  earned its place; see [`WHY-THESE-STEPS.md`](WHY-THESE-STEPS.md) for the five
  rules the pilot's own steps turn out to obey.

- **`gate.cmd` runs with `cwd` = the project root**, under `bash -lc`, on the
  worker machine. Write it exactly as you would type it there. A meaningful
  exit code is the whole contract; see [Exit codes](#exit-codes).
- **`gate.kind: "review"` means `cmd` must be `null`.** The panel shows sign-off
  buttons instead of a run button and records who approved and why.
- **Some gates must stay human.** Audio is the canonical case: the first
  synthesised soundscape shipped fatiguing static precisely because no ear ever
  gated it. Encode that as a review gate, not as a TODO.
- `inputs` entries containing `*` are listed to the LLM by name only, not read.
- `depends_on` drives the *blocked* state; it does not stop you running a gate.

### A tool to run

`run.cmd` starts the tool that makes the step's work. The tool and the gate are two commands, because what makes something doesn't judge it.

- RUN TOOL on the step queues it. It runs like a gate: in the project's folder, on the worker, with its own log and history.
- **A run never marks the step as passed.** Its exit code only says whether the tool finished, by the same [exit codes](#exit-codes).
- Starting it puts an earlier result **out of date**, also when the tool then fails, because the work may have changed. Run the gate again.
- While it runs, the step can't be signed off as passed. A gate that is queued meanwhile waits for it.
- In a [step with units](#a-step-with-units) it is one command for the whole step. The list is read again afterwards, and only the units
  whose `version` changed go out of date.

### When a result goes out of date

A result belongs to the `inputs` it was given for. The board remembers what they looked like when the gate started, or when a person signed
off. If one of them changes, a passed or failed step shows as **out of date** and names it, and steps that wait for it are blocked again.
Running the gate again, or signing off again, clears it. So does putting the old file back, because the contents are compared, not the dates.

- An input is a file, a name with `*` in it, or a folder. `*` stands for part of one name, and a folder means the files directly in it.
- An input that matches no file in the game's folder, such as `"built game"`, can't be followed. It never puts the step out of date.
- An added input counts as a change: the result was given without looking at it.
- `outputs` are not compared.
- In a step with units, each unit's `version` decides instead. Let it cover everything the gate's answer depends on.
- A result from before the board remembered inputs stays as it is until the next one.
- The panel reads the files, so it has to be on the same machine as the game.

### Exit codes

| Exit code | The board shows | What it means |
|---|---|---|
| 0 | passed | Checked, and good |
| 1, or any other | failed | Checked, and something is wrong with the game |
| 2 | could not run | Nothing could be checked, for example because the project is open in the editor or there is nothing to judge yet |
| 126, 127 | could not run | The shell could not start the command |

"Could not run" is not a pass: steps that depend on it stay blocked. Say why in the output, because the log is what the operator reads.

**Under `make`, 2 means failed.** `make` exits with 2 whatever its recipe exited with, so a gate that needs to say "could not run" has to
be called directly. Check the other tools you call too: some use 2 for a real failure.

## A step that needs a brief

A person can't run a playtest without knowing what it is about. Such a step names a file with that information:

```jsonc
"brief": {
  "name": "Playtest data",                          // what the board calls it
  "file": "docs/playtests/NEXT.md",                 // Markdown, in the game's folder
  "needs": ["About this playtest", "What to test"], // headings that must have something under them
  "past": { "name": "Previous playtests", "files": "docs/playtests/*.md" }   // optional: the earlier plans and reports
}
```

- The board shows the text on the step.
- Without the file, or with nothing under one of the headings, the step is **blocked**, the board says what is missing, and the step can't
  be signed off as passed or have its gate run.
- A result belongs to the text it was given for. Another text makes the step due again, so the next playtest starts with writing its brief.
  Removing the file after a sign-off changes nothing.
- `past` lists the earlier files on the step, to open and read. One `*` in the file name; newest first by name, so start the names with a
  date. After a playtest, rename its brief to its date to keep it, and write a new one for the next.

## A step with units

Making a game is a production line: the same step is repeated for every clip, map or level. Such a step names a command that
lists its **units**, and each unit gets a status of its own.

```jsonc
{
  "id": "clips",
  "units": "python.exe Art/tools/clips.py state",   // prints the list below, and changes nothing
  "group_by": "character",                          // optional: the label to put headings on the board by
  "gate": {
    "kind": "automated",
    "cmd": "python.exe gates/clip.py",              // all of them, for the terminal; the board doesn't run it
    "unit_cmd": "python.exe gates/clip.py {character} {move}",
    "criteria": "..."
  }
}
```

The command prints this, in UTF-8, on stdout. Warnings belong on stderr.

```json
{
  "format": 1,
  "units": [
    {
      "id": "lee/walk",
      "title": "Lee: walk",
      "labels": { "character": "lee", "move": "walk" },
      "status": "made",
      "message": "",
      "version": "45bb0d01115426f0",
      "view": {
        "kind": "sheet",
        "file": "Endbringers/Assets/Characters/Lee/Sheets/lee_walk.png",
        "cell": [190, 348], "columns": 18, "frames": 18,
        "fps": 19.2, "loop": true, "marks": { "hit": [] }
      }
    },
    {
      "id": "tivoliguard/walk",
      "title": "Tivoli Guard: walk",
      "labels": { "character": "tivoliguard", "move": "walk", "country": "denmark", "stage": "Tivoli" },
      "status": "missing",
      "message": "No clip yet"
    }
  ],
  "unmatched": [
    { "file": "Art/krea/inbox/new_clip.mp4", "message": "Can't tell who or which move this is" }
  ]
}
```

- **`id`** stays the same for as long as the unit exists. Gate results are stored under it.
- **`status`** says what exists, never whether it is good: `missing` (nothing yet), `waiting` (a source file, but no result) or `made`
  (the gate can run). A newer source file for a made unit is mentioned in `message`.
- **`version`** is needed when the unit is `made`: a hash of what the gate judges. It covers nothing else, so after a change to the gate
  or its settings, press RUN GATE at the top of the step.
- **`view`** says how to show a made unit. The board knows one `kind`, `sheet`: a PNG or WebP of equal cells, read left to right and then
  down. `cell` is the width and height of one, `fps` is the speed in the game, `marks` are named lists of frames counted from 0, and
  `file` is relative to the game's folder, with forward slashes. The board shows no file from outside that folder.
- **`labels`** group the units and fill in `unit_cmd`. A value that is filled in may hold only letters, digits, `_` and `-`, and may not
  start with `-`; otherwise nothing is run.
- **`unmatched`** lists files that belong to no unit, so they aren't overlooked.
- **Unknown fields** are ignored, so the format can grow.

What the board makes of it:

- Opening the step reads the list again. It is also read before and after gates run, so a file that is replaced meanwhile shows as
  out of date, not as passed.
- Opening a made unit plays its sheet at the speed it has in the game. It can be paused and stepped through frame by frame, and its marks
  are shown. A move that doesn't loop rests on its last frame before it starts again.
- A result counts only for the version it was given. Another version makes the unit **out of date**.
- The step passes when every made unit has passed. Missing and waiting units are counted, but hold nothing up.
- A unit whose gate could not run is due again, and RUN GATE ON NEW OR CHANGED includes it.
- If the list can't be read, the step fails and says why.

### Accepting a known fault

A person may decide that a fault is good enough. If the game's gate can record that, `gate.accept` puts it on the board:

```jsonc
"accept": {
  "cmd": "python.exe gates/clip.py {character} {move} --accept {rule} --by={by} --why={why}",
  "rules": ["top", "side"]      // the faults that may be accepted
}
```

- The gate prints each fault on a line of its own, `rule: what is wrong`. The board offers the rules listed here that it finds in the
  unit's last run.
- The command runs once for each fault, records it, and judges the unit again. The exit code of the last one is the result, so a fault that
  wasn't accepted still fails.
- `{by}` and `{why}` are what the person typed. They are filled in between quotes, so don't add your own.
- The gate should tie the acceptance to the exact file. The board doesn't run it if the file was replaced in the meantime.
- What the command writes is in the game's repo, and is committed there.

### Keep gates and local commands identical

A project should expose each gate as `make gate-<id>` running the byte-identical
command. Then a green local run and a green dot in the panel mean the same
thing, and a gate can never quietly drift from what developers actually run.

## Wiring a project up

Add it to `projects.json` at the factory root:

```json
{
  "active": "ghost-in-the-wreck",
  "projects": [
    { "id": "ghost-in-the-wreck", "name": "Ghost in the Wreck", "root": "../ghost-in-the-wreck" }
  ]
}
```

`root` may be relative (resolved against `projects.json`) or absolute. Relative
is better: it survives moving the whole tree between machines, or from Windows
into WSL.

Run state for each project is written to `<root>/.factory/db.json` and
`<root>/.factory/proposals/`. It lives with the project on purpose — the
factory stays stateless and a project carries its own history.
