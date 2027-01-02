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
  "services": { /* optional: programs that steps need, see "What a step needs to run" */ },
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
  "actions": [ /* optional: what the game can do here, see below */ ],
  "agent_rules": ["..."],         // optional: what an AI agent has to know here, see below
  "needs": ["comfyui"],           // optional: services its gate and actions wait for, see below
  "gpu": true,                    // optional: its gate and actions use the graphics card, see below
  "cost": "about a day",          // optional: what doing it costs, see below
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
  buttons instead of a run button and records [who approved what, and when](#sign-offs).
- **Some gates must stay human.** Audio is the canonical case: the first
  synthesised soundscape shipped fatiguing static precisely because no ear ever
  gated it. Encode that as a review gate, not as a TODO.
- `inputs` entries containing `*` are listed to the LLM by name only, not read.
- `depends_on` drives the *blocked* state; it does not stop you running a gate.

### Actions

An action is something the game can do when a person asks: make a sheet, import a clip, put an earlier version back. The game gives the
command, and the board draws the button, the form and the log. So a game's tool needs no page of its own.

```jsonc
"actions": [
  {
    "id": "import",
    "title": "Bring in the clip",                          // the button
    "help": "Cuts it out and puts it in the game.",        // optional: shown with the button
    "cmd": "python tools/import.py {character} {move}"     // labels are filled in, as in unit_cmd
  },
  {
    "id": "speed",
    "title": "Change the speed",
    "cmd": "python tools/speed.py {character} {move}",
    "input": {                                             // optional: a JSON Schema (draft 7) for what it needs to know
      "type": "object",
      "required": ["fps"],
      "properties": { "fps": { "title": "Frames a second", "enum": [12, 24] } }
    },
    "ui": { "fps": { "ui:widget": "radio" } }              // optional: how to draw it
  }
]
```

- **An action never marks anything as passed.** Only the gate does. On a step without units, starting one puts an earlier result **out of
  date**, also when it then fails, because the work may have changed. A unit goes out of date by its `version`.
- **`input` becomes a form.** The board checks what was filled in against the schema, and gives it to the command as JSON on stdin. It never
  gets into the shell command. An action without `input` starts at once and gets `{}`.
- **`ui`** is a [`uiSchema`](https://rjsf-team.github.io/react-jsonschema-form/docs/api-reference/uiSchema) of react-jsonschema-form. JSON
  Schema describes data; `ui` names the widget for what a plain field can't do. A widget is part of the board, and is named after what it
  does, never after a game. There is one so far, [`frames`](#picking-frames). The text on the form's button is
  `"ui:submitButtonOptions": { "submitText": "Save in the game" }`; without it, it is the action's title.
- **`how`** is optional: what a person does before and after pressing the button, such as making a clip elsewhere and saving it in the inbox. It
  is a text, or a list of them, one for each step. It is folded up under the button, after `help`, and so it is there only when the button is. When the action
  worked and its button is gone, the steps stay for a day in the unit's "Action log", as "What is left to do". So put what comes after the
  press in the same list.
- **`place`** is optional, and says where a unit's button goes. `"fix"` is for an action that mends a fault, such as a repair or a new take:
  its button is under the gate, in "What to do". When the unit failed, that comes before the prompt for an AI agent. `"view"` is the same as leaving it out: beside the
  picture. Leave it out for a choice between two versions, which is in the comparison, and for putting an earlier one back.
- It runs like a gate: in the project's folder, on the worker, with its own log and history. The [exit codes](#exit-codes) mean the same, and
  **3 means that a person has to choose first**. Then offer the choices as actions.
- While one is queued or running, the step can't be signed off as passed. A gate that is queued meanwhile waits for it.
- In a [step with units](#a-step-with-units) an action is for one unit, and is there only when the list
  [offers it](#what-can-be-done-with-a-unit). With `"for": "step"` it is one command for the whole step.

### What a step needs to run

Some work needs a program that isn't always on, such as a local ComfyUI. Name it once, with a command that says whether it answers:

```jsonc
"services": {
  "comfyui": {
    "name": "ComfyUI",                                                      // what the board calls it
    "check": "curl.exe -sf -m 3 -o NUL http://127.0.0.1:8188/system_stats", // ends with 0 when it answers
    "help": "Start it on the desktop."                                      // optional: what to do when it doesn't
  }
}
```

Then put `"needs": ["comfyui"]` on an action or on `gate`, or on the step for both. Put it only where it is used: a gate that can judge without
ComfyUI shouldn't wait for it.

- While a service doesn't answer, the work stays in the queue and the step says what it is **waiting for**. Other work passes it. It starts
  by itself when the service answers, or a person stops the wait.
- The worker runs `check` in the project's folder, only when something needs it, and at most every 15 seconds. It gets 10 seconds to answer.
- An action on a unit that waited reads the list again first. If the game no longer offers it, nothing is done.
- A name that isn't in `services` makes the gate or action end as "could not run".

**`"gpu": true`**, in the same places, is for work that uses the graphics card. One such job runs at a time, across every game on the board,
and the others wait for it in the same way. Everything else carries on meanwhile, except in the same step, where jobs keep their order. The
board knows only the jobs that it started itself: something you train in a terminal doesn't hold them back.

### What it costs

`cost` is a text, or an amount that the board can add up:

```jsonc
"cost": { "amount": 300, "unit": "Krea units", "note": "Without retries." }    // or "about 300 Krea units"
```

- On an **action** it is what pressing the button spends. It is on the button itself. An action that costs something can't be started by
  [watching a folder](#watching-a-folder).
- On a **unit** in the list it is what making that one costs, also when that is done elsewhere. The board shows it with the unit, and adds up
  those that are `missing`.
- On a **step** it is shown under "About this step".
- The board spends nothing and keeps no account: it only says what the game told it.

### When a result goes out of date

A result belongs to the `inputs` it was given for. The board remembers what they looked like when the gate started, or when a person signed
off. If one of them changes, a passed or failed step shows as **out of date** and names it, and steps that wait for it are blocked again.
Running the gate again, or signing off again, clears it. So does putting the old file back, because the contents are compared, not the dates.

- An input is a file, a name with `*` in it, or a folder. `*` stands for part of one name, and a folder means the files directly in it.
- An input that matches no file in the game's folder, such as `"built game"`, can't be followed. It never puts the step out of date.
- An added input counts as a change: the result was given without looking at it.
- **The gate then runs again by itself**, once the inputs have been still for ten seconds. The same happens after an action for the whole
  step. So a gate should be safe to run at any time. A person can switch it off per step, under SETTINGS. It is off from the start for a gate
  that took over a minute last time. It doesn't start for a change that the gate itself made, while an agent or an action is at work on the
  step, or more than ten times in an hour. A sign-off is never given by itself.
- `outputs` are not compared, except for a [sign-off](#sign-offs).
- In a step with units, each unit's `version` decides instead. Let it cover everything the gate's answer depends on.
- A result from before the board remembered inputs stays as it is until the next one.
- The panel reads the files, so it has to be on the same machine as the game.

### Sign-offs

When a person signs a review step off, or turns it down, the board asks for a name and what was checked, and writes it in the game's folder:

```jsonc
// signoffs/story_signoff.json: every sign-off of that step, the last one counts
[{ "by": "Ann", "at": "2027-01-02T16:03:21.476Z", "passed": true, "note": "Read all three", "files": { "docs/SCENE-1.md": "9f2c11d07a3e4b5c" } }]
```

- **Commit it in the game's repo.** Then the sign-off counts on every machine, and git keeps its history. On a branch without it, the step
  isn't signed off.
- **It lapses when an approved file changes**: the step is out of date until someone signs it off again. Putting the old file back brings the
  sign-off back.
- The approved files are the step's `inputs` and `outputs`, written [in the same way](#when-a-result-goes-out-of-date). When those don't say it
  well, `"approves": ["docs/SCENE-1.md", "art/heroes/*.png"]` on `gate` replaces them. Leave out files that are written after the sign-off.
- The contents are compared byte for byte, so a machine that checks text out with other line endings sees another file.
- A sign-off from before they were kept in the repo still counts on the board where it was given.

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

### What the board reads from the output

On a step without units, the board shows a summary of the gate's last run to the left of its console: what failed, what to do, and
**COPY PROMPT**, which copies the task for an AI agent. It reads this from the output:

```
ok   lfs
FAIL deeds: 3
  promenade.yarn:16: no deed called 'ep01_asked' in data/deeds
4550 tracked files checked.
```

- `ok` or `FAIL` starts the line, then the check's name. A number after a colon is how many faults there are. Text after two spaces is ignored.
- Indented lines under a `FAIL` are its faults, one a line.
- Other lines are notes. The last one opens the summary, so end with what was checked.
- The exit code still decides. Output in another form works too: the summary then points at the console, and the prompt gets its last lines.

`gate.fixes` is optional, and says what to do per check. Without it the summary shows the step's `manual_recipe` and `why`.

A unit that failed gets a "What to do" under its gate. What the game suggests comes first: the unit's `message`, so let it say what the next
step is, `gate.fixes` by the `rule` of the fault, such as `still`, and the [actions](#actions) with `"place": "fix"`. Below that, COPY PROMPT
asks an AI agent instead. When the game suggests no action, the board says so, and has a prompt for an agent to add one to the game. The step's
`manual_recipe` is not shown there, because it may name buttons that the unit doesn't have: put what belongs to one button in its `how`.

```jsonc
"gate": {
  "fixes": { "deeds": "Add the deed to data/deeds, or correct its name in the script." }
}
```

### When an AI agent works on it

The prompts that the board copies ask the agent to say how it goes. It is one request, for a step or for one unit:

```bash
curl -s "http://localhost:3100/api/agent?project=the-margin&step=walks&unit=lee%2Fwalk" -d "state=working" --data-urlencode "say=Cutting out the shoes"
```

- `state` is `working`, `done` or `stopped`. After `done` and `stopped` the board reads the list of units again, so a new version shows.
- It is news and nothing more: it never changes a status, and only the gate says whether the work is good.
- After 30 minutes without a word the board says that nothing was heard. A person can dismiss the message.

What every game needs is in the prompts already: look at the work first, leave the gate alone, never accept a fault, and ask before spending
money. What only this game knows goes in the step's `agent_rules`, a text or a list of them:

```jsonc
"agent_rules": [
  "Judge a move at game speed, not only frame by frame.",
  "The clips are not in git. A test copy must include them."
]
```

- They are added to the end of every prompt that the board copies for that step. They add to the rest, and never replace it.
- Use them for what names a file, a tool or a kind of fault. What holds for the whole project belongs in its own instructions for agents, such
  as `CLAUDE.md`.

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
- **`view`** says how to show a made unit. The board knows one `kind`, `sheet`: a PNG, WebP or JPEG of equal cells, read left to right and then
  down. `cell` is the width and height of one, `fps` is the speed in the game, `marks` are named lists of frames counted from 0, and
  `file` is relative to the game's folder, with forward slashes. The board shows no file from outside that folder.
- **`labels`** group the units and fill in `unit_cmd`. A value that is filled in may hold only letters, digits, `_` and `-`, and may not
  start with `-`; otherwise nothing is run.
- **`unmatched`** lists files that belong to no unit, so they aren't overlooked. The board can [ask what they are](#watching-a-folder).
- **`cost`** is what making this one costs. See [what it costs](#what-it-costs).
- **`source`** is the file that waits to be worked on for this unit, such as the newest clip in the inbox. It is what
  [watching a folder](#watching-a-folder) goes by. Like every path here, it is relative to the game's folder, with forward slashes.
- **Unknown fields** are ignored, so the format can grow.

What the board makes of it:

- Opening the step reads the list again. It is also read before and after gates run, so a file that is replaced meanwhile shows as
  out of date, not as passed.
- Opening a made unit plays its sheet at the speed it has in the game. It can be paused and stepped through frame by frame, and its marks
  are shown. A move that doesn't loop rests on its last frame before it starts again.
- A result counts only for the version it was given. Another version makes the unit **out of date**.
- It also counts only for the gate that gave it. The board follows the files that `gate.unit_cmd` names, such as `gates/clip.py`. Name what
  those use in `"files": ["tools/clips/*.py"]` in the `gate`, written like [`inputs`](#when-a-result-goes-out-of-date). When one changes,
  every unit is out of date, and their gates run again by themselves if that took no more than a minute in all the last time.
- The step passes when every made unit has passed. Missing and waiting units are counted, but hold nothing up.
- A unit whose gate could not run is due again, and RUN GATE ON NEW OR CHANGED includes it.
- If the list can't be read, the step fails and says why.

### What can be done with a unit

The list says for each unit which of the step's [actions](#actions) make sense now. A unit without `actions` offers none.

```json
{
  "id": "lee/walk", "status": "made", "version": "45bb0d01115426f0",
  "actions": ["use", "keep_old", "speed"],
  "values": { "speed": { "fps": 12 } },
  "next": {
    "version": "9f2c11d07a3e",
    "title": "lee_walk_v3.mp4",
    "message": "Not in the game yet",
    "view": { "kind": "sheet", "file": "work/tiles.jpg", "cell": [240, 134], "columns": 10, "frames": 3, "order": [12, 14, 16], "fps": 12, "loop": true }
  }
}
```

- **`values`** fills in an action's form with how things are now, by the action's id. Without it, the schema's defaults count.
- **`next`** is a version that waits for a person's choice. It needs a `version` of its own. The page switches between it and the one in the
  game, and **COMPARE AND CHOOSE** opens a window with the two side by side and the unit's actions. With the same `frames`, `fps` and
  `loop`, one set of controls moves both. `title` is its heading, and `message` a short note beside it.
- In that window an action called **`keep_old`** has its button under the version in the game, and one called **`use`** under the new one. A
  click on the picture does the same as its button. Both need to be without `input`; other actions are below the pictures. The window stays
  open after a choice, says how it went, and closes with CLOSE or Esc.
- In that window a person can also say what is wrong with the new version. **COPY PROMPT** puts those words in a task for an AI agent, with
  both sheets and the last action's command and output. To try again on the board itself, offer an action with an [`input`](#actions).
- **`versions`** and **`at`** give a person more than one version to go back to. See [earlier versions](#earlier-versions).
- The list is read again before an action starts. If the unit no longer offers it, or `next` has another version than the one on screen,
  nothing is done.
- **`sheets`** are pictures that an action's form works on, by name. See [picking frames](#picking-frames).
- **`order`** in a `view` names the cells to play, counted from 0, when the sheet holds more than the move, such as every frame of a clip.
  `frames` is then the length of `order`.

### Earlier versions

A game that keeps the versions it had lists them, newest first, without the one in the game:

```json
{
  "id": "lee/walk", "status": "made", "version": "45bb0d01115426f0", "at": "2026-12-31T16:23:00Z",
  "versions": [
    { "version": "75869c3904e20264", "title": "Before the repair", "at": "2026-12-08T10:15:00Z", "view": { "kind": "sheet", "file": "work/old.jpg", "cell": [240, 134], "columns": 10, "frames": 3, "fps": 12 } }
  ]
}
```

- The page then has a **Version** list with the date and gate result of each. The gate beside it shows the runs that judged the version you pick.
- **`version` has to be the same as when that version was in the game.** That is how the board finds its gate runs. Putting it back brings its
  result back as well, without running the gate again.
- **`at`** is when the version was made or put in the game, as an ISO date with a time zone. It is optional, also on the unit and on `next`.
- To put one back, give the step an action with `"for": "version"`. The board offers it for every version in the list, so it needs no place in
  the unit's `actions`. `{version}` in its `cmd` is the version that was picked:
  `{ "id": "restore", "title": "Put this version back", "for": "version", "cmd": "python tools/clips.py restore {character} {move} {version}" }`.
  Keep the version that was in the game, so that it is in the list afterwards.

### When a unit changed

When the list shows that a unit is new or has another `version`, the board runs its `gate.unit_cmd` by itself. So a gate should be safe to run
at any time: quick, without changing the game, and without costing money. A person can switch it off for a step, under SETTINGS. It doesn't start the first
time a list is read, for a version that has its result already, or when more than ten units changed at once.

### Watching a folder

A step with units can start work by itself when a file is saved in a folder:

```jsonc
"watch": {
  "folder": "Art/inbox",            // in the game's folder; the folders in it count as well
  "files": ["*.mp4", "*.mov"],      // optional: which files; without it, all of them
  "action": "import"                // the action to start; it is for one unit, and has no `input`
}
```

- **A person switches it on**, on the step. Files that are in the folder at that moment are left alone. It stays on when the panel restarts.
  It needs a running worker, and the panel has to be on the same machine as the game.
- **A new file starts the action once.** The board reads the list of units, finds the unit that has the file as its `source`, and starts the
  action if the unit offers it. If it doesn't yet, the board waits until it does. A file that is replaced counts as new.
- **A half-copied file doesn't start.** The file has to open, be the same size and age for 6 seconds, and then read the same twice. Size alone
  says nothing: Windows gives a file its full size before it is filled. A program that shares a file while it writes and stops for longer
  than about 10 seconds can still fool it, so the action should refuse a file it can't read.
- Names that start with `_` or `.` are ignored, files and folders both.
- An action that fails is not tried again by itself. Its button is still there.

When the game can't tell what a file is, it lists the file under `unmatched`. The board then asks, if the step has an action with `"for": "file"`:

```json
{ "id": "assign", "title": "That is it", "for": "file", "cmd": "python tools/clips.py assign {character} {move} --file={file}" }
```

The person picks a unit. Its labels are filled in as usual, and `{file}` is the path from `unmatched`, in quotes, so don't add any. The command
only has to remember the answer: the next list then has the file as that unit's `source`, and the watch goes on from there.

### Picking frames

The `frames` widget shows every frame of a clip as a tile. You click frames in or out, take a range, put marks on them, and see the result
play at its speed in the game. Frames, marks, speed and loop change what you see together, so the widget edits **one object** that holds all
four. That is why `ui` names it with `ui:field`; react-jsonschema-form has `ui:widget` for single values only.

```jsonc
"input": {
  "type": "object",
  "required": ["clip", "pick"],
  "properties": {
    "clip": { "type": "string" },                       // which clip the numbers belong to, see below
    "pick": {
      "type": "object",
      "required": ["frames", "fps"],
      "properties": {
        "frames": { "type": "array", "items": { "type": "integer" }, "minItems": 2 },
        "marks": { "type": "object", "properties": { "hit": { "title": "the blow lands", "type": "array", "items": { "type": "integer" } } } },
        "fps": { "title": "Frames a second", "enum": [12, 24] },
        "loop": { "title": "Loops", "type": "boolean" }
      }
    },
    "height": { "title": "Hands at height", "type": "number" }   // what only this game needs is a plain field
  }
},
"ui": {
  "clip": { "ui:widget": "hidden" },
  "pick": { "ui:field": "frames", "ui:options": { "sheet": "clip" } }     // the name of the sheet in the list
}
```

The list of units gives the sheet of tiles, and how the picks are now:

```json
{
  "id": "lee/walk", "status": "made", "version": "45bb0d01115426f0",
  "actions": ["tune"],
  "values": { "tune": { "clip": "bfe992112f6d", "pick": { "frames": [33, 35, 37], "marks": { "hit": [35] }, "fps": 12, "loop": true } } },
  "sheets": {
    "clip": {
      "kind": "sheet", "file": "work/tiles.jpg", "cell": [240, 134], "columns": 10, "frames": 97,
      "speed": { "loop": { "12": 18, "24": 36 }, "once": { "12": 24, "24": 48 } },
      "title": "lee_walk_v2.mp4", "message": "Look at the feet."
    }
  }
}
```

- **`frames` and `marks` are the numbers on the tiles**, counted from 0, so a mark stays on its picture when another frame is left out. This
  differs from the `marks` of a `view`, which are places in what is played. The game translates if it needs places.
- A marked frame is always kept, and leaving a frame out removes its marks. A range moves each mark to the nearest frame that is kept.
  Fewer than `minItems` frames can't be picked by clicking.
- **What the schema doesn't have isn't drawn**: leave out `marks` or `loop` if the game has none. Each property of `marks` is a kind of mark.
- **A sheet** is written like a `view`, but its `frames` is every tile, and it has no `fps` or `order`. `title` and `message` are shown
  above the tiles.
- **`speed`** gives the frames a second in the game for each `fps` that can be chosen, for a move that loops and one that plays once. Without
  a number there, it plays at the chosen `fps`.
- **The picture** comes from `/api/picture?step=&unit=&sheet=clip`. A request names a sheet in the unit's list, never a file, and the file has
  to be a picture inside the game's folder, as for a `view`.
- **The list may change while the form is open.** So put something in the values that says which clip the numbers belong to, hidden in the form,
  and let the command refuse another one. If the command fails, the form opens again with what you filled in.
- A field that depends on the pick, such as a walk speed for loops only, is JSON Schema's own `if` and `then`.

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
