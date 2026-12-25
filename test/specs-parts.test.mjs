// The browser suites' parts and the specs runner's tables agree, so a typo never runs nothing and a new
// suite or part is never left out of the port rule (scripts/agents/prompter-kit.mjs).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const dir = new URL("browser/", import.meta.url);
const suites = readdirSync(dir).filter((f) => f.endsWith(".mjs")).map((f) => [f.slice(0, -4), readFileSync(new URL(f, dir), "utf8")]);
const runner = readFileSync(new URL("../scripts/agents/prompter-kit.mjs", import.meta.url), "utf8");
const table = (name) => {
  const body = runner.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`))[1];
  return new Set([...body.matchAll(/(?:"([\w:-]+)"|([\w-]+)):/g)].map((m) => m[1] || m[2]));
};

test("each suite's parts are the names of its on() blocks", () => {
  for (const [name, src] of suites) {
    const listed = src.match(/export const parts = \[([^\]]*)\]/)?.[1].match(/"[\w-]+"/g)?.map((s) => s.slice(1, -1)) ?? [];
    const blocks = [...new Set([...src.matchAll(/^ {2}if \(on\("([\w-]+)"\)\) \{$/gm)].map((m) => m[1]))];
    assert.deepEqual(blocks, listed, `${name}: the parts in the order of their blocks`);
  }
});

test("the runner's port table names every suite and part", () => {
  const ports = table("SPECS_PORTS");
  const jobs = suites.flatMap(([name, src]) => (src.match(/export const parts = \[([^\]]*)\]/)?.[1].match(/"[\w-]+"/g) ?? [null]).map((p) => (p ? `${name}:${p.slice(1, -1)}` : name)));
  assert.deepEqual(jobs.filter((j) => !ports.has(j)), [], "jobs missing from SPECS_PORTS");
  assert.deepEqual([...ports].filter((k) => !jobs.includes(k)), [], "SPECS_PORTS names no job that is gone");
  assert.deepEqual([...table("SPECS_COST")].filter((k) => !jobs.includes(k)), [], "SPECS_COST names no job that is gone (a typo falls back to 30 s)");
});
