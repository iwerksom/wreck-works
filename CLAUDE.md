# The Wreck Works: instructions for Claude

Read `README.md` and `PLAN.md` first. The order of work is on the [WRECK WORKS project](https://github.com/users/iwerksom/projects/6).

## Keep the project board up to date

Jonas gets his overview from one private page, **Jonas's Project Board**: https://claude.ai/artifact/1vWZEF1UwjhPRGCGfdrD3P

**A session that changed something in this project is not finished until The Wreck Works' card is up to date.** Don't ask first. Skip it when nothing changed. The data is in the artifact's **database** (`db_get`, `db_query`, `db_write`, or `ArtifactData`). Don't edit the page's files.

1. **Read** `projects/wreck` and this project's newest `log` documents. Leave `log/wreck-history` alone.
2. **Add a `log` document** for each finished piece of work or decision, with an id like `wreck-2026-12-26-short-name`: `{"project": "wreck", "d": "YYYY-MM-DD", "t": "...", "h": 2.5}`. Say what changed and where the proof is (PR, commit, file).
   - **Hours:** `h` is optional. Put it on **one** entry per session: the hours Jonas spent on The Wreck Works itself since the last entry with an `h`, to the nearest half hour. Work on a game belongs on that game's entries, also when it was done through Wreck Works. Use his number if he gives one. Otherwise estimate from the session, leave out long breaks, and end the text with `(hours estimated)`. Don't ask him just for this, and leave `h` out if you can't tell.
3. **Update the card** with an `update` and the version you read: `state`, `steps` (keep the order in `rank`), `status`, `phase`, `last` and `checked`. If the write is refused, read the card again and redo the change.

Only write what you checked, and say so when work is not committed, tested or merged. When something could become a blog post, a clip or portfolio text, end its entry with `Worth showing: ` and one line on why. No private details about family, testers or job applications.

If you can't reach the board, say so at the end and give Jonas the finished text for the card.
