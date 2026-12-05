// The favourite-take OBS add-on (TOOLS-500 spike), run against a stand-in OBS in LuaJIT: the same
// Lua that OBS itself runs scripts with. Each Lua case becomes one test here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const lua = process.env.LUA || "luajit";
const run = spawnSync(lua, [here("./obs-addon/cases.lua"), here("../obs/techies-prompter-favourite.lua"), here("./obs-addon/fake.lua")], { encoding: "utf8" });

if (run.error?.code === "ENOENT") {
  // On a machine without LuaJIT the cases cannot run; CI installs it, so there a missing LuaJIT fails.
  test("the OBS add-on's cases need LuaJIT", { skip: process.env.CI ? false : `no ${lua} here (set LUA to its path)` }, () => {
    assert.fail(`no ${lua} found`);
  });
} else {
  const lines = run.stdout.split("\n");
  const cases = lines.filter((l) => /^(not )?ok - /.test(l));
  test("the OBS add-on's cases all ran", () => {
    const plan = lines.find((l) => /^1\.\.\d+$/.test(l));
    assert.ok(plan, `no case plan; the Lua said:\n${run.stdout}${run.stderr}`);
    assert.equal(cases.length, Number(plan.slice(3)), `${run.stdout}${run.stderr}`);
  });
  for (const line of cases) {
    const [, not, name, why] = /^(not )?ok - (.*?)(?:: (.*))?$/.exec(line);
    test(`OBS add-on: ${name}`, () => assert.ok(!not, why));
  }
}
