# PLAN — The Wreck Works

This plan covers The Wreck Works only: what it is for, its limits, and the decisions behind it.

- **What is being built, in which order, and how far it is:** the [WRECK WORKS project](https://github.com/users/iwerksom/projects/6).
  It isn't repeated here, so it can't go stale here.
- **The plan across all the game projects:** the private repo `lm-in-games-plan`, which reads this file.
- **The programme this file held until December 2026:** [in the git history](https://github.com/iwerksom/wreck-works/blob/72ceba907239c333f0af20a9a1cc5d4dbd7a17a3/PLAN.md).
  Milestone numbers such as M0.3 in older docs refer to it.

## 1. The goal

Help release two games, **The Margin** and **Endbringers**, by running each game's own tools and checks from one board.

Wreck Works gets a feature when one of those games needs it, and a feature is finished when a game has used it.

## 2. What Wreck Works does, and what it leaves alone

- **It is the UI for each game's tools.** No game has a page of its own for its pipeline. A function that only one game uses is on the board
  too.
- **It changes game content only by running the game's own commands**, when a person asks or has set up a watch, and a separate gate judges
  the result.
- **It knows nothing about any particular game.** Everything about a game is in that game's `pipeline.json`.
- **It shows one game at a time.** An overview across games can wait until several people or games need it.
- **Each game owns its commands, gates, samples and history.** Their code moves here only when a second game needs it. Their UI is always
  here, drawn from a standard: [JSON Schema](docs/PIPELINE-SCHEMA.md#actions) and a set of widgets that know no game.

## 3. Standing rules

- **A step is done when its gate passes**, whoever or whatever did the work.
- **The tool that makes something doesn't judge it.** Running the work never marks a step as passed.
- **A gate has to have failed once.** Each one is tested on samples known to be good and known to be bad, and says what it can't see.
- **Measure before setting a limit**, and write the numbers next to it.
- **A person judges what a machine can't:** how a walk looks, how a game plays, how it sounds. Only a person accepts a known fault,
  with a name and a reason.
- **Git is the database.** Every artifact is a file, and every step is a commit.

## 4. Decisions

Add to this list. Don't change earlier entries.

| Date | Decision | Why |
|---|---|---|
| 2026-12-26 | The goal is to get The Margin and Endbringers released | Both need the same kind of tools and checks |
| 2026-12-26 | One game at a time, with no overview page | Jonas rarely works on more than one at a time |
| 2026-12-26 | Wreck Works tests and reports, and doesn't re-import or fix | A clean separation of concerns |
| 2026-12-26 | This file covers Wreck Works only, and holds no phases or status | The project board has them, and the plan across games is in `lm-in-games-plan` |
| 2026-12-26 | In Endbringers a unit is one move of one character, planned or already in the game. Inbox files are versions of a move, and files that match no move are listed apart | The gate judges the finished move, and files don't match moves one to one |
| 2026-12-26 | A game's tool reports `missing`, `waiting` or `made`. Only the gate says passed or failed | The tool that makes something doesn't judge it |
| 2026-12-26 | A gate result belongs to a `version`, a hash of what was judged. Another version makes the result out of date | A replaced sheet must not keep its old pass |
| 2026-12-26 | Units carry flat labels, such as character, country and stage, and no tree. Heroes get no country or stage | Heroes play in every stage, and Wreck Works stays free of game terms |
| 2026-12-26 | The board starts with moves, grouped by character. "Next up" is a separate feature for later | One status per move is what is needed first |
| 2026-12-26 | Later, a country is a parent page: it collects the units of all steps by label (clips, backgrounds, playable with stand-ins, built in Unity) and divides them by stage | Jonas wants to follow a whole country; collecting by label needs no change to the format |
| 2026-12-26 | A move is shown playing at its speed in the game, with its hit frames marked | Enough to judge it, and a still picture isn't |
| 2026-12-26 | The games share the code that finds a walk's loop and measures its speed, once tested on walks from both. Picking rules, cutting out and export stay in each game | The measuring is the same job done twice; the rest differs |
| 2026-12-26 | The page for picking frames by hand stays in Endbringers until The Margin needs one too | Only one game uses it, and it changes game content |
| 2026-12-26 | A gate that exits with 2 could not run, which is neither passed nor failed. Under `make`, 2 is a failure | Nothing was checked, so it says nothing about the game. `make` turns every failure into a 2 |
| 2026-12-26 | The steps are a list on the left, and the selected step gets the rest of the screen | A game has 4 to 19 steps, and the work is in one of them at a time |
| 2026-12-27 | Every step has the same order: what it is and its gate on top, then the work, then the runs | Jonas found it confusing that the gate's information moved around |
| 2026-12-27 | A known fault is accepted on the board, but the game's own gate records it and judges again | The board and a terminal must give the same answer, and the record belongs in the game's repo |
| 2026-12-27 | A playtest is blocked until the game has written what it is about and what to test | Nobody can test without knowing what to look for |
| 2026-12-31 | In a step with units, a changed step input doesn't put the units out of date. Each unit goes only by its own `version` | One edit to a shared file, such as Endbringers' `characters.json`, would otherwise put every made move out of date |
| 2026-12-31 | Endbringers' Pipeline Studio is retired. Everything it does gets its UI here, also picking frames by hand and what only one game uses. This replaces the two entries of 2026-12-26 that kept the frame page in Endbringers and that ruled out changing game content | One place to work, instead of a second UI in each game |
| 2026-12-31 | A game describes what it can do as `actions`: a command, and a JSON Schema for its input. The board draws the form with react-jsonschema-form, and has widgets for what a form can't do | A game-only function then needs no code here, unless it needs a new kind of widget |
| 2026-12-31 | `actions` replaces the `run` command that was merged the same day | An import works on one move at a time and sometimes needs a choice. No game used `run` yet |

## 5. The `state` format

The list of units that a game's tool prints, agreed on 26 December 2026. It is described in
[`docs/PIPELINE-SCHEMA.md`](docs/PIPELINE-SCHEMA.md#a-step-with-units).
