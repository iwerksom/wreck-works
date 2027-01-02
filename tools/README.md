# Tools for more than one game

A script comes here when a second game needs it. It knows no game: what differs is a setting. A game keeps **an unchanged copy** in its own
repository, because its checks also run where Wreck Works isn't, such as on GitHub. `VERSION` in the file says which one it has. Change it here,
and copy it again.

## `walk_loop.py`: the loop and the speed of a walk

```bash
python tools/walk_loop.py path/to/cut-out-frames --scale 0.857
```

Finds the frames that loop, and measures how far the planted foot slides back, which is how far the figure has to move in the game. Needs
numpy and Pillow. `--help` has the options. Cutting out, which frames to keep, starts, stops and hit frames stay in the games.

Measured on 2 January 2027 against what the games had recorded. *Recorded* is the stride of one loop, in pixels of the game.

| Walk | Loop, recorded and found (frames) | Recorded | Measured on the same loop |
|---|---|---|---|
| Sebastian | 22, 22 | 269.9 | +1.9% |
| Worker | 18, 18 | 195.5 | +6.1% |
| Lee | 36, 37 | 203.4 | -1.9% |
| Influencer | 42, 42 | 186.9 | +1.6% |
| Cyclist | 52, 52 | 213.2 | +0.5% |
| Fisherman | 58, 57 | 203.0 | +0.5% |
| Theo | 36, 36 | 389.0 | -0.9% |
| The Court Councillor | 77, 78 | 293.4 | -3.0% |
| The true Anselmus | 34, 34 | 303.1 | +7.9% |
| The true Anselmus, take 3 | 32, 32 | 291.3 | -2.2% |

It can't see whether the walk looks good. It needs one figure, seen from the side, walking to the right, whose feet are in the picture.

## `repo_checks.py`: is the repository whole?

```bash
python tools/repo_checks.py
```

Checks Git LFS, Unity's `.meta` files, stray files and JSON on what is committed. Needs only Python and git. The game's settings are in
`repo-checks.json` at the top of its repository: start from [`repo-checks.example.json`](repo-checks.example.json). A game with checks of its
own imports the file and calls `run(settings, {"deeds": check_deeds})`.

Its output is what the board [reads from a gate](../docs/PIPELINE-SCHEMA.md#what-the-board-reads-from-the-output).

## Tests

```bash
python3 tools/test_repo_checks.py
```

```bash
python3 tools/test_walk_loop.py
```
