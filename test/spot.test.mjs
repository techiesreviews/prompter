import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { INLINED } from "../scripts/build.mjs";
import { check, classify, formatGuide, parse, spotCue, spotRest } from "../src/core.mjs";
import { activeSpot, spotLinks, spotSites } from "../src/spot.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");

// helper/spot.js is a plain script the helper runs in a page tab; here it runs on a stand-in global.
function loadSpot(g = {}) {
  new Function("globalThis", read("helper/spot.js"))(g);
  return g;
}

test("a spotlight cue is a sentence of a reminder that starts with Spotlight:", () => {
  assert.equal(spotCue("Share screen. Face small."), null);
  assert.equal(spotCue("Spotlights are nice"), null, "only the word Spotlight itself");
  assert.deepEqual(spotCue("Spotlight: the pricing table"), { spot: { words: "the pricing table" } });
  assert.deepEqual(spotCue("Share screen. Spotlight: Node.js 2.5 support. Face small."), { spot: { words: "Node.js 2.5 support" } }, "a dot inside a word does not end it");
  assert.deepEqual(spotCue("SPOTLIGHT:  “Add to cart”!"), { spot: { words: "Add to cart" } }, "quotes around the words go");
  assert.match(spotCue("Spotlight:").problem, /name the words to mark/);
  assert.match(spotCue("Spotlight the table").problem, /"Spotlight:"/, "the colon is needed");
  assert.match(spotCue("Spotlight: a. Spotlight: b").problem, /one spotlight per line/);
  assert.match(spotCue(`Spotlight: ${"x".repeat(81)}`).problem, /at most 80 characters/);
  assert.equal(spotRest("Share screen. Spotlight: Node.js 2.5. Face small."), "Share screen. Face small.");
  assert.equal(spotRest("Spotlight: the table"), "");
});

test("a spotlight's words keep their stops: they run past them to a Face sentence or the next note", () => {
  assert.deepEqual(spotCue("Spotlight: Yahoo! Finance"), { spot: { words: "Yahoo! Finance" } });
  assert.deepEqual(spotCue("Spotlight: Why pay? Because; reasons."), { spot: { words: "Why pay? Because; reasons" } });
  assert.deepEqual(classify("[Spotlight: the U.S. plan. Face full.]"), { type: "note", text: "Spotlight: the U.S. plan. Face full.", cue: { size: "full" }, spot: { words: "the U.S. plan" } });
  assert.equal(spotRest("Share screen. Spotlight: Yahoo! Finance. Face small."), "Share screen. Face small.", "no piece of the words is left over as a reminder");
  assert.equal(spotRest("Spotlight: the U.S. plan"), "");
  assert.match(spotCue("Spotlight: a! b. Spotlight: c").problem, /one spotlight per line/);
  assert.equal(spotRest("Spotlight: the table. Point at it."), "Point at it.", "a full stop before a capital starts the next note");
  assert.deepEqual(spotCue('Spotlight: "St. Louis plan"'), { spot: { words: "St. Louis plan" } }, "quotes keep such a stop in");
  assert.deepEqual(spotCue("Spotlight: “St. Louis. The plan”."), { spot: { words: "St. Louis. The plan" } });
  assert.equal(spotRest("Spotlight: “St. Louis. The plan”. Point at it."), "Point at it.", "after the closing quote a note can follow");
  assert.deepEqual(classify("[Spotlight: “Settings. Face ID”]"), { type: "note", text: "Spotlight: “Settings. Face ID”", spot: { words: "Settings. Face ID" } }, "quotes keep a Face word in too");
  assert.deepEqual(spotCue("Spotlight: the table; point at it"), { spot: { words: "the table; point at it" } }, "only a full stop before a capital, or a Face sentence, ends words without quotes");
  assert.deepEqual(spotCue("Spotlight: the table. 30 seconds here."), { spot: { words: "the table. 30 seconds here" } });
});

test("an unclosed spotlight quote warns on its line and leaves the camera cue working", () => {
  for (const note of ['[Spotlight: "Pricing. Face full.]', '[Your words: Try it. Spotlight: “Pricing. Face full.]']) {
    const script = `### DEMO\n${note}\nHere is the pricing table.`;
    const warnings = check(script, "default").problems.filter((p) => p.code === "spotlight");
    assert.equal(warnings.length, 1, note);
    assert.deepEqual([warnings[0].severity, warnings[0].line], ["warning", 2]);
    assert.match(warnings[0].message, /closing quote/i);
    const items = parse(script)[0].items;
    assert.deepEqual(items.find((it) => it.cue)?.cue, { size: "full" });
    assert.ok(!items.some((it) => it.spot));
    if (note.startsWith("[Your words:")) assert.equal(items[0].own, "Try it.");
  }
  assert.match(classify('[Spotlight: “Pricing]').spotProblem, /closing quote/i);
});

test("matching outer quotes keep a Face sentence inside words with nested quotes", () => {
  const text = 'Spotlight: “The "Pro" plan. Face ID”';
  assert.deepEqual(classify(`[${text}]`), { type: "note", text, spot: { words: 'The "Pro" plan. Face ID' } });
});

test("a typed closing quote can finish pasted spotlight words", () => {
  for (const words of ['“Pricing"', '"Pricing”']) {
    const note = classify(`[Spotlight: ${words}. Face full.]`);
    assert.deepEqual(note.spot, { words: "Pricing" });
    assert.deepEqual(note.cue, { size: "full" });
  }
});

test("a spotlight with no spoken line after it in its section is a warning: it never goes on", () => {
  const script = "### **1 · DEMO · 00:00**\n\nSome words.\n\n[Spotlight: the table]\n\n### **2 · MORE · 01:00**\n\nMore words.\n";
  for (const preset of ["lex", "default"]) {
    const problems = check(script, preset).problems.filter((p) => p.code === "spotlight");
    assert.equal(problems.length, 1, preset);
    assert.deepEqual([problems[0].severity, problems[0].line], ["warning", 5]);
    assert.match(problems[0].message, /no spoken line after it in this section, so it never goes on/);
  }
  assert.equal(check("### **1 · DEMO · 00:00**\n\n[Spotlight: the table]\n\nQL: What now?\n", "default").problems.filter((p) => p.code === "spotlight").length, 1, "a main question line is not spoken");
  for (const spoken of ["Look here.", "- a point", "> **Next: more.**", "Right now: look."]) {
    assert.deepEqual(check(`### **1 · DEMO · 00:00**\n\n[Spotlight: the table]\n\n${spoken}\n`, "default").problems.filter((p) => p.code === "spotlight"), [], spoken);
  }
});

test("a reminder carries its spotlight next to its camera cue", () => {
  assert.deepEqual(classify("[Spotlight: the pricing table]"), { type: "note", text: "Spotlight: the pricing table", spot: { words: "the pricing table" } });
  assert.deepEqual(classify("[Face small. Spotlight: Face ID settings.]"), { type: "note", text: "Face small. Spotlight: Face ID settings.", cue: { size: "small" }, spot: { words: "Face ID settings" } }, "words that start with Face are no second camera cue");
  assert.deepEqual(classify("[Spotlight:]").spotProblem, spotCue("Spotlight:").problem);
  assert.deepEqual(classify("[Share screen.]"), { type: "note", text: "Share screen." });
  const items = parse("### **1 · DEMO · 00:00**\n\n[Spotlight: the table]\nHere is the table.\n")[0].items;
  assert.deepEqual(items[0].spot, { words: "the table" });
});

test("a spotlight cue that is no cue is a warning in every preset", () => {
  const script = "### **1 · DEMO · 00:00**\n\nQL: What now?\n\n[Spotlight: the table.]\nLook here.\n[Spotlight the table.]\nAnd here.\n";
  for (const preset of ["lex", "default"]) {
    const problems = check(script, preset).problems.filter((p) => p.code === "spotlight");
    assert.equal(problems.length, 1, preset);
    assert.equal(problems[0].severity, "warning");
    assert.equal(problems[0].line, 7);
  }
});

test("the format guide (and so get_format) teaches the spotlight syntax", () => {
  assert.match(formatGuide("lex"), /`\[Spotlight: words\]`: .*main screen.*zooms/);
});

test("the page inlines the spotlight's rules after the main screen's and before the helper's link", () => {
  assert.ok(INLINED.includes("src/spot.mjs"));
  assert.ok(INLINED.indexOf("src/main-screen.mjs") < INLINED.indexOf("src/spot.mjs"));
  assert.ok(INLINED.indexOf("src/spot.mjs") < INLINED.indexOf("src/helper.mjs"));
});

test("the spotlight that is on: the latest whose lines hold the reading line", () => {
  const spots = [{ start: 3, end: 6 }, { start: 10, end: 12 }, { start: 11, end: 20 }];
  assert.equal(activeSpot(spots, 2), -1);
  assert.equal(activeSpot(spots, 3), 0);
  assert.equal(activeSpot(spots, 6), 0);
  assert.equal(activeSpot(spots, 7), -1);
  assert.equal(activeSpot(spots, 11), 2);
  assert.equal(activeSpot([], 0), -1);
});

test("a spotlight needs only the pages on the main screen while it is on", () => {
  const [sec] = parse("### **1 · DEMO · 00:00**\n\n- Top: https://top.example\n\nIntro line.\n\n- One: https://one.example\n\n[Spotlight: the table]\nHere is the [table](https://intext.example) now.\nMore words.\n\nAfter the gap [elsewhere](https://later.example).\n\n- Two: https://two.example\n\n[Spotlight: other]\n- point a\n- point b\n\n[Spotlight: never]\n");
  const para = new Set(["say", "next", "now"]);
  const kind = (it) => (para.has(it.type) ? "para" : it.type === "bullet" ? "points" : null);
  const urls = (k) => spotLinks(sec, k, kind).map((l) => sec.links[l].url);
  const at = (words) => sec.items.findIndex((it) => it.spot?.words === words);
  assert.deepEqual(urls(at("the table")), ["https://one.example", "https://intext.example"], "the link above its paragraph and the one inside it; not the top link, not the one after the gap");
  assert.deepEqual(urls(at("other")), ["https://two.example"], "a run of points: the link above it");
  assert.deepEqual(spotLinks(sec, at("never"), kind), [], "no spoken block after it: it never goes on");
  const [plain] = parse("### **1 · DEMO · 00:00**\n\n[Spotlight: here]\nWords.\n");
  assert.deepEqual(spotLinks(plain, 0, kind), [-1], "no link in the section: the page carried in from before");
});

test("the sites a script's spotlights need: each web site once, never the Prompter's own", () => {
  assert.deepEqual(spotSites(["https://a.example/x", "https://a.example/y?z", "http://b.example:8080/", "javascript:alert(1)", "file:///c", "not a url", "https://prompter.techies.tools/x", "https://c.example"], "https://prompter.techies.tools"),
    ["https://a.example/*", "http://b.example/*", "https://c.example/*"]);
  const many = Array.from({ length: 80 }, (_, i) => `https://s${i}.example/`);
  assert.equal(spotSites(many, "").length, 50, "at most 50");
});

test("the zoom leaves room on every side and never zooms past 2.5", () => {
  const { techiesSpot: s } = loadSpot();
  const W = 1400, H = 900;
  const small = s.frameFor({ x: 100, y: 50, w: 200, h: 20 }, W, H);
  assert.equal(small.P, 90);
  assert.equal(small.z, 2.5);
  assert.equal(small.tx, 0, "held at the page's left edge");
  assert.equal(small.room.left, 235);
  for (const side of ["top", "right", "bottom", "left"]) assert.ok(small.room[side] >= small.P - 0.001, `${side}: ${small.room[side]}`);
  const edge = s.frameFor({ x: 0, y: 400, w: 200, h: 20 }, W, H);
  assert.ok(Math.abs(edge.room.left - edge.P) < 0.001, "at the page's very edge it still keeps the room");
  const wide = s.frameFor({ x: 50, y: 400, w: 1300, h: 40 }, W, H);
  assert.deepEqual([wide.z, wide.tx, wide.ty], [1, 0, 0], "too wide to zoom: it only dims");
  const mid = s.frameFor({ x: 400, y: 400, w: 600, h: 40 }, W, H);
  assert.ok(mid.z > 1 && mid.z < 2.5);
  assert.ok(Math.abs(mid.room.left - mid.P) < 0.5 && Math.abs(mid.room.right - mid.P) < 0.5, "as wide as fits");
  assert.equal(s.frameFor({ x: 100, y: 50, w: 200, h: 20 }, 400, 800).P, 40);
});

test("the words are found across a page's text pieces, any case, any spacing, curly or straight quotes", () => {
  const { techiesSpot: s } = loadSpot();
  assert.deepEqual(s.matchText(["Hello ", "wor", "ld"], "world"), [{ start: [1, 0], end: [2, 2] }]);
  assert.deepEqual(s.matchText(["The pricing\n   table"], "pricing table"), [{ start: [0, 4], end: [0, 20] }]);
  assert.deepEqual(s.matchText(["PRICING Table"], "pricing table"), [{ start: [0, 0], end: [0, 13] }]);
  assert.deepEqual(s.matchText(["Lex’s plan"], "lex's plan"), [{ start: [0, 0], end: [0, 10] }]);
  assert.deepEqual(s.matchText(["nothing here"], "table"), []);
  assert.equal(s.matchText(["a b a b"], "a b").length, 2);
  assert.deepEqual(s.matchText(["a b"], "  "), []);
});

test("a spotlight that arrives after its moment does nothing to the page", () => {
  const { techiesSpot: s } = loadSpot();
  assert.equal(s.spot("the table", true, Date.now() - 1), false, "past its deadline: no page touched (this stand-in has no document)");
});

test("the page script sets itself up once, however often the helper runs it", () => {
  const g = loadSpot();
  const first = g.techiesSpot;
  loadSpot(g);
  assert.equal(g.techiesSpot, first);
  assert.deepEqual(Object.keys(first).sort(), ["find", "frameFor", "matchText", "spot"]);
  assert.doesNotMatch(read("helper/spot.js"), /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|console\.|innerHTML/, "it sends nothing and logs nothing");
});
