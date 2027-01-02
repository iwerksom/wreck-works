import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lookAtInputs } from "../lib/inputs.js";

test("many files cost one question each, and a slow look is used again only for the board", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "many-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "a"));
  for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(root, "a", `${i}.png`), String(i));
  const asked = { lstatSync: 0, statSync: 0, realpathSync: 0 };
  let slow = 0;
  for (const name of Object.keys(asked)) {
    const real = fs[name];
    t.mock.method(fs, name, (...args) => {
      asked[name]++;
      if (slow && name === "lstatSync") { const until = performance.now() + slow; while (performance.now() < until); }
      return real(...args);
    });
  }
  const look = how => lookAtInputs(root, ["a/*.png"], how)["a/*.png"];
  const first = look({ fresh: true });
  assert.equal(asked.lstatSync, 300);
  assert.ok(asked.statSync + asked.realpathSync < 20, JSON.stringify(asked));

  slow = 0.3;
  assert.equal(look(), first);
  fs.writeFileSync(path.join(root, "a", "7.png"), "changed");
  assert.equal(look(), first, "a moment old");
  assert.notEqual(look({ fresh: true }), first, "what is written down is never old");
});
