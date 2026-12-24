import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_SCRIPT, parse } from "../src/core.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { retakeHearing, retakeLines, retakeSentence, commonWord, followStart, followWords, heardLink, sameWord, speechWords, voiceAt, wordSpans, voiceHeld, voiceHeldStep, voiceHoldSession, voiceSession, voiceStart, voiceStep, voiceLinks, voiceUnheld, VOICE_FREE, VOICE_PAUSE_MS } from "../src/follow.mjs";

const script = [
  "Writing scripts takes too long.",
  "Reading them looks stiff.",
  "Today: a calmer way.",
  "Hi, I'm Sam. Welcome.",
  "Next: the big idea.",
  "Now: one question each.",
  "One question keeps you focused.",
  "You answer, not recite.",
  "Short lines guide your eyes.",
];
const lines = script.map(speechWords);

test("speech words: lowercase, no accents, punctuation, URLs or Next:/Now: label", () => {
  assert.deepEqual(speechWords("Hi, I'm Sam. Welcome."), ["hi", "im", "sam", "welcome"]);
  assert.deepEqual(speechWords("Now: Café — https://x.test/a ok"), ["cafe", "ok"]);
  assert.deepEqual(speechWords("Next: the big idea."), ["the", "big", "idea"]);
});

test("fuzzy words: exact, cut-off interim words and one typo in longer words; common words exactly", () => {
  assert.ok(sameWord("question", "question"));
  assert.ok(sameWord("quest", "question"), "interim results end mid-word");
  assert.ok(sameWord("focussed", "focused"));
  assert.ok(!sameWord("an", "and"), "short words must match exactly");
  assert.ok(!sameWord("cat", "car"));
  assert.ok(!sameWord("the", "them") && !sameWord("then", "them"), "common words are not cut-offs or typos of each other");
  assert.ok(commonWord("the") && commonWord("you") && commonWord("ok") && !commonWord("question"));
});

// Feed words one result at a time; returns the followed line after each.
const follow = (state, ...results) => results.map((r) => (state = followWords(lines, state, speechWords(r)))).map((s) => s.line);
const at = (line, word = 0) => ({ ...followStart(line), word });

test("follows word by word: a line finished moves to the next one", () => {
  assert.deepEqual(follow(followStart(0), "writing scripts", "takes too", "long"), [0, 0, 1]);
  const s = followWords(lines, followStart(0), speechWords("writing scripts takes"));
  assert.deepEqual([s.line, s.word, s.moved], [0, 3, true], "the cursor sits on the next word to hear");
  assert.equal(followStart(-1).line, 0, "before the first line it starts at the first");
  assert.equal(followStart(4).moved, false);
});

test("the next line needs its start heard in order (two words, not only common ones)", () => {
  const s = at(0, 2); // heard "writing scripts", the speaker leaves out "takes too long"
  assert.deepEqual(follow(s, "reading"), [0], "one word of the next line is not enough");
  assert.deepEqual(follow(s, "reading them"), [1]);
  assert.deepEqual(follow(at(1, 2), "a"), [1], "a common word alone never moves on");
  assert.deepEqual(follow(at(1, 2), "today a"), [2]);
});

test("a word repeated in a later line never moves the line", () => {
  for (const word of ["question", "focused", "welcome", "lines", "answer"]) {
    assert.deepEqual(follow(at(0, 1), word), [0], word);
  }
  assert.deepEqual(follow(at(0, 1), "one question"), [0], "a pair from two lines on is not enough");
  assert.deepEqual(follow(at(3), "one question"), [3], "nor from the line after the next");
});

test("common words never move the line, alone or together", () => {
  assert.deepEqual(follow(at(3), "the you a to it", "you not"), [3, 3]);
  assert.deepEqual(follow(at(3), "the"), [3]);
  assert.deepEqual(follow(at(3), ""), [3]);
  assert.deepEqual(followWords([], followStart(-1), ["hello"]), followStart(-1));
});

test("skipping a line catches up after a few words in order", () => {
  const s = at(0, 4); // "writing scripts takes too" heard, then line 1 is left out
  assert.deepEqual(follow(s, "today", "a", "calmer", "way"), [0, 0, 2, 3]);
  assert.deepEqual(follow(at(0, 4), "one question keeps"), [6], "several lines on, three strong words in a row");
  assert.deepEqual(follow(at(0), "short lines guide your eyes"), [0], "beyond the look-ahead of 6 lines");
  assert.deepEqual(followWords(lines, at(0), speechWords("short lines guide"), { ahead: 8 }).line, 8);
});

test("goes back at most one line, and only after a strong run", () => {
  assert.deepEqual(follow(at(2), "reading them"), [2], "two words are not enough to go back");
  assert.deepEqual(follow(at(2), "reading them looks"), [1]);
  assert.deepEqual(follow(at(8), "writing scripts takes too long"), [8], "line 0 is far behind");
  assert.deepEqual(follow(at(1, 2), "writing"), [1], "words already heard do not count again");
});

test("recognition noise: misheard words, a missed or extra word and cut-offs still match", () => {
  assert.deepEqual(follow(at(5, 3), "one questin keeps", "you focus"), [6, 7]);
  assert.equal(followWords(lines, at(7), speechWords("you answer um not")).word, 3, "an extra word");
  assert.deepEqual(follow(at(7), "you answer um not reci"), [8], "a cut-off last word finishes the line");
  assert.deepEqual(follow(at(0), "writing scripts takes long"), [1], "a word left out inside the line");
});

test("interim words: tried from the last final state, never counted twice, cut-offs do not jump", () => {
  const final = followWords(lines, followStart(0), speechWords("writing scripts takes too"));
  assert.equal(followWords(lines, final, ["rea"]).line, 0, "a cut-off word of the next line does not jump");
  assert.equal(followWords(lines, final, ["questi"]).line, 0, "nor a cut-off word of a later line");
  const interim = followWords(lines, final, speechWords("long reading"));
  const again = followWords(lines, final, speechWords("long reading them looks"));
  assert.deepEqual([interim.line, interim.word], [1, 1]);
  assert.deepEqual([again.line, again.word], [1, 3], "the final result replays from the same state");
  assert.deepEqual(final.heard.map((h) => h.w), ["writing", "scripts", "takes", "too"], "the state given is not changed");
  assert.ok(final.heard.every((h) => h.used));
});

test("a repeated phrase picks the nearest line ahead", () => {
  const twice = ["Next: show the tool.", "Now: links on screen.", "Press 1 now.", "Next: show the tool.", "Now: wrap up."].map(speechWords);
  assert.equal(followWords(twice, { ...followStart(1), word: 3 }, speechWords("press one now show the")).line, 3);
  assert.equal(followWords(twice, followStart(-1), speechWords("show the")).line, 0);
});

test("reading the demo script in order follows it one line at a time", () => {
  const spoken = parse(DEMO_SCRIPT).flatMap((s) => s.items)
    .filter((it) => ["say", "bullet", "next", "now"].includes(it.type)).map((it) => speechWords(it.text));
  let s = followStart(0);
  spoken.forEach((words, k) => words.forEach((w, i) => {
    const before = s.line;
    s = followWords(spoken, s, [w]);
    const last = i === words.length - 1 && k < spoken.length - 1;
    assert.equal(s.line, last ? k + 1 : k, `line ${k} word ${i} "${w}": ${spoken[k].join(" ")}`);
    assert.ok(s.line - before <= 1, "never more than one line at a time");
  }));
  // Whole lines as recognition results: the same, one line per result.
  let r = followStart(0);
  spoken.forEach((words, k) => {
    r = followWords(spoken, r, words);
    assert.equal(r.line, Math.min(k + 1, spoken.length - 1), `result ${k}: ${words.join(" ")}`);
  });
  // Saying only the start of each line (two words, or up to the first one
  // that is not common) still keeps up.
  let p = followStart(0);
  spoken.forEach((words, k) => {
    const said = words.slice(0, Math.max(2, words.findIndex((w) => !commonWord(w)) + 1));
    p = followWords(spoken, p, said);
    const done = said.length === words.length && k < spoken.length - 1; // a short line said whole
    assert.equal(p.line, done ? k + 1 : k, `start of line ${k}: ${words.join(" ")}`);
  });
});

// TOOLS-493 (Lex, 2026-11-27: "it sometimes jumps to different sections"): two sections that share a phrase.
const sectioned = [
  "Login security keeps sites safe.", "Turn it on today.", "Pricing comes next after this.", // section 0
  "Plans start small.", "Login security keeps costs low.", "That is all.", // section 1
].map(speechWords);
const sectionOf = [0, 0, 0, 1, 1, 1];
const reading = (line, word = 0) => ({ ...at(line, word), moved: true }); // a word was followed here already

test("a jump into another section needs a longer run: four words in a row, three of them not common", () => {
  const from = reading(2); // on the last line of section 0
  assert.equal(followWords(sectioned, from, speechWords("login security keeps")).line, 4, "without sections, three strong words jump");
  assert.equal(followWords(sectioned, from, speechWords("login security keeps"), { sectionOf }).line, 2, "three words of a line in the next section are not enough");
  assert.equal(followWords(sectioned, from, speechWords("login security keeps costs"), { sectionOf }).line, 4, "four in a row are");
  assert.equal(followWords(sectioned, reading(1), speechWords("login security keeps"), { sectionOf }).line, 0, "one line back in the same section takes three, as before");
  assert.equal(followWords(sectioned, reading(3, 1), speechWords("pricing comes next"), { sectionOf }).line, 3, "nor back into the section before");
  assert.equal(followWords(sectioned, reading(3, 1), speechWords("pricing comes next after"), { sectionOf }).line, 2, "four in a row go back");
});

test("the first words followed from a place (the start, or after a scroll) may begin in another section with three, as before", () => {
  assert.equal(followWords(sectioned, at(0), speechWords("plans start small"), { sectionOf }).line, 4, "from the top of section 0, the next section's first line read whole");
  assert.equal(followWords(sectioned, at(2), speechWords("login security keeps"), { sectionOf }).line, 4, "three strong words, nothing followed yet");
  const s = followWords(sectioned, at(0), speechWords("login security keeps sites safe turn it on today pricing comes next after"), { sectionOf });
  assert.deepEqual([s.line, s.word], [2, 4]);
  assert.equal(followWords(sectioned, s, speechWords("login security keeps"), { sectionOf }).line, 2, "once following, the longer run applies again");
});

test("reading on into the next section moves there as before, also with sections", () => {
  assert.deepEqual([followWords(sectioned, at(2), speechWords("pricing comes next after this plans start"), { sectionOf })].map((s) => [s.line, s.word]), [[3, 2]]);
  assert.equal(followWords(sectioned, at(2, 3), speechWords("plans start"), { sectionOf }).line, 3, "the next line's start, two words, also when it begins the next section");
  const spoken = parse(DEMO_SCRIPT).map((s, i) => s.items.filter((it) => ["say", "bullet", "next", "now"].includes(it.type)).map((it) => [speechWords(it.text), i])).flat();
  const demo = spoken.map(([w]) => w);
  let s = followStart(0);
  demo.forEach((words, k) => words.forEach((w, i) => {
    s = followWords(demo, s, [w], { sectionOf: spoken.map(([, i]) => i) });
    assert.equal(s.line, i === words.length - 1 && k < demo.length - 1 ? k + 1 : k, `line ${k} word ${i} "${w}"`);
  }));
});

test("word spans: where each spoken word of a line sits in the text the page shows, for marking the words heard", () => {
  const text = "Next: Hi, I'm Sam — see https://x.test/a now, café.";
  const words = speechWords(text);
  assert.deepEqual(words, ["hi", "im", "sam", "see", "now", "cafe"]);
  assert.deepEqual(wordSpans(text, words).map(([a, b]) => text.slice(a, b)), ["Hi", "I'm", "Sam", "see", "now", "café"], "the label and the address are not words");
  assert.deepEqual(wordSpans("Read the docs page now.", speechWords("Read the docs now.")).map(([a, b]) => "Read the docs page now.".slice(a, b)), ["Read", "the", "docs", "now"], "a word the line does not have is passed over");
  assert.deepEqual(wordSpans("Read docs now.", speechWords("Read the docs now.")), [[0, 4], null, [5, 9], [10, 13]], "a word the text leaves out has no place");
  assert.deepEqual(wordSpans("", ["hello"]), [null]);
});

test("heardLink: a link label said as whole words, case-insensitive, opens that link", () => {
  const links = [{ label: "Patchstack", id: "p" }, { label: "Plugin Check", id: "pc" }, { label: "Café Docs", id: "c" }];
  assert.equal(heardLink(links, "and then PATCHSTACK finds it")?.id, "p");
  assert.equal(heardLink(links, "run plugin check now")?.id, "pc");
  assert.equal(heardLink(links, "see the cafe docs")?.id, "c", "accents ignored");
  assert.equal(heardLink(links, "patchstacks are great"), null, "whole words only");
  assert.equal(heardLink(links, "patch stack"), null);
  assert.equal(heardLink(links, "plugin and check"), null, "all words together");
  assert.equal(heardLink(links, "the plugin"), null, "part of a label is not enough");
  assert.equal(heardLink(links, ""), null);
  assert.equal(heardLink([], "patchstack"), null);
  assert.equal(heardLink([{ label: "" }], "anything"), null);
});

test("heardLink: the label said last wins; old words fall out of the tail", () => {
  const links = [{ label: "Patchstack", id: "p" }, { label: "Wordfence", id: "w" }];
  assert.equal(heardLink(links, "patchstack and wordfence")?.id, "w");
  assert.equal(heardLink(links, "wordfence then patchstack")?.id, "p");
  assert.equal(heardLink(links, "patchstack one two three four five six seven eight"), null, "said more than 8 words ago");
  assert.equal(heardLink(links, "patchstack one two three four five six seven")?.id, "p");
  const twice = [{ label: "Docs", id: "a" }, { label: "docs", id: "b" }];
  assert.equal(heardLink(twice, "open the docs")?.id, "a", "a tie goes to the earlier candidate (current section first)");
});

test("a link inside a line: voice follow hears only its words, never the address", () => {
  const [s] = parse("### **A**\nRead [the docs](https://developer.mozilla.org/en-US/) now.\nNext: [Plugin Check](https://wordpress.org/plugins/plugin-check/).");
  const spoken = s.items.map((it) => speechWords(it.text));
  assert.deepEqual(spoken, [["read", "the", "docs", "now"], ["plugin", "check"]]);
  assert.equal(followWords(spoken, followStart(0), speechWords("read the docs now plugin check")).line, 1);
  const candidates = s.links.map((l, li) => ({ label: l.label, s: 0, l: li }));
  assert.deepEqual(candidates.map((c) => c.label), ["the docs", "Plugin Check"]);
  assert.equal(heardLink(candidates, "and now run plugin check")?.l, 1);
  assert.equal(heardLink(candidates, "developer mozilla org"), null, "the address is not a label");
});

test("voiceLinks: the active section's links, then the next one's, never a link inside a line", () => {
  const sections = [
    { links: [{ label: "Zero", url: "https://zero.example/" }] },
    { links: [{ label: "Patchstack", url: "https://patchstack.com/" }, { label: "the docs", url: "https://docs.example/", inText: true }, { label: "Plugin Check", url: "https://wordpress.org/plugins/plugin-check/" }] },
    { links: [{ label: "Wordfence", url: "https://wordfence.com/" }] },
    { links: [{ label: "Too far", url: "https://far.example/" }] },
  ];
  assert.deepEqual(voiceLinks(sections, 1), [
    { label: "Patchstack", s: 1, l: 0, key: "1:0", url: "https://patchstack.com/" },
    { label: "Plugin Check", s: 1, l: 2, key: "1:2", url: "https://wordpress.org/plugins/plugin-check/" },
    { label: "Wordfence", s: 2, l: 0, key: "2:0", url: "https://wordfence.com/" },
  ], "the inline link keeps its place number; earlier and later sections are left out");
  assert.deepEqual(voiceLinks(sections, 2, (url) => `screen:${url}`).map((c) => c.url), ["screen:https://wordfence.com/", "screen:https://far.example/"], "the address goes through toUrl");
  assert.deepEqual(voiceLinks(sections, 3).map((c) => c.key), ["3:0"], "no section after the last");
  assert.deepEqual(voiceLinks([{}], 0), [], "a section with no links");
  assert.deepEqual(voiceLinks([], -1), [], "no script sections at all");
});

test("voiceLinks on a parsed script: a link inside a sentence is not listened for", () => {
  const [s] = parse("### **A**\n- Patchstack: https://patchstack.com/\nRead [the docs](https://developer.mozilla.org/en-US/) now.");
  assert.deepEqual(voiceLinks([s], 0), [{ label: "Patchstack", s: 0, l: 0, key: "0:0", url: "https://patchstack.com/" }]);
});

// ---------- One speech result, followed (voiceStep) ----------
// The page hands each recognition event's results ({ transcript, isFinal }) to voiceStep with the voice
// state of the open script, the link candidates and the page on the main screen; it gets back the new
// state, the line to mark and the link to open. Nothing else decides.
const said = (transcript, isFinal = true) => ({ transcript, isFinal });
const LINKS = [
  { label: "Big Idea", s: 0, l: 0, key: "0:0", url: "https://big.test/" },
  { label: "Patchstack", s: 0, l: 1, key: "0:1", url: "https://patch.test/" },
];

test("voice step: each final result is followed once; interim words are tried and dropped", () => {
  const v0 = voiceStart(0);
  assert.deepEqual(v0, { follow: followStart(0), final: 0, linkKey: "", linkAt: -1, from: 0, skip: 0, waiting: false });
  const first = voiceStep(lines, v0, [said("writing scripts takes too long"), said("reading them", false)]);
  assert.equal(first.voice.final, 1, "only the final result counts as followed");
  assert.deepEqual(first.voice.follow, followWords(lines, v0.follow, speechWords("writing scripts takes too long")), "the interim words are not kept");
  assert.equal(first.line, 1, "the line to mark includes the interim words");
  assert.equal(first.word, 2, "and so does the word to hear next in it: the words before it are marked as heard");
  assert.equal(first.link, null);
  // The same final result again (the next event of the session): not followed twice.
  const again = voiceStep(lines, first.voice, [said("writing scripts takes too long"), said("reading them looks", false)]);
  assert.equal(again.voice.final, 1);
  assert.deepEqual(again.voice.follow, first.voice.follow);
  assert.deepEqual(v0, voiceStart(0), "the state passed in is not changed");
});

test("voice step: nothing heard that moves the line marks no line", () => {
  const r = voiceStep(lines, voiceStart(3), [said("the and you", false)]);
  assert.equal(r.line, -1);
  assert.equal(r.voice.follow.moved, false);
});

test("voice step: jumps ahead after a strong run, back one line only after one", () => {
  const ahead = voiceStep(lines, voiceStart(0), [said("one question keeps you focused")]);
  assert.equal(ahead.line, 7, "skipped ahead to the line read (and finished it)");
  const back = voiceStep(lines, voiceStart(4), [said("hi im sam welcome")]);
  assert.equal(back.line, 4, "one line back after a strong run, then on to the next line");
  const weak = voiceStep(lines, voiceStart(4), [said("welcome")]);
  assert.equal(weak.line, -1, "one word of the line before is not enough");
  const across = voiceStep(sectioned, { ...voiceStart(2), follow: reading(2) }, [said("login security keeps")], { sectionOf });
  assert.deepEqual([across.line, across.word], [2, 0], "the sections reach the follow: three words of a line in the next section are not enough");
});

test("voice step: a repeated phrase goes to the copy ahead, not back", () => {
  const twice = ["Short lines guide your eyes.", "Pause here.", "Short lines guide your eyes.", "The end."].map(speechWords);
  const r = voiceStep(twice, voiceStart(1), [said("short lines guide your eyes")]);
  assert.equal(r.line, 3, "the copy on line 2 was read (and finished), not line 0");
});

test("voice step: a label is heard only in the last 3 results", () => {
  const four = voiceStep(lines, voiceStart(0), [said("the big idea"), said("one"), said("two"), said("three")], { links: LINKS });
  assert.equal(four.link, null, "said four results ago: gone");
  const three = voiceStep(lines, voiceStart(0), [said("the big idea"), said("one"), said("two")], { links: LINKS });
  assert.equal(three.link?.key, "0:0", "said three results ago: still heard, and opened");
  assert.deepEqual([three.voice.linkKey, three.voice.linkAt], ["0:0", 0], "remembers which link and the result it was heard in");
  const interim = voiceStep(lines, voiceStart(0), [said("one"), said("patchstack", false)], { links: LINKS });
  assert.equal(interim.link?.key, "0:1", "an interim result counts too");
});

test("voice step: the echo of a label never reopens its link", () => {
  const opened = voiceStep(lines, voiceStart(0), [said("the big idea")], { links: LINKS }).voice;
  // The label stays in the last 3 results for a while; the main screen has moved on to another page meanwhile.
  const echo = voiceStep(lines, opened, [said("the big idea"), said("one"), said("two")], { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(echo.link, null, "the same result again: an echo, quiet");
  assert.deepEqual([echo.voice.linkKey, echo.voice.linkAt], ["0:0", 0]);
});

test("voice step: the label said again reopens its link only when the main screen shows something else", () => {
  const opened = voiceStep(lines, voiceStart(0), [said("the big idea")], { links: LINKS }).voice;
  const history = [said("the big idea"), said("one"), said("two"), said("now the big idea")];
  const elsewhere = voiceStep(lines, opened, history, { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(elsewhere.link?.key, "0:0", "said again while another page shows: opens");
  assert.deepEqual([elsewhere.voice.linkKey, elsewhere.voice.linkAt], ["0:0", 3]);
  const still = voiceStep(lines, opened, history, { links: LINKS, shownUrl: "https://big.test/" });
  assert.equal(still.link, null, "already on the main screen: stays quiet");
  assert.equal(still.voice.linkAt, 3, "but remembers where, so its own echo stays quiet too");
  const later = voiceStep(lines, still.voice, [...history, said("five")], { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(later.link, null, "that echo does not reopen it once the main screen moves on");
});

test("voice step: another link's label opens at once", () => {
  const opened = voiceStep(lines, voiceStart(0), [said("the big idea")], { links: LINKS }).voice;
  const r = voiceStep(lines, opened, [said("the big idea"), said("patchstack")], { links: LINKS, shownUrl: "https://big.test/" });
  assert.equal(r.link?.key, "0:1");
  assert.deepEqual([r.voice.linkKey, r.voice.linkAt], ["0:1", 1]);
});

test("voice step: a label said again split over two results reopens its link", () => {
  // The speech service can end a result in the middle of a label. Said again later, while the main screen
  // shows another page, it opens again, like a label heard in one piece.
  const opened = voiceStep(lines, voiceStart(0), [said("the big idea")], { links: LINKS }).voice;
  const history = [said("the big idea"), said("one"), said("two"), said("three"), said("now the big"), said("idea")];
  const r = voiceStep(lines, opened, history, { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(r.link?.key, "0:0");
  assert.equal(r.voice.linkAt, 4, "heard from the result it starts in");
  const echo = voiceStep(lines, r.voice, [...history, said("seven")], { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(echo.link, null, "and its echo stays quiet");
});

test("voice step: a label heard in an interim result does not open again when that result turns final", () => {
  const a = voiceStep(lines, voiceStart(0), [said("the big idea", false)], { links: LINKS });
  assert.deepEqual([a.link?.key, a.voice.linkAt, a.voice.final], ["0:0", 0, 0]);
  const b = voiceStep(lines, a.voice, [said("the big idea")], { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(b.link, null, "the same result, now final: an echo");
  assert.equal(b.voice.final, 1);
});

test("voice step: a label that starts before the last 3 results is not heard", () => {
  const r = voiceStep(lines, voiceStart(0), [said("now the big"), said("idea"), said("one"), said("two")], { links: LINKS });
  assert.equal(r.link, null);
});

test("voice step: in a new session the remembered label reopens its link when another page shows", () => {
  const first = voiceStep(lines, voiceStart(0), [said("writing scripts"), said("the big idea")], { links: LINKS });
  assert.deepEqual([first.voice.final, first.voice.linkAt], [2, 1]);
  const fresh = voiceSession(first.voice);
  const r = voiceStep(lines, fresh, [said("takes too long the big idea")], { links: LINKS, shownUrl: "https://other.test/" });
  assert.equal(r.link?.key, "0:0", "result 0 of the new session is later than anything before");
  assert.equal(r.voice.final, 1, "the new session's result is followed from 0");
  assert.deepEqual(r.voice.follow, followWords(lines, first.voice.follow, speechWords("takes too long the big idea")));
  const quiet = voiceStep(lines, fresh, [said("takes too long the big idea")], { links: LINKS, shownUrl: "https://big.test/" });
  assert.equal(quiet.link, null, "already on the main screen: quiet");
});

test("voice session: a new session counts its results from 0 and keeps the place and the link", () => {
  const v = { follow: { line: 4, word: 1, heard: [], moved: true }, final: 6, linkKey: "0:1", linkAt: 5 };
  assert.deepEqual(voiceSession(v), { ...v, final: 0, linkAt: -1, from: 0, skip: 0, waiting: false });
  assert.equal(v.final, 6, "not changed in place");
});

test("voice at the reading line: a new line starts there, the same line keeps the place in it", () => {
  const v = { follow: { line: 4, word: 2, heard: [{ w: "sam", used: true }], moved: true }, final: 2, linkKey: "0:0", linkAt: 1 };
  assert.equal(voiceAt(v, 4), v, "still on the followed line: unchanged");
  assert.deepEqual(voiceAt(v, 6), { ...v, follow: followStart(6), from: 2, skip: 0, waiting: false }, "the results finished before the move never count again");
  assert.deepEqual(voiceAt(v, -1).follow, followStart(0), "before the first line counts as the first");
  assert.equal(voiceAt({ ...v, follow: followStart(0) }, -1).follow.line, 0);
  // Several lines on the row at the reading line (TOOLS-486): the followed one among them stays.
  assert.equal(voiceAt(v, 3, 5), v, "the followed line shares the row: unchanged");
  assert.deepEqual(voiceAt(v, 5, 7).follow, followStart(5), "not on that row: the first line on it");
  assert.deepEqual(voiceAt(v, 1, 3).follow, followStart(1));
});

// TOOLS-466: scrolled by hand while a phrase is still being heard. The speech service keeps that phrase as
// unfinished results, sends them again with each new word, and may later split, merge or correct them, so
// words from the old place were followed again from the new one and pulled the page back. After a hand
// scroll nothing is followed until the service has finished every result it has (the reader's first
// pause); then only the results after those count, for lines and link labels alike. The trade-off: new
// words said before that pause are not followed.
test("voice at the reading line: after a hand scroll nothing is followed until every result is final, then only newer ones", () => {
  // Reading line 7 ("You answer, not recite.") aloud, still unfinished, when the reader scrolls back to line 3.
  const before = [said("one question keeps you focused"), said("you answer not recite short", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  assert.deepEqual([moved.follow, moved.from, moved.waiting], [followStart(3), 2, true]);
  // The phrase goes on: its old words name lines 7 and 8, and the new words said behind them wait too.
  const goesOn = [before[0], said("you answer not recite short lines hi im sam welcome the big", false)];
  assert.equal(voiceStep(lines, moved, goesOn).line, -1, "nothing moves while a result is unfinished");
  // The phrase finishes: still nothing from it, and the waiting ends.
  const finished = [before[0], said("you answer not recite short lines hi im sam welcome the big")];
  const done = voiceStep(lines, moved, finished);
  assert.deepEqual([done.line, done.voice.final, done.voice.from, done.voice.waiting], [-1, 2, 2, false]);
  assert.equal(voiceStep(lines, done.voice, [...finished, said("hi im sam welcome the big", false)]).line, 4, "the next result goes on from the line the reader moved to");
  // Back on the followed line after the unfinished phrase marked the next one: the place stays, and the phrase waits the same.
  const ahead = [said("reading them looks stiff", false)];
  const marked = voiceStep(lines, voiceStart(0), ahead);
  assert.equal(marked.line, 2);
  const back = voiceAt(marked.voice, 0, 0, ahead, 2);
  assert.equal(back.follow, marked.voice.follow, "the place in the followed line is kept");
  assert.equal(voiceStep(lines, back, [said("reading them looks stiff today", false)]).line, -1, "the phrase going on never pulls the page forward");
});

test("voice at the reading line: a hand scroll with every result final counts only newer results, at once", () => {
  const results = [said("writing scripts takes too long"), said("reading them looks stiff")];
  const moved = voiceAt(voiceStep(lines, voiceStart(0), results).voice, 3, 3, results);
  assert.deepEqual([moved.from, moved.waiting], [2, false]);
  const on = [...results, said("hi im sam welcome the big")];
  const read = voiceStep(lines, moved, on);
  assert.equal(read.line, 4, "followed from the new place");
  // A second hand scroll in the same session leaves out everything heard before it too.
  const again = voiceAt(read.voice, 7, 7, on);
  assert.deepEqual([again.from, again.waiting], [3, false]);
  assert.equal(voiceStep(lines, again, [...on, said("short lines guide", false)]).line, 8, "and goes on from the second place");
});

// TOOLS-466 second looks (PR #74, #77): a link label heard before a hand scroll, finished or not, never
// opens its link after it; said again after the first pause, it does.
test("voice at the reading line: a link label heard before a hand scroll opens nothing until said again", () => {
  const report = [{ key: "s:9", label: "Annual report", url: "https://report.test/" }];
  // Finished before the scroll: still among the last three results, but a new word after it opens nothing.
  const one = [said("reading them looks stiff annual report")];
  const moved = voiceAt(voiceStep(lines, voiceStart(1), one).voice, 6, 6, one);
  for (const final of [false, true]) {
    assert.equal(voiceStep(lines, moved, [...one, said("another", final)], { links: report }).link, null, `a new word after it opens nothing (${final ? "final" : "unfinished"})`);
  }
  const quiet = voiceStep(lines, moved, [...one, said("another")], { links: report });
  assert.equal(voiceStep(lines, quiet.voice, [...one, said("another"), said("annual report", false)], { links: report }).link?.url, "https://report.test/", "said again, it opens");
  // Unfinished at the scroll, then going on as heard or corrected: it opens nothing either.
  const open = [said("reading them looks stiff annual report", false)];
  const cut = voiceAt(voiceStep(lines, voiceStart(1), open).voice, 6, 6, open);
  for (const heard of ["reading them looks stiff annual report", "reading those looks stiff annual report"]) {
    for (const final of [false, true]) {
      assert.equal(voiceStep(lines, cut, [said(heard, final)], { links: report }).link, null, `"${heard}" (${final ? "final" : "unfinished"}) opens nothing`);
    }
  }
  // A label begun before the scroll and ended after it opens nothing.
  const half = [said("reading them looks stiff annual")];
  const split = voiceAt(voiceStep(lines, voiceStart(1), half).voice, 6, 6, half);
  assert.equal(voiceStep(lines, split, [...half, said("report", false)], { links: report }).link, null);
});

// TOOLS-466 reviews and second looks (PR #77, rounds 1 to 4 and the last one): the speech service split the
// phrase heard at the scroll, dropped a word, put a filler in, or corrected the split-off rest. None of it
// moves the line or opens a link; said again after the first pause, it does.
test("voice at the reading line: a phrase split or corrected after a hand scroll never moves the line or opens a link", () => {
  const cases = [
    { lines: ["Today we check the wordfence.", "Then a short break.", "Wordfence.", "It blocks bad logins."], label: "Wordfence",
      heard: "today we check the wordfence", steps: [["today we check", "wordfence"]], again: "wordfence it blocks bad" },
    { lines: ["We test the annual report.", "Then a short break.", "Annual review.", "It shows the year."], label: "Review",
      heard: "we test the annual report", steps: [["we test the", "annual report"], ["we test the", "annual review"]], again: "annual review it shows" },
    { lines: ["We test the annual report.", "Then a short break.", "Review.", "It shows the year."], label: "Review",
      heard: "we test the annual report", steps: [["we test the annual", "report"], ["we test the annual", "review"]], again: "review" },
    { lines: ["We test the annual report.", "Then a short break.", "Report.", "It shows the year."], label: "Report",
      heard: "we test the annual report", steps: [["we test the annual um", "report"]], again: "report it shows" },
    { lines: ["Today we check the world fence.", "Then a short break.", "WordPress.", "It runs the blog."], label: "WordPress",
      heard: "today we check the world fence", steps: [["today we check the", "world fence"], ["today we check the", "wordpress"]], again: "wordpress it runs" },
  ];
  for (const c of cases) {
    const ls = c.lines.map(speechWords);
    const links = [{ key: "s:2", label: c.label, url: "https://link.test/" }];
    const heard = [said(c.heard, false)];
    let v = voiceAt(voiceStep(ls, voiceStart(0), heard).voice, 2, 2, heard);
    let done = null;
    for (const [front, rest] of c.steps) {
      for (const final of [false, true]) {
        const results = [said(front), said(rest, final)];
        const r = voiceStep(ls, v, results, { links });
        assert.deepEqual([r.line, r.link], [-1, null], `"${front}" + "${rest}" (${final ? "final" : "unfinished"}) moves nothing and opens nothing`);
        if (final) done = { voice: r.voice, results };
        else v = r.voice;
      }
    }
    const next = voiceStep(ls, done.voice, [...done.results, said(c.again, false)], { links });
    assert.deepEqual([next.line, next.link?.url], [3, "https://link.test/"], `"${c.again}" said after the pause goes on and opens`);
  }
});

// TOOLS-466 second look (PR #77, SL-1): the phrase heard at a hand scroll finished while the Producer's
// cue box held the speech. Held events are never followed, but they still end the wait after the scroll,
// so the reader's first new phrase after the box closes and the pause passes is followed at once.
test("voice at the reading line: a phrase heard at a hand scroll that finishes while the cue box holds the speech ends the wait", () => {
  const links = [{ label: "the demo site", key: "demo", url: "https://example.com/demo" }];
  // Feeds speech events as the page does (onVoiceResult): [results, time in ms, whether the box shows], or
  // { scroll: line } for a hand scroll to that line (voiceFromReadingLine, with the results as last heard).
  const run = (voice, events) => {
    let hold = VOICE_FREE;
    let heard = [];
    let line = -1;
    const opened = [];
    for (const event of events) {
      if (event.scroll !== undefined) {
        voice = voiceAt(voice, event.scroll, event.scroll, heard);
        continue;
      }
      const [results, now, showing] = event;
      const next = voiceHeld(hold, results, now, showing);
      if (next !== hold) {
        hold = next;
        heard = results;
        voice = voiceHeldStep(voice, results);
        continue;
      }
      heard = voiceUnheld(results, hold);
      const step = voiceStep(lines, voice, heard, { links });
      voice = step.voice;
      if (step.line >= 0) line = step.line;
      if (step.link) opened.push(step.link.key);
    }
    return { line, opened, voice };
  };
  // Reading line 7 aloud, still unfinished, when the reader scrolls back to line 3.
  const before = [said("one question keeps you focused"), said("you answer not recite short", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  assert.equal(moved.waiting, true);
  // The cue box opens and the old phrase goes on and finishes while it shows: held, never followed.
  const finished = [before[0], said("you answer not recite short lines")];
  const held = [
    [[before[0], said("you answer not recite short lines", false)], 0, true],
    [finished, 300, true],
  ];
  const quiet = run(moved, held);
  assert.deepEqual([quiet.line, quiet.opened], [-1, []], "nothing heard while the box shows is followed");
  // The box closes, a pause passes, and the reader goes on from line 3 in a new, still unfinished phrase.
  const after = [...held, [[...finished, said("hi im sam welcome the big show the demo site", false)], 300 + VOICE_PAUSE_MS, false]];
  const r = run(moved, after);
  assert.equal(r.line, 4, "the new phrase moves the line from where the reader scrolled to");
  assert.deepEqual(r.opened, ["demo"], "and its link label opens the link");
  // Scrolled by hand again while still held: the held results (the page keeps them as heard) are all
  // final, so there is no new wait, and the new phrase is followed from the second place.
  const again = voiceAt(quiet.voice, 6, 6, finished);
  assert.deepEqual([again.from, again.waiting], [2, false]);
  assert.equal(run(again, [[[...finished, said("one question keeps you", false)], 300 + VOICE_PAUSE_MS, false]]).line, 6);
  assert.match(readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8"), /voiceHeard = heard; script\.voice = voiceHeldStep\(script\.voice, heard\)/, "the page ends the wait on held events too");
  // Scrolled by hand while the box holds an unfinished phrase: a wait starts, and the held event that
  // finishes the phrase ends it, so the new phrase after the pause is followed from line 3.
  const start = voiceStep(lines, voiceStart(6), [before[0]]).voice;
  const during = [held[0], { scroll: 3 }];
  assert.equal(run(start, during).voice.waiting, true, "a hand scroll while the box holds an unfinished phrase waits");
  assert.deepEqual([run(start, [...during, held[1]]).voice.waiting, run(start, [...during, held[1]]).voice.from], [false, 2], "the held phrase finishing ends the wait");
  assert.deepEqual(run(start, [...during, ...after.slice(1)]).line, 4, "the new phrase after the pause is followed from line 3");
  // A held event with a result still unfinished keeps the wait: the words still being heard never count.
  assert.equal(voiceHeldStep(moved, held[0][0]), moved);
  // Without a hand scroll there is no wait to end.
  const plain = voiceStep(lines, voiceStart(0), [said("writing scripts takes")]).voice;
  assert.equal(voiceHeldStep(plain, [said("writing scripts takes"), said("one question")]), plain);
});

test("voice at the reading line: a new speech session after a hand scroll starts clean", () => {
  const before = [said("one question keeps you focused"), said("you answer not recite short", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  const fresh = voiceSession(moved);
  assert.deepEqual([fresh.follow, fresh.from, fresh.waiting], [followStart(3), 0, false]);
  assert.equal(voiceStep(lines, fresh, [said("hi im sam welcome the big", false)]).line, 4, "its results are followed from the new place at once");
});

test("app.js only feeds results in and draws: the follow decisions live here", () => {
  const app = readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8");
  for (const name of ["followWords", "heardLink", "followStart", "voiceStep"]) {
    assert.ok(!new RegExp(`\\b${name}\\(`).test(app), `app.js calls ${name} itself`);
  }
  assert.match(app, /\bownWordsStep\(/);
});

test("words heard while the Producer's cue box shows are never followed, also the rest of a phrase begun then", () => {
  // Feeds speech events as the page does: each is [results, time in ms, whether the box shows]. Returns
  // the line followed last and the links opened.
  const links = [{ label: "the demo site", key: "demo", url: "https://example.com/demo" }];
  const run = (events, voice = voiceStep(lines, voiceStart(0), [said("writing scripts takes")]).voice) => {
    let hold = VOICE_FREE;
    let line = voice.follow.line;
    const opened = [];
    for (const [results, now, showing] of events) {
      const next = voiceHeld(hold, results, now, showing);
      if (next !== hold) { hold = next; continue; }
      const step = voiceStep(lines, voice, voiceUnheld(results, hold), { links });
      voice = step.voice;
      if (step.line >= 0) line = step.line;
      if (step.link) opened.push(step.link.key);
    }
    return { line, opened };
  };
  const first = said("writing scripts takes");
  // The host reads the cue aloud while the box shows ("one question keeps you focused" is also a later
  // line); the box closes while that phrase is still heard, and the speech service ends it after: in one
  // result, split, split with its opening heard alone, or with words corrected. None of it is followed.
  const during = [[first, said("one question", false)], 0, true];
  const endings = [
    [[first, said("one question keeps you focused")]],
    [[first, said("one question"), said(" keeps you focused", false)], [first, said("one question"), said(" keeps you focused")]],
    [[first, said("one question")], [first, said("one question"), said("keeps you focused")]],
    [[first, said("won question keeps", false)], [first, said("one question keeps you focused")]],
  ];
  for (const ending of endings) {
    const events = [during, ...ending.map((results, i) => [results, 300 + i * 300, false])];
    assert.equal(run(events).line, 0, `the rest of the cue's phrase moves nothing: ${JSON.stringify(ending.at(-1).slice(1))}`);
    // After a pause the host goes on with the script in a new phrase: followed from where they were.
    const last = ending.at(-1);
    assert.equal(run([...events, [[...last, said("too long reading them")], 300 + ending.length * 300 + VOICE_PAUSE_MS, false]]).line, 1, "\"too long reading them\", after a pause, is line 1");
  }
  assert.ok(voiceStep(lines, voiceStart(0), [first, said("one question keeps you focused")]).line >= 6, "without the hold, the cue's words would jump far down the script");
  // Nothing heard while the box showed: nothing held.
  assert.equal(run([[[first, said("too long reading them")], 0, false]]).line, 1, "nothing held: followed at once");
  assert.deepEqual(voiceUnheld([first], VOICE_FREE), [first], "nothing held: nothing cut");
  // A link label said while the box showed opens nothing after it closes, finished or not then, nor
  // continued after it closed; a label said after a pause opens it.
  const label = [[said("show the demo", false)], 0, true];
  for (const tail of [[said("show the demo site")], [said("show the"), said("demo site")], [said("show the demo site"), said("now back", false)]]) {
    assert.deepEqual(run([label, [tail, 400, false]]).opened, [], `the cue's link label opens nothing: ${JSON.stringify(tail)}`);
  }
  assert.deepEqual(run([label, [[said("show the demo site")], 400, false], [[said("show the demo site"), said("now the demo site")], 400 + VOICE_PAUSE_MS, false]]).opened, ["demo"], "said again after a pause, it opens");
  // A gap between two speech result events is not a pause in speaking (the speech service can be slow):
  // while it has not finished the cue's phrase, the rest is held however late it comes, in one result,
  // split in two at once, or split with the rest still being heard. A pause counts from the phrase's end.
  const late = [
    [[first, said("one question"), said(" keeps you focused")]],
    [[first, said("one question"), said(" keeps you focused", false)], [first, said("one question"), said(" keeps you focused")]],
    [[first, said("one question keeps you focused")]],
  ];
  for (const ending of late) {
    const gap = VOICE_PAUSE_MS + 100;
    const events = [during, ...ending.map((results, i) => [results, gap * (i + 1), false])];
    const end = gap * ending.length;
    const last = ending.at(-1);
    assert.equal(run(events).line, 0, `the rest of the cue's phrase, come late, moves nothing: ${JSON.stringify(last.slice(1))}`);
    assert.equal(run([...events, [[...last, said("too long reading them")], end + VOICE_PAUSE_MS - 1, false]]).line, 0, "no pause yet since the phrase ended: still held");
    assert.equal(run([...events, [[...last, said("too long reading them")], end + VOICE_PAUSE_MS, false]]).line, 1, "a pause after the phrase ended: the next phrase is followed");
  }
  // Every result finished and then a pause: the hold is over (`hold` itself comes back), box closed or not before.
  const finished = voiceHeld(VOICE_FREE, [said("one question")], 0, true);
  assert.deepEqual(finished, { upTo: 1, at: 0, open: false });
  assert.equal(voiceHeld(finished, [said("one question"), said("too long reading them")], VOICE_PAUSE_MS, false), finished);
  // A new session (the service restarted) numbers its results from 0 again. Still within a pause of the
  // cue, its first words are held; after a pause they are followed.
  const hold = voiceHeld(VOICE_FREE, [said("one question", false)], 0, true);
  assert.deepEqual(hold, { upTo: 1, at: 0, open: true });
  const again = voiceHoldSession(finished, 400);
  assert.deepEqual(again, { upTo: 0, at: 0, open: false }, "a finished phrase: the pause still counts from its end");
  assert.deepEqual(voiceHeld(again, [said("keeps you focused")], 500, false), { upTo: 1, at: 500, open: false }, "a new session's first words within the pause are still held");
  assert.equal(voiceHeld(again, [said("too long reading them")], VOICE_PAUSE_MS, false), again, "a new session's first words after a pause are followed");
  // A session that ended with the cue's phrase unfinished: the phrase is taken as still spoken when the
  // next session starts, so the pause counts from there (the old session's unfinished result is gone).
  const cut = voiceHoldSession(hold, 1500);
  assert.deepEqual(cut, { upTo: 0, at: 1500, open: false });
  assert.notEqual(voiceHeld(cut, [said("keeps you focused")], 1500 + VOICE_PAUSE_MS - 1, false), cut, "the rest of the phrase, heard by the next session, is held");
  assert.equal(voiceHeld(cut, [said("too long reading them")], 1500 + VOICE_PAUSE_MS, false), cut, "after a pause the next session is followed");
  assert.deepEqual(voiceHoldSession(VOICE_FREE, 1500), VOICE_FREE, "nothing held: a new session holds nothing");
});

test("again only counts once, alone, after a pause before the first interim word", () => {
  const read = [said("start the camera")];
  const before = retakeHearing(null, read, 10);
  const event = (text, ms, final = true) => retakeHearing(before, [...read, said(text, final)], 10 + ms);
  assert.equal(event("try again", 1500).command, false);
  assert.equal(event("again tomorrow", 1500).command, false);
  assert.equal(event("again", 100).command, false);
  const slow = event("a", 100, false);
  assert.equal(retakeHearing(slow, [...read, said("again")], 2400).command, false, "late final is not a pause");
  const start = event("again", 1100, false);
  assert.ok(start.pending && !start.command);
  assert.equal(retakeHearing(start, [...read, said("again tomorrow")], 1200).command, false);
  const done = [...read, said("Again!")];
  const hit = retakeHearing(start, done, 1200);
  assert.ok(hit.command);
  assert.equal(retakeHearing(hit, done, 3000).command, false, "duplicate final");
  assert.equal(retakeHearing(before, [...read, said("start"), said("again")], 3000).command, false, "split in one event");
});

test("a retake goes back within its paragraph, across silent lines only", () => {
  // `script` is the section's lines from source line 2 on, as the "### INTRO" line is line 1.
  const back = (script, line) => retakeLines(parse(`### INTRO\n${script}`)[0].items, line);
  assert.deepEqual(back("One,\ntwo,\nthree.\nFour.", 4), [2, 3, 4], "the paragraph up to the spoken line, not past it");
  assert.deepEqual(back("One,\n[Face small]\n[Smile]\n- Docs: https://example.com\ntwo.", 6), [2, 6], "a camera cue, reminder and link line do not end it");
  assert.deepEqual(back("One.\n\nTwo.", 4), [4], "a blank line");
  assert.deepEqual(back("One.\n- a point\nTwo.", 4), [4], "a point");
  assert.deepEqual(back("One.\n[Your words: Why?]\nTwo.", 4), [4], "a question");
  assert.deepEqual(back("One.\n[Your words: Why?] Two.", 3), [3], "a question on the spoken line itself");
  assert.deepEqual(back("One.\nQL: Why?\nTwo.", 4), [4], "an old question");
  assert.deepEqual(back("One.\n#### Part\nTwo.", 4), [4], "a heading shown as text");
  assert.deepEqual(back("One:\n- a point\n- another point", 4), [4], "a point stands alone");
});

test("a retake starts at the last sentence actually spoken within this paragraph", () => {
  const text = ["It costs 3.50 today. Every time I start again,", "those words trip me up.", "What happens next?"];
  assert.deepEqual(retakeSentence(text, 0, 3), { line: 0, word: 0 });
  assert.deepEqual(retakeSentence(text, 1, 2), { line: 0, word: 5 });
  assert.deepEqual(retakeSentence(text, 1, 5), { line: 0, word: 5 });
  assert.deepEqual(retakeSentence(text, 2, 1), { line: 2, word: 0 });
  assert.deepEqual(retakeSentence(["Now: I know. “Who said that?”"], 0, 4), { line: 0, word: 2 });
});

test("the last matched word survives a long stumble, empty lines and a recognition restart", () => {
  const spoken = [["read", "that"], [], ["something", "new"]];
  const read = voiceStep(spoken, voiceStart(0), [said("read that"), said("um ".repeat(10))]).voice;
  assert.equal(read.follow.line, 2);
  assert.deepEqual(voiceSession(read).follow.last, { line: 0, word: 1 });
  assert.equal(voiceAt(read, 0).follow.last, undefined);
});

test("confirmation of unchanged speech does not eat the quiet before again", () => {
  const guess = retakeHearing(null, [said("blue mountains", false)], 200);
  const final = retakeHearing(guess, [said("Blue mountains.")], 900);
  assert.ok(retakeHearing(final, [said("Blue mountains."), said("again")], 1600).command);
  const changed = retakeHearing(guess, [said("blue mountains meet")], 900);
  assert.ok(!retakeHearing(changed, [said("blue mountains meet"), said("again")], 1600).command);
});

test("sentence breaks survive a line without words and non-Latin punctuation", () => {
  for (const fullStop of [".", "؟", "।"]) {
    assert.deepEqual(retakeSentence(["First" + fullStop, "🤔", "Start here."], 2, 1), { line: 2, word: 0 });
  }
});

test("retakes keep common abbreviations inside their sentence", () => {
  for (const text of ["I spoke to Dr. Smith about the camera.", "The U.S. launch is today.", "Ask Mr. Smith for help."]) {
    assert.deepEqual(retakeSentence([text], 0, speechWords(text).length), { line: 0, word: 0 }, text);
  }
});

test("a retake starts after a sentence that ends in an abbreviation (TOOLS-616)", () => {
  for (const [first, second] of [
    ["He moved to the U.S.", "Today we test the camera."],
    ["We start at 9 a.m.", "Then we record."],
    ["We start at 9 a.m.", "Please bring lights."],
    ["Doors open at 9 p.m.", "Canada is next."],
    ["He left the U.S.", "Don't follow him."],
    ["Dr. Smith moved to the U.S.", "Today he rests."],
    ["Bring lights, stands, etc.", "Canon cameras come later."],
    ["I met John Smith Jr.", "He makes lenses."],
    ["We live on Main St.", "It is quiet here."],
    ["She said “I left the U.S.”", "“We all did.”"],
  ]) {
    const start = { line: 0, word: speechWords(first).length }, text = `${first} ${second}`;
    assert.deepEqual(retakeSentence([text], 0, speechWords(text).length), start, text);
    assert.deepEqual(retakeSentence([first, second], 1, 2), { line: 1, word: 0 }, `${text} (two lines)`);
    assert.deepEqual(retakeSentence([text], 0, start.word), { line: 0, word: 0 }, `${text} (only the first is spoken)`);
  }
});

test("an abbreviation inside a sentence does not split a retake, also before a capital (TOOLS-616)", () => {
  for (const text of ["The U.S. Army tested it.", "She won the U.S. Open twice.",
    "Meet me at 9 a.m. Monday at the studio.", "The stream starts at 9 a.m. Eastern on my channel.", "Join at 6 p.m. CET for the talk.", "Sammy Davis Jr. Show reruns start now.",
    "We walked down St. James Street.", "It is Canon vs. The Others tonight.", "Use a light, e.g. The Panel, for this.", "Lights, stands, etc. are in the bag.",
    "I watched Dr. No again.", "P.S. We also have a podcast."]) {
    assert.deepEqual(retakeSentence([text], 0, speechWords(text).length), { line: 0, word: 0 }, text);
  }
});

test("a name or a digit after a dotted abbreviation counts as the same sentence, a best guess (TOOLS-616)", () => {
  for (const text of ["He moved to the U.S. Sarah stayed home.", "Doors open at 9 a.m. 200 people come."]) {
    assert.deepEqual(retakeSentence([text], 0, speechWords(text).length), { line: 0, word: 0 }, text);
  }
});

test("the matched interim place survives a recognition restart without confirming its words", () => {
  const lines = [speechWords("Alpha rivers cross the valley."), speechWords("Blue mountains meet the morning sky.")];
  const read = voiceStep(lines, voiceStart(0), [said("alpha rivers cross the valley"), said("blue mountains meet", false)]).voice;
  assert.deepEqual(read.heardPlace?.last, { line: 1, word: 2 });
  assert.deepEqual(read.follow.last, { line: 0, word: 4 });
  assert.deepEqual(voiceSession(read).heardPlace?.last, { line: 1, word: 2 });
  assert.deepEqual(voiceStep(lines, voiceSession(read), [said("um")]).voice.heardPlace?.last, { line: 1, word: 2 });
  assert.equal(voiceAt(read, 0).heardPlace, undefined, "moving the place clears the earlier matched words");
});
