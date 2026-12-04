import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const html = readFileSync(resolve(import.meta.dirname, "../src/page.html"), "utf8");

// The body of each block that starts at `at`, up to its matching closing brace.
function blockAt(text, at) {
  const open = text.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error(`no closing brace for the block at ${at}`);
}

const selectors = (list) => list.split(",").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);

test("everything that blinks stops blinking for people who ask for less motion", () => {
  const blinking = [...html.matchAll(/^[ \t]*([^{}\n@]+?)\s*\{[^{}]*\banimation:[^;}]*\bblink\b/gm)].flatMap((m) => selectors(m[1]));
  assert.ok(blinking.length >= 4, `found the blinking parts: ${blinking.join(" | ")}`);
  const stopped = new Set();
  for (const m of html.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)) {
    for (const rule of blockAt(html, m.index).matchAll(/([^{}]+)\{[^{}]*\banimation:\s*none\b/g)) {
      for (const s of selectors(rule[1])) stopped.add(s);
    }
  }
  for (const s of blinking) assert.ok(stopped.has(s), `${s} blinks, and the reduced-motion block does not stop it`);
});
