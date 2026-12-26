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

- **It runs, tests and reports. It never fixes game content.** Art, clips and scenes are changed in the game's own repo, with the
  game's own tools.
- **It knows nothing about any particular game.** Everything about a game is in that game's `pipeline.json`.
- **It shows one game at a time.** An overview across games can wait until several people or games need it.
- **Each game owns its gates, samples and history.** Tools move here only when a second game needs them.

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
