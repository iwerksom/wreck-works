import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { missingParts, pastBriefs, readBrief, statusWithBrief } from "../lib/brief.js";

test("a heading counts only with something under it", () => {
  const needs = ["About", "What to test"];
  assert.deepEqual(missingParts("# T\n## about\ntext\n## What to test\n### Fights\n- one\n", needs), []);
  assert.deepEqual(missingParts("## About\n\n## What to test\n### Fights\n", needs), needs);
  assert.deepEqual(missingParts("text", needs), needs);
});

test("a step is told why its brief can't be used", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "brief-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const step = { brief: { name: "Playtest data", file: "NEXT.md", needs: ["What to test"] } };
  assert.equal(readBrief(root, {}), null);
  assert.match(readBrief(root, step).missing, /does not exist/);
  assert.match(readBrief(root, { brief: { file: "../x" } }).missing, /does not exist|outside/);
  fs.writeFileSync(path.join(root, "NEXT.md"), "## What to test\n");
  assert.match(readBrief(root, step).missing, /nothing under "What to test"/);
  fs.writeFileSync(path.join(root, "NEXT.md"), "## What to test\nThe bridge\n");
  const brief = readBrief(root, step);
  assert.equal(brief.missing, null);
  assert.ok(brief.version);
});

test("a new brief makes a signed-off step due again, and a removed one doesn't", () => {
  const st = { status: "passed", briefVersion: "a" };
  assert.equal(statusWithBrief(st, { version: "a", missing: null }), "passed");
  assert.equal(statusWithBrief(st, { version: "b", missing: null }), "todo");
  assert.equal(statusWithBrief(st, { version: null, missing: "gone" }), "passed");
  assert.equal(statusWithBrief({}, null), "todo");
});

test("earlier briefs are listed newest first, without the coming one", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "brief-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const step = files => ({ brief: { file: "p/NEXT.md", past: { files } } });
  assert.deepEqual(pastBriefs(root, step("p/*.md")), []);
  assert.deepEqual(pastBriefs(root, { brief: { file: "p/NEXT.md" } }), []);
  fs.mkdirSync(path.join(root, "p"));
  for (const [n, text] of [["2026-01-01.md", "# First\n"], ["2026-02-01.md", "no heading"], ["NEXT.md", "# Next"], ["a.txt", "x"]]) fs.writeFileSync(path.join(root, "p", n), text);
  assert.deepEqual(pastBriefs(root, step("p/*.md")).map(f => [f.file, f.title]), [["p/2026-02-01.md", "2026-02-01.md"], ["p/2026-01-01.md", "First"]]);
  assert.throws(() => pastBriefs(root, step("*/x.md")), /one \*/);
  fs.writeFileSync(path.join(root, "..", "out-of-reach.md"), "secret");
  t.after(() => fs.rmSync(path.join(root, "..", "out-of-reach.md")));
  assert.throws(() => pastBriefs(root, step("../out-of-*.md")), /outside/);
});
