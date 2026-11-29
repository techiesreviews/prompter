import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_SCRIPT, parse } from "../src/core.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { commonWord, followStart, followWords, heardLink, sameWord, speechWords, voiceAt, voiceHeld, voiceHoldSession, voiceSession, voiceStart, voiceStep, voiceUnheld, VOICE_FREE, VOICE_PAUSE_MS } from "../src/follow.mjs";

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
  assert.deepEqual(v0, { follow: followStart(0), final: 0, linkKey: "", linkAt: -1, skip: null, linkFrom: 0 });
  const first = voiceStep(lines, v0, [said("writing scripts takes too long"), said("reading them", false)]);
  assert.equal(first.voice.final, 1, "only the final result counts as followed");
  assert.deepEqual(first.voice.follow, followWords(lines, v0.follow, speechWords("writing scripts takes too long")), "the interim words are not kept");
  assert.equal(first.line, 1, "the line to mark includes the interim words");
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
  assert.deepEqual(voiceSession(v), { ...v, final: 0, linkAt: -1, skip: null, linkFrom: 0 });
  assert.equal(v.final, 6, "not changed in place");
});

test("voice at the reading line: a new line starts there, the same line keeps the place in it", () => {
  const v = { follow: { line: 4, word: 2, heard: [{ w: "sam", used: true }], moved: true }, final: 2, linkKey: "0:0", linkAt: 1 };
  assert.equal(voiceAt(v, 4), v, "still on the followed line: unchanged");
  assert.deepEqual(voiceAt(v, 6), { ...v, follow: followStart(6), skip: null, linkFrom: 2 }, "the results finished before the move open no link");
  assert.deepEqual(voiceAt(v, -1).follow, followStart(0), "before the first line counts as the first");
  assert.equal(voiceAt({ ...v, follow: followStart(0) }, -1).follow.line, 0);
  // Several lines on the row at the reading line (TOOLS-486): the followed one among them stays.
  assert.equal(voiceAt(v, 3, 5), v, "the followed line shares the row: unchanged");
  assert.deepEqual(voiceAt(v, 5, 7).follow, followStart(5), "not on that row: the first line on it");
  assert.deepEqual(voiceAt(v, 1, 3).follow, followStart(1));
});

// TOOLS-466: scrolled by hand while a phrase is still being heard. The speech service keeps that phrase as
// one unfinished result and sends all of it again with each new word, so its words from the old place were
// followed again from the new one and pulled the page back. Words heard before the hand scroll now count
// as heard: only words after it move the line.
test("voice at the reading line: words heard before a hand scroll never move the line from the new place", () => {
  // Reading line 7 ("You answer, not recite.") aloud, still unfinished, when the reader scrolls back to line 3.
  const before = [said("one question keeps you focused"), said("you answer not recite short", false)];
  const reading = voiceStep(lines, voiceStart(6), before).voice;
  assert.equal(reading.final, 1);
  const moved = voiceAt(reading, 3, 3, before);
  assert.deepEqual(moved.follow, followStart(3));
  assert.deepEqual(moved.skip, { from: 1, heard: [["you", "answer", "not", "recite", "short"]] }, "the five words of the unfinished result count as heard");
  // The same phrase goes on with one word: all of it names lines 7 and 8, but only "lines" came after the scroll.
  const goesOn = [said("one question keeps you focused"), said("you answer not recite short lines", false)];
  const on = voiceStep(lines, moved, goesOn);
  assert.equal(on.line, -1, "nothing heard after the scroll matches line 3: the page stays");
  // Without that, the whole phrase was followed again from line 3 and pulled the page back to line 8.
  assert.equal(voiceStep(lines, { ...moved, skip: null }, goesOn).line, 8);
  // The phrase ends (final): only its new words are followed, and the next words read from line 3 move on.
  const done = voiceStep(lines, on.voice, [said("one question keeps you focused"), said("you answer not recite short lines")]);
  assert.deepEqual([done.line, done.voice.final], [-1, 2]);
  const next = voiceStep(lines, done.voice, [said("one question keeps you focused"), said("you answer not recite short lines"), said("hi im sam welcome the big")]);
  assert.equal(next.line, 4, "goes on from the line the reader moved to");
});

test("voice at the reading line: a hand scroll skips only the words not yet followed", () => {
  const results = [said("writing scripts takes too long"), said("reading them", false)];
  const v = voiceStep(lines, voiceStart(0), results).voice;
  assert.deepEqual(voiceAt(v, 5, 5, results).skip, { from: 1, heard: [["reading", "them"]] }, "final results were followed already: only the unfinished one's words");
  assert.equal(voiceAt(v, 5, 5, [said("writing scripts takes too long")]).skip, null, "nothing unfinished: nothing skipped");
  assert.equal(voiceAt(v, 5).skip, null, "no results given: nothing skipped");
  assert.equal(voiceAt(v, 1, 1, results), v, "still on the followed line: unchanged, nothing skipped");
  // Each result keeps its own skipped words; a new speech session starts with none.
  const two = voiceAt(v, 5, 5, [...results, said("today a calmer", false)]);
  assert.deepEqual(two.skip, { from: 1, heard: [["reading", "them"], ["today", "a", "calmer"]] });
  assert.equal(voiceSession(two).skip, null, "a new session numbers its results from 0: nothing of the old one comes again");
  const later = voiceStep(lines, two, [said("writing scripts takes too long"), said("reading them"), said("today a calmer way now one question")]);
  assert.equal(later.voice.final, 3);
  assert.equal(later.line, 5, "the words after the skipped ones are followed from the new place");
});

// TOOLS-466 review: the unfinished phrase had marked the next line, and the reader scrolled back to the
// line still followed. That kept the place in it, but the phrase was then followed again and pulled the
// page forward to the line it had marked.
test("voice at the reading line: back on the followed line, the words that marked the next one are not followed again", () => {
  const results = [said("reading them looks stiff", false)];
  const v = voiceStep(lines, voiceStart(0), results);
  assert.equal(v.line, 2, "the unfinished phrase (all of line 1) marked line 2 while line 0 is still the one followed");
  const back = voiceAt(v.voice, 0, 0, results, 2);
  assert.equal(back.follow, v.voice.follow, "the place in the followed line is kept");
  assert.deepEqual(back.skip, { from: 0, heard: [["reading", "them", "looks", "stiff"]] });
  assert.equal(voiceStep(lines, back, results).line, -1, "the same phrase again does not move the page");
  assert.equal(voiceStep(lines, back, [said("reading them looks stiff today", false)]).line, -1, "one new word alone does not either");
  assert.equal(voiceAt(v.voice, 0, 0, results, 0), v.voice, "the marked line is the followed one: unchanged");
});

// TOOLS-466 review: the speech service can finish an unfinished phrase with fewer words than it had. The
// words skipped there must not spill over and swallow the next phrase, said after the scroll.
test("voice at the reading line: a skipped phrase finished shorter never swallows the next one", () => {
  const before = [said("writing scripts takes too long"), said("reading them looks stiff today", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(0), before).voice, 5, 5, before);
  const shorter = voiceStep(lines, moved, [said("writing scripts takes too long"), said("reading them looks")]);
  assert.equal(shorter.line, -1);
  const next = [said("writing scripts takes too long"), said("reading them looks"), said("one question each")];
  const read = voiceStep(lines, shorter.voice, next);
  assert.deepEqual(read.voice.follow, voiceStep(lines, { ...shorter.voice, skip: null }, next).voice.follow, "the next phrase is followed in full");
  assert.ok(read.line >= 5, `it moves on from line 5 (${read.line})`);
});

// TOOLS-466 review: the speech service can correct an unfinished phrase after the hand scroll, adding words
// in front of it ("well I mean …") or changing some. A count of words to leave out then left out the wrong
// ones, and the old words that slipped through pulled the page back to where they were said.
test("voice at the reading line: a phrase corrected after the hand scroll never moves the line with its old words", () => {
  // Reading line 7 aloud, unfinished, when the reader scrolls back to line 3.
  const before = [said("one question keeps you focused"), said("you answer not recite short lines", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  // Words put in front: the old ones are still there as one run, so they and all before them were said at the old place.
  const prefixed = [said("one question keeps you focused"), said("well i mean you answer not recite short lines", false)];
  assert.equal(voiceStep(lines, moved, prefixed).line, -1, "words added in front: the page stays");
  const plus = voiceStep(lines, moved, [said("one question keeps you focused"), said("well i mean you answer not recite short lines hi im sam welcome the big")]);
  assert.equal(plus.line, 4, "words said after the scroll, behind the corrected phrase, go on from the new place");
  // Old words changed: none of that result moves the line, also when it is finished.
  const changed = [said("one question keeps you focused"), said("you answered not recite short lines", false)];
  assert.equal(voiceStep(lines, moved, changed).line, -1, "a changed old word: the page stays");
  const done = voiceStep(lines, moved, [said("one question keeps you focused"), said("you answered not recite short lines")]);
  assert.deepEqual([done.line, done.voice.final], [-1, 2], "finished as changed: still nothing followed from it");
  const next = voiceStep(lines, done.voice, [said("one question keeps you focused"), said("you answered not recite short lines"), said("hi im sam welcome the big")]);
  assert.equal(next.line, 4, "the next phrase goes on from the new place");
});

// TOOLS-466 review: the speech service can send one unfinished phrase as two results and later move words
// from one into the other. Words left out per result then let old words through from the new place, and
// dropped the new word that took their place.
test("voice at the reading line: words the speech service moves between results after a hand scroll never come back", () => {
  const before = [said("one question keeps you focused"), said("you answer not", false), said("recite short", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  const merged = [said("one question keeps you focused"), said("you answer not recite short", false)];
  assert.equal(voiceStep(lines, moved, merged).line, -1, "the old words moved into one result: the page stays");
  const plus = [said("one question keeps you focused"), said("you answer not recite short", false), said("lines hi im sam welcome the big", false)];
  assert.equal(voiceStep(lines, moved, plus).line, 4, "only the words said after the scroll go on, from the new place");
  // Changed old words drop only the results there were at the scroll: a later one is all new.
  const changed = [said("one question keeps you focused"), said("you answered not", false), said("recite short", false), said("hi im sam welcome the big", false)];
  assert.equal(voiceStep(lines, moved, changed).line, 4, "a result begun after the scroll is followed in full");
});

// TOOLS-466 review: once the phrase heard at the scroll has finished, corrected, the words it had are
// never looked for in a later phrase: read again from the new place, they are followed in full.
test("voice at the reading line: a phrase finished with a correction after a hand scroll leaves the next phrase whole", () => {
  // Reading line 8 aloud, still unfinished, when the reader scrolls back to line 7 to say it again.
  const before = [said("one question keeps you focused"), said("you answer not recite"), said("short lines guide", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 7, 7, before);
  assert.deepEqual(moved.skip, { from: 2, heard: [["short", "lines", "guide"]] });
  const corrected = [...before.slice(0, 2), said("short lines guided")];
  const after = voiceStep(lines, moved, corrected);
  assert.equal(after.line, -1, "the corrected old phrase is still not followed");
  const again = [...corrected, said("you answer not recite short lines guide", false)];
  assert.equal(voiceStep(lines, after.voice, again).line, 8, "the same words said again from the new place go on from there");
});

// TOOLS-466 review: the phrase heard at the scroll finished shorter, and the words it dropped are said again
// as a new phrase from the new place: they cannot be told from the rest of the old phrase, so they wait,
// and the words behind them go on from the new place.
test("voice at the reading line: a phrase finished shorter after a hand scroll lets the words behind the old ones go on", () => {
  // "Reading them looks stiff." heard and "Hi, I'm Sam. Welcome." too, unfinished, when the reader scrolls to
  // Sam's line to say it properly.
  const before = [said("reading them looks stiff hi im sam welcome", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(1), before).voice, 3, 3, before);
  assert.deepEqual(moved.skip, { from: 0, heard: [["reading", "them", "looks", "stiff", "hi", "im", "sam", "welcome"]] });
  const shorter = [said("reading them looks stiff")];
  const after = voiceStep(lines, moved, shorter);
  assert.equal(after.line, -1, "the old phrase, finished shorter, is still not followed");
  // Finished as the first part of what was heard, the rest may still come in a later result: the same
  // words there are taken for the old phrase (the page waits rather than jump), and only words behind them count.
  const again = [...shorter, said("hi im sam welcome", false)];
  assert.equal(voiceStep(lines, after.voice, again).line, -1, "the words the old phrase had wait");
  const on = [...shorter, said("hi im sam welcome the big", false)];
  assert.equal(voiceStep(lines, after.voice, on).line, 4, "the words behind them go on from the new place");
});

// TOOLS-466 review: one unfinished result corrected, another one unchanged and going on: the new words
// of the unchanged one are followed.
test("voice at the reading line: a correction in one result after a hand scroll never drops the new words of another", () => {
  const results = [said("writing scripts takes too long"), said("reading them", false), said("today a calmer", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(0), results).voice, 5, 5, results);
  const on = [said("writing scripts takes too long"), said("reading those", false), said("today a calmer way now one question each", false)];
  assert.equal(voiceStep(lines, moved, on).line, 6, "the words after \"today a calmer\" go on from the new place");
});

// TOOLS-466 review: two unfinished results finished as one shorter one, and the same words said again as
// a new phrase from the new place: they are followed, never taken for the old phrase's words.
test("voice at the reading line: two results finished as one after a hand scroll leave the next phrase whole", () => {
  const before = [said("reading them", false), said("looks stiff", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(0), before).voice, 1, 1, before);
  assert.deepEqual(moved.skip, { from: 0, heard: [["reading", "them"], ["looks", "stiff"]] });
  const shorter = [said("reading them")];
  const after = voiceStep(lines, moved, shorter);
  assert.equal(after.line, -1, "the old phrase, finished shorter, is still not followed");
  const again = [...shorter, said("reading them", false), said("looks stiff", false)];
  assert.equal(voiceStep(lines, after.voice, again).line, 2, "the new phrase is followed in full from the new place");
  // An old phrase finished as several results stays one phrase: none of its words come back.
  const split = [said("reading them"), said("looks stiff")];
  assert.equal(voiceStep(lines, moved, split).line, -1, "finished as two results: still nothing followed");
  assert.equal(voiceStep(lines, moved, [said("reading them"), said("looks stiff today a calmer way now one question each", false)]).line, 6, "the words behind it go on from the new place");
});

// TOOLS-466 review: two unfinished results merged into one, finished with a correction, and the phrase said
// again from the new place: the new phrase is followed in full.
test("voice at the reading line: two results merged and finished corrected after a hand scroll leave the next phrase whole", () => {
  // Reading line 8 aloud, as two unfinished results, when the reader scrolls back to line 7 to say it again.
  const before = [said("one question keeps you focused"), said("you answer not recite"), said("short lines", false), said("guide", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 7, 7, before);
  assert.deepEqual(moved.skip, { from: 2, heard: [["short", "lines"], ["guide"]] });
  const merged = [...before.slice(0, 2), said("short lines guided")];
  const after = voiceStep(lines, moved, merged);
  assert.equal(after.line, -1, "the old phrase, corrected, is still not followed");
  const again = [...merged, said("you answer not recite short lines guide", false)];
  assert.equal(voiceStep(lines, after.voice, again).line, 8, "said again from the new place, it goes on from there");
});

// TOOLS-466 review: the first of two unfinished results corrected (a word put in front), the second one
// unchanged: its old words still never move the line.
test("voice at the reading line: a correction to one result after a hand scroll never lets the old words of the next through", () => {
  const before = [said("you answer not", false), said("recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  assert.deepEqual(moved.skip, { from: 0, heard: [["you", "answer", "not"], ["recite", "short", "lines", "guide", "your", "eyes"]] });
  for (const first of ["well you answer not", "you answer"]) {
    const corrected = [said(first), said("recite short lines guide your eyes", false)];
    assert.equal(voiceStep(lines, moved, corrected).line, -1, `"${first}": the page stays`);
  }
});

// TOOLS-466 review: two unfinished results, the old phrase finished as just the first, and the second one's
// words said again as a new phrase: once a result has gone, a result in its place is new.
test("voice at the reading line: a result gone after a hand scroll comes back as a new phrase, followed", () => {
  const before = [said("reading them", false), said("looks stiff", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(0), before).voice, 1, 1, before);
  const shorter = voiceStep(lines, moved, [said("reading them")]);
  assert.equal(shorter.line, -1, "the old phrase, finished shorter, is still not followed");
  assert.deepEqual(shorter.voice.skip, { from: 0, heard: [["reading", "them", "looks", "stiff"]], end: 1 }, "the gone result's words go with the one before, and the finished phrase ends there");
  const next = voiceStep(lines, shorter.voice, [said("reading them"), said("looks stiff today", false)]);
  assert.equal(next.line, 2, "the new phrase is followed from the new place");
});

// TOOLS-466 review: one unfinished result at the scroll, split by the speech service into a finished first
// part and an unfinished rest: the rest is still the old phrase, and only words behind it count.
test("voice at the reading line: one result split in two after a hand scroll never lets its old words through", () => {
  const before = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  const split = [said("you answer not"), said("recite short lines guide your eyes", false)];
  const after = voiceStep(lines, moved, split);
  assert.equal(after.line, -1, "the old words, split, do not move the page");
  const on = [said("you answer not"), said("recite short lines guide your eyes hi im sam welcome the big", false)];
  assert.equal(voiceStep(lines, after.voice, on).line, 4, "the words behind them go on from the new place");
});

// TOOLS-466 review: a result there was at the scroll, still unfinished, with its first word changed: still
// the old phrase until every result has finished.
test("voice at the reading line: a changed first word in an old result after a hand scroll never lets its words through", () => {
  const before = [said("you answer not", false), said("recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), before).voice, 3, 3, before);
  const changed = voiceStep(lines, moved, [said("you answer not"), said("please recite short lines guide your eyes", false)]);
  assert.equal(changed.line, -1, "the corrected old words do not move the page");
  const done = voiceStep(lines, changed.voice, [said("you answer not"), said("please recite short lines guide your eyes")]);
  assert.equal(done.line, -1);
  const next = voiceStep(lines, done.voice, [said("you answer not"), said("please recite short lines guide your eyes"), said("hi im sam welcome the big", false)]);
  assert.equal(next.line, 4, "the next phrase goes on from the new place");
});

// TOOLS-466 review: words moved from one old result into the one before, or put in front of one, and an
// old phrase finished as its first part with the rest in a later event: still the old phrase.
test("voice at the reading line: old words moved, put in front or finished in parts after a hand scroll never move the line", () => {
  const two = [said("you answer not", false), said("recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), two).voice, 3, 3, two);
  assert.equal(voiceStep(lines, moved, [said("you answer not recite"), said("short lines guide your eyes", false)]).line, -1, "a word moved into the result before");
  assert.equal(voiceStep(lines, moved, [said("you answer not"), said("well recite short lines guide your eyes", false)]).line, -1, "a word put in front");
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const movedOne = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const first = voiceStep(lines, movedOne, [said("you answer not")]);
  assert.equal(first.line, -1);
  const rest = voiceStep(lines, first.voice, [said("you answer not"), said("recite short lines guide your eyes", false)]);
  assert.equal(rest.line, -1, "the rest in a later event is still the old phrase");
  const on = voiceStep(lines, rest.voice, [said("you answer not"), said("recite short lines guide your eyes hi im sam welcome the big", false)]);
  assert.equal(on.line, 4, "the words behind it go on from the new place");
});

// TOOLS-466 review: one old result split in two and corrected: the rest of the heard words in the newer
// result, still growing, corrected or finished, never move the line.
test("voice at the reading line: an old result split and corrected after a hand scroll never lets its rest through", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  for (const rest of ["recite short", "recite short lines guide your eyes", "recite short lines guided your eyes", "well recite short lines guide your eyes"]) {
    assert.equal(voiceStep(lines, moved, [said("you answered not"), said(rest, false)]).line, -1, `"${rest}" stays`);
  }
  const done = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes")]);
  assert.equal(done.line, -1, "finished: still nothing followed");
  const next = voiceStep(lines, done.voice, [said("you answered not"), said("recite short lines guide your eyes"), said("hi im sam welcome the big", false)]);
  assert.equal(next.line, 4, "the next phrase goes on from the new place");
  const on = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes hi im sam welcome the big", false)]);
  assert.equal(on.line, 4, "words behind the rest go on from the new place");
  // The corrected first part finished on its own, the rest coming in a later event: it still waits.
  const first = voiceStep(lines, moved, [said("you answered not")]);
  assert.equal(first.line, -1);
  assert.equal(voiceStep(lines, first.voice, [said("you answered not"), said("recite short lines guide your eyes", false)]).line, -1, "the rest, later: stays");
  assert.equal(voiceStep(lines, first.voice, [said("you answered not"), said("hi im sam welcome the big", false)]).line, 4, "a new phrase instead is followed");
});

// TOOLS-466 review: a new phrase after an old one finished shorter than it was heard is followed, also when
// it has two of the old phrase's words in a row further on.
// TOOLS-466 review: the old phrase finished (corrected) in the same event as a new phrase begins is followed
// just as when the two come in separate events.
test("voice at the reading line: an old phrase finishing in the same event as a new one begins lets the new one go on", () => {
  const one = [said("reading them looks stiff", false)];
  // Heard while the page was on line 0, then scrolled to line 1 (Reading them looks stiff) to say it again.
  const moved = voiceAt(voiceStep(lines, voiceStart(0), one).voice, 1, 1, one);
  assert.ok(moved.skip);
  const apart = voiceStep(lines, voiceStep(lines, moved, [said("reading those looks stiff")]).voice, [said("reading those looks stiff"), said("reading them looks stiff", false)]);
  const together = voiceStep(lines, moved, [said("reading those looks stiff"), said("reading them looks stiff", false)]);
  assert.ok(apart.line >= 2, `apart: followed (${apart.line})`);
  assert.equal(together.line, apart.line, "together: the same");
});

// TOOLS-466 review: a newer result once taken for the rest of the old phrase stays part of it when the
// service corrects its first words.
test("voice at the reading line: a split-off rest corrected at its front after a hand scroll stays left out", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes", false)]);
  assert.equal(split.line, -1);
  const fixed = voiceStep(lines, split.voice, [said("you answered not"), said("recited shorter lines guide your eyes", false)]);
  assert.equal(fixed.line, -1, "corrected at its front: still left out");
  const done = voiceStep(lines, fixed.voice, [said("you answered not"), said("recited shorter lines guide your eyes")]);
  assert.equal(done.line, -1, "and once finished");
  const next = voiceStep(lines, done.voice, [said("you answered not"), said("recited shorter lines guide your eyes"), said("hi im sam welcome the big", false)]);
  assert.equal(next.line, 4, "the next phrase goes on from the new place");
});

// TOOLS-466 review: an old phrase finished with a word left out inside it has ended; the same phrase said
// again after it is followed, not taken for its rest.
test("voice at the reading line: an old phrase finished with a word left out lets the same phrase said again go on", () => {
  const one = [said("hi im sam welcome", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(5), one).voice, 3, 3, one);
  assert.ok(moved.skip);
  const fixed = voiceStep(lines, moved, [said("hi sam welcome")]);
  assert.equal(fixed.line, -1);
  for (const final of [false, true]) {
    const again = [said("hi sam welcome"), said("hi im sam welcome", final)];
    const apart = voiceStep(lines, fixed.voice, again);
    assert.ok((final ? apart.voice.follow.line : apart.line) >= 4, `apart, ${final ? "final" : "unfinished"}: followed (${apart.line})`);
    const together = voiceStep(lines, moved, again);
    assert.ok((final ? together.voice.follow.line : together.line) >= 4, `together, ${final ? "final" : "unfinished"}: followed (${together.line})`);
  }
});

// TOOLS-466 review: the last word corrected when the old phrase finished: it has ended all the same.
test("voice at the reading line: an old phrase finished with its last word corrected lets the same sentence said again go on", () => {
  const two = ["Bright lights shine.", "Camera stays steady.", "Then we start."].map(speechWords);
  const one = [said("bright lights shine", false)];
  const moved = voiceAt(voiceStep(two, voiceStart(1), one).voice, 0, 0, one);
  assert.ok(moved.skip);
  const fixed = voiceStep(two, moved, [said("bright lights shined")]);
  assert.equal(fixed.line, -1);
  for (const final of [false, true]) {
    const again = [said("bright lights shined"), said("bright lights shine", final)];
    for (const [how, step] of [["apart", voiceStep(two, fixed.voice, again)], ["together", voiceStep(two, moved, again)]]) {
      assert.equal(final ? step.voice.follow.line : step.line, 1, `${how}, ${final ? "final" : "unfinished"}: on to line 1`);
    }
  }
});

// TOOLS-466 review: the rest split off with its first two words corrected, in the first event after the move.
test("voice at the reading line: a rest split off with its front corrected at once after a hand scroll stays left out", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recited shorter lines guide your eyes", false)]);
  assert.equal(split.line, -1);
  const done = voiceStep(lines, split.voice, [said("you answered not"), said("recited shorter lines guide your eyes")]);
  assert.equal(done.line, -1, "once finished too");
  const next = voiceStep(lines, done.voice, [said("you answered not"), said("recited shorter lines guide your eyes"), said("hi im sam welcome the big", false)]);
  assert.equal(next.line, 4, "the next phrase goes on from the new place");
});

// TOOLS-466 review: the old phrase finished with its last heard word changed and the next phrase taken at
// first for its rest: once the service corrects it to words the old phrase never had, it is followed.
test("voice at the reading line: a new phrase starting like the old one's last word is followed after the old one finished", () => {
  const one = [said("one question keeps you focus it", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 7, 7, one);
  const first = voiceStep(lines, moved, [said("one question keeps you focused"), said("it", false)]);
  const fixed = voiceStep(lines, first.voice, [said("one question keeps you focused"), said("you answer not recite", false)]);
  assert.ok(fixed.line >= 7, `the new phrase is followed (${fixed.line})`);
});

// TOOLS-466 review: a rest taken for the old phrase, then corrected inside: its old words stay left out.
test("voice at the reading line: a split-off rest corrected inside after a hand scroll never moves the line", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes", false)]);
  assert.equal(split.line, -1);
  for (const final of [false, true]) {
    const fixed = voiceStep(lines, split.voice, [said("you answered not"), said("recite shorter lines guided your eyes", final)]);
    assert.equal(fixed.line, -1, `corrected inside, ${final ? "final" : "unfinished"}: stays`);
    assert.equal(voiceStep(lines, moved, [said("you answered not"), said("recite shorter lines guided your eyes", final)]).line, -1, `the same in the first event, ${final ? "final" : "unfinished"}`);
  }
  const done = voiceStep(lines, split.voice, [said("you answered not"), said("recite shorter lines guided your eyes")]);
  const next = voiceStep(lines, done.voice, [said("you answered not"), said("recite shorter lines guided your eyes"), said("hi im sam welcome the big", false)]);
  assert.equal(next.line, 4, "new speech goes on from the new place");
});

// TOOLS-466 review: a split-off rest that grows one word at a time is judged only once it has words enough.
test("voice at the reading line: a split-off rest growing word by word after a hand scroll stays left out", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  for (const [first, grown] of [["recited", "recited shorter lines guide your eyes"], ["well", "well recite short lines guide your eyes"], ["recited shorter", "recited shorter lines guide your eyes"]]) {
    const a = voiceStep(lines, moved, [said("you answered not"), said(first, false)]);
    assert.equal(a.line, -1, `"${first}"`);
    const b = voiceStep(lines, a.voice, [said("you answered not"), said(grown, false)]);
    assert.equal(b.line, -1, `"${grown}"`);
    const c = voiceStep(lines, b.voice, [said("you answered not"), said(grown), said("hi im sam welcome the big")]);
    assert.equal(c.line, 4, `new speech after "${grown}" goes on from the new place`);
  }
  let step = moved;
  for (const grown of ["recited", "recited shorter", "recited shorter lines", "recited shorter lines guide", "recited shorter lines guide your", "recited shorter lines guide your eyes"]) {
    assert.equal(voiceStep(lines, moved, [said("you answered not"), said(grown, false)]).line, -1, `"${grown}" at once`);
    const next = voiceStep(lines, step, [said("you answered not"), said(grown, false)]);
    assert.equal(next.line, -1, `"${grown}" word by word`);
    step = next.voice;
  }
  const d = voiceStep(lines, moved, [said("you answered not"), said("hi im sam welcome the big")]);
  assert.equal(d.line, 4, "a finished new phrase still ends the old one");
});

// TOOLS-466 review: a rest taken for the old phrase keeps its size, whatever the service corrects in it.
test("voice at the reading line: a split-off rest corrected at its end after a hand scroll never moves the line", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 8, 8, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes", false)]);
  assert.equal(split.line, -1);
  for (const final of [false, true]) {
    const fixed = voiceStep(lines, split.voice, [said("you answered not"), said("recite short lines guided your eye", final)]);
    assert.equal(fixed.line, -1, `corrected at its end, ${final ? "final" : "unfinished"}: stays`);
  }
});

// TOOLS-466 review: new words behind a rest taken for the old phrase stay followed, a pair said again in them too.
test("voice at the reading line: new words behind a split-off rest stay followed when they repeat an old pair", () => {
  const five = ["Look at the light soft.", "Then a pause here.", "Try a new angle now.", "Look at the light again.", "The end comes soon."].map(speechWords);
  const one = [said("look at the light soft", false)];
  const moved = voiceAt(voiceStep(five, voiceStart(0), one).voice, 2, 2, one);
  const split = voiceStep(five, moved, [said("look at"), said("the light soft", false)]);
  assert.equal(split.line, -1);
  for (const final of [false, true]) {
    const more = voiceStep(five, split.voice, [said("look at"), said("the lights soft try a new angle now look at the light again", final)]);
    assert.ok(more.line >= 3, `the new words are followed past a repeated old pair, ${final ? "final" : "unfinished"}`);
  }
});

// TOOLS-466 review: a rest taken for the old phrase stays left out when the result before it finishes corrected.
test("voice at the reading line: a split-off rest stays left out when the front finishes corrected", () => {
  const four = ["We test the camera.", "Bright camera lights stay soft.", "Then we start the show.", "Hi there friends."].map(speechWords);
  const one = [said("we test the camera bright camera lights", false)];
  const moved = voiceAt(voiceStep(four, voiceStart(0), one).voice, 2, 2, one);
  const split = voiceStep(four, moved, [said("we test the camera", false), said("bright camera lights", false)]);
  assert.equal(split.line, -1);
  const fixed = voiceStep(four, split.voice, [said("we test the camera lights"), said("bright camera lights", false)]);
  assert.equal(fixed.line, -1, "the front finishing corrected moves nothing");
  for (const final of [false, true]) {
    const both = voiceStep(four, moved, [said("we test the camera lights"), said("bright camera lights", final)]);
    assert.equal(both.line, -1, `corrected and split in one event, ${final ? "final" : "unfinished"}: moves nothing`);
  }
  const done = voiceStep(four, fixed.voice, [said("we test the camera lights"), said("bright camera lights")]);
  assert.equal(done.line, -1, "the rest finishing moves nothing");
  const next = voiceStep(four, done.voice, [said("we test the camera lights"), said("bright camera lights"), said("then we start the show hi there", false)]);
  assert.equal(next.line, 3, "new speech goes on from the new place");
});

// TOOLS-466 review: a split-off rest with a word dropped and one corrected is still the old phrase's rest.
test("voice at the reading line: a split-off rest with a word dropped and corrected after a hand scroll stays left out", () => {
  const four = ["Hi there friends.", "We test the camera.", "Bright camera lights stay soft.", "Then we start the show."].map(speechWords);
  const one = [said("we test the camera bright camera lights stay soft", false)];
  const moved = voiceAt(voiceStep(four, voiceStart(1), one).voice, 0, 0, one);
  for (const final of [false, true]) {
    const split = voiceStep(four, moved, [said("we test the camera bright"), said("lights stays soft", final)]);
    assert.equal(split.line, -1, `split and corrected, ${final ? "final" : "unfinished"}: stays`);
  }
  const done = voiceStep(four, moved, [said("we test the camera bright"), said("lights stays soft")]);
  const next = voiceStep(four, done.voice, [said("we test the camera bright"), said("lights stays soft"), said("hi there friends we test", false)]);
  assert.equal(next.line, 1, "new speech goes on from the new place");
});

// TOOLS-466 review: a split-off rest that finishes with its last words dropped still ends the old phrase.
test("voice at the reading line: a split-off rest finished short still ends the old phrase", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes", false)]);
  const short = voiceStep(lines, split.voice, [said("you answered not"), said("recite short lines guide")]);
  assert.equal(short.line, -1);
  const hi = voiceStep(lines, short.voice, [said("you answered not"), said("recite short lines guide"), said("hi im sam welcome")]);
  assert.notEqual(hi.voice.skip?.end, undefined, "the old phrase has ended");
  const next = voiceStep(lines, hi.voice, [said("you answered not"), said("recite short lines guide"), said("hi im sam welcome"), said("your eyes see the big idea", false)]);
  assert.equal(next.line, 5, "a new phrase starting with the old dropped words is followed");
});

// TOOLS-466 review: a rest taken for the old phrase that the service shortens lets new words behind it through.
test("voice at the reading line: new words behind a shortened split-off rest are followed", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 4, 4, one);
  const split = voiceStep(lines, moved, [said("you answered not"), said("recite short lines guide your eyes", false)]);
  assert.equal(split.line, -1);
  for (const final of [false, true]) {
    const short = voiceStep(lines, split.voice, [said("you answered not"), said("recite short lines the big idea", final)]);
    assert.equal(short.line, 5, `"the big idea" is followed, ${final ? "final" : "unfinished"}`);
  }
});

// TOOLS-466 review: a finished rest and a finished new phrase in one event: the new phrase is followed whole.
test("voice at the reading line: a finished rest and a new phrase in one event end the old phrase", () => {
  const one = [said("you answer not recite short lines guide your eyes", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const r = voiceStep(lines, moved, [said("you answered not"), said("recite short lines"), said("well then so guide your eyes")]);
  assert.equal(r.voice.skip.end, 2, "the old phrase ends after its rest");
  assert.equal(r.line, 8, "the new phrase is followed whole");
});

// TOOLS-466 second look (PR #74): a link label heard before a hand scroll never opens its link after it.
test("voice at the reading line: a link label heard before a hand scroll opens nothing until said again", () => {
  const report = [{ key: "s:9", label: "Annual report", url: "https://report.test/" }];
  const one = [said("reading them looks stiff annual report", false)];
  const start = voiceStep(lines, voiceStart(1), one);
  assert.equal(start.link, null, "no link there yet");
  const moved = voiceAt(start.voice, 6, 6, one);
  for (const final of [false, true]) {
    const old = voiceStep(lines, moved, [said("reading them looks stiff annual report", final)], { links: report });
    assert.equal(old.link, null, `the old words open nothing, ${final ? "final" : "unfinished"}`);
  }
  const again = voiceStep(lines, voiceStep(lines, moved, [said("reading them looks stiff annual report")], { links: report }).voice,
    [said("reading them looks stiff annual report"), said("annual report", false)], { links: report });
  assert.equal(again.link?.url, "https://report.test/", "said again, it opens");
});

// TOOLS-466 second look (PR #77): a label finished before the hand scroll was still among the last three
// results, so any new word after the scroll opened its link.
test("voice at the reading line: a link label finished before a hand scroll opens nothing after it", () => {
  const report = [{ key: "s:9", label: "Annual report", url: "https://report.test/" }];
  const one = [said("reading them looks stiff annual report")];
  const start = voiceStep(lines, voiceStart(1), one);
  assert.equal(start.link, null, "no link there yet");
  const moved = voiceAt(start.voice, 6, 6, one);
  for (const final of [false, true]) {
    const other = voiceStep(lines, moved, [...one, said("another", final)], { links: report });
    assert.equal(other.link, null, `a new word after the scroll opens nothing, ${final ? "final" : "unfinished"}`);
  }
  const quiet = voiceStep(lines, moved, [...one, said("another")], { links: report });
  const again = voiceStep(lines, quiet.voice, [...one, said("another"), said("annual report", false)], { links: report });
  assert.equal(again.link?.url, "https://report.test/", "said again after the scroll, it opens");
  assert.equal(voiceSession(moved).linkFrom, 0, "a new session numbers its results from 0 again");
  // A label begun before the scroll and ended after it opens nothing either.
  const half = [said("reading them looks stiff annual")];
  const cut = voiceAt(voiceStep(lines, voiceStart(1), half).voice, 6, 6, half);
  assert.equal(voiceStep(lines, cut, [...half, said("report", false)], { links: report }).link, null, "its first word came before the scroll");
  assert.equal(voiceStep(lines, cut, [...half, said("report"), said("annual report", false)], { links: report }).link?.url, "https://report.test/");
  // A second scroll in the same session leaves out what was finished before it too.
  const twice = [...one, said("another")];
  const later = [...twice, said("short lines annual report")];
  const second = voiceStep(lines, voiceStep(lines, moved, twice).voice, later).voice;
  const again2 = voiceAt(second, 2, 2, later);
  assert.equal(again2.linkFrom, 3);
  assert.equal(voiceStep(lines, again2, [...later, said("another")], { links: report }).link, null, "the label before the second scroll opens nothing");
});

// TOOLS-466 second look (PR #77): the speech service split the phrase heard at the scroll and dropped a
// word before its last one ("today we check the wordfence" into "today we check" and "wordfence").
test("voice at the reading line: one old word split off with the word before it dropped never moves the line or opens a link", () => {
  const wf = ["Today we check the wordfence.", "Then a short break.", "Wordfence.", "It blocks bad logins."].map(speechWords);
  const links = [{ key: "s:2", label: "Wordfence", url: "https://wordfence.test/" }];
  const one = [said("today we check the wordfence", false)];
  const moved = voiceAt(voiceStep(wf, voiceStart(0), one).voice, 2, 2, one);
  for (const final of [false, true]) {
    const split = voiceStep(wf, moved, [said("today we check"), said("wordfence", final)], { links });
    assert.equal(split.line, -1, `the old word moves nothing, ${final ? "final" : "unfinished"}`);
    assert.equal(split.link, null, `and opens nothing, ${final ? "final" : "unfinished"}`);
  }
  const done = voiceStep(wf, moved, [said("today we check"), said("wordfence")], { links });
  const next = voiceStep(wf, done.voice, [said("today we check"), said("wordfence"), said("wordfence it blocks bad", false)], { links });
  assert.equal(next.line, 3, "new speech goes on from the new place");
  assert.equal(next.link?.url, "https://wordfence.test/", "and the label said again opens its link");
  // The trade-off: a new phrase that starts with that word before the old phrase has ended loses that word
  // (and any more of its first words that go on with the old phrase); the words after them are followed.
  const on = voiceStep(wf, moved, [said("today we check"), said("wordfence it blocks bad", false)], { links });
  assert.equal(on.line, 3, "the words after it move the line");
  assert.equal(on.link, null, "the word taken as old opens nothing");
});

// TOOLS-466 review: one common word ("to") where the old phrase finished short is too little to take a new
// phrase for its rest.
test("voice at the reading line: a new phrase starting with a common word after the old one finished short is followed", () => {
  const parts = ["Hi there friends.", "And then we go to the next part.", "Here is the plan.", "To begin with the next slide."].map(speechWords);
  const one = [said("and then we go to the next part", false)];
  const moved = voiceAt(voiceStep(parts, voiceStart(1), one).voice, 3, 3, one);
  const step = voiceStep(parts, moved, [said("and then we go"), said("to begin with the next slide")]);
  assert.equal(step.line, 3, "followed from the new place");
  assert.equal(step.voice.follow.word, 6, "all of its words");
});

// TOOLS-466 second look (PR #77): the split-off rest of the old phrase corrected at its last word.
test("voice at the reading line: a split-off rest with its last old word corrected after a hand scroll never moves the line or opens a link", () => {
  const ar = ["We test the annual report.", "Then a short break.", "Annual review.", "It shows the year."].map(speechWords);
  const links = [{ key: "s:2", label: "Review", url: "https://review.test/" }];
  const one = [said("we test the annual report", false)];
  const moved = voiceAt(voiceStep(ar, voiceStart(0), one).voice, 2, 2, one);
  const split = voiceStep(ar, moved, [said("we test the"), said("annual report", false)], { links });
  assert.equal(split.line, -1);
  for (const final of [false, true]) {
    const fixed = voiceStep(ar, split.voice, [said("we test the"), said("annual review", final)], { links });
    assert.equal(fixed.line, -1, `corrected, ${final ? "final" : "unfinished"}: moves nothing`);
    assert.equal(fixed.link, null, `and opens nothing, ${final ? "final" : "unfinished"}`);
  }
  const done = voiceStep(ar, split.voice, [said("we test the"), said("annual review")], { links });
  const next = voiceStep(ar, done.voice, [said("we test the"), said("annual review"), said("annual review it shows", false)], { links });
  assert.equal(next.line, 3, "new speech goes on from the new place");
  assert.equal(next.link?.url, "https://review.test/", "and the label said again opens its link");
});

// TOOLS-466 second look (PR #77, round 4): the split-off rest of the old phrase is its last word alone, and the
// service then corrects that word, so none of the heard words is left in it.
test("voice at the reading line: a one-word split-off rest corrected after a hand scroll never moves the line or opens a link", () => {
  const ar = ["We test the annual report.", "Then a short break.", "Review.", "It shows the year."].map(speechWords);
  const links = [{ key: "s:2", label: "Review", url: "https://review.test/" }];
  const one = [said("we test the annual report", false)];
  const moved = voiceAt(voiceStep(ar, voiceStart(0), one).voice, 2, 2, one);
  const split = voiceStep(ar, moved, [said("we test the annual"), said("report", false)], { links });
  assert.equal(split.line, -1);
  assert.equal(split.link, null);
  for (const final of [false, true]) {
    const fixed = voiceStep(ar, split.voice, [said("we test the annual"), said("review", final)], { links });
    assert.equal(fixed.line, -1, `corrected, ${final ? "final" : "unfinished"}: moves nothing`);
    assert.equal(fixed.link, null, `and opens nothing, ${final ? "final" : "unfinished"}`);
  }
  const done = voiceStep(ar, split.voice, [said("we test the annual"), said("review")], { links });
  const next = voiceStep(ar, done.voice, [said("we test the annual"), said("review"), said("review", false)], { links });
  assert.equal(next.line, 3, "the word said anew is followed: its one-word line is said whole");
  assert.equal(next.link?.url, "https://review.test/", "and opens its link");
});

// TOOLS-466 second look (PR #77): the old phrase finished with a filler in place of its last word, which the
// service then sends as a result of its own.
test("voice at the reading line: an old phrase finished with a filler and its last word split off never moves the line or opens a link", () => {
  const ar = ["We test the annual report.", "Then a short break.", "Report.", "It shows the year."].map(speechWords);
  const links = [{ key: "s:2", label: "Report", url: "https://report.test/" }];
  const one = [said("we test the annual report", false)];
  const moved = voiceAt(voiceStep(ar, voiceStart(0), one).voice, 2, 2, one);
  for (const final of [false, true]) {
    const split = voiceStep(ar, moved, [said("we test the annual um"), said("report", final)], { links });
    assert.equal(split.line, -1, `the old word moves nothing, ${final ? "final" : "unfinished"}`);
    assert.equal(split.link, null, `and opens nothing, ${final ? "final" : "unfinished"}`);
  }
  const done = voiceStep(ar, moved, [said("we test the annual um"), said("report")], { links });
  const next = voiceStep(ar, done.voice, [said("we test the annual um"), said("report"), said("report it shows", false)], { links });
  assert.equal(next.line, 3, "new speech goes on from the new place");
  assert.equal(next.link?.url, "https://report.test/", "and the label said again opens its link");
});

// TOOLS-466 review: a label in the phrase heard at the scroll, corrected by the service afterwards.
test("voice at the reading line: a label in a phrase corrected after a hand scroll opens nothing", () => {
  const report = [{ key: "s:9", label: "Annual report", url: "https://report.test/" }];
  const one = [said("reading them looks stiff annual report", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(1), one).voice, 6, 6, one);
  for (const final of [false, true]) {
    const fixed = voiceStep(lines, moved, [said("reading those looks stiff annual report", final)], { links: report });
    assert.equal(fixed.link, null, `corrected, ${final ? "final" : "unfinished"}: opens nothing`);
  }
});

test("voice at the reading line: a new phrase sharing a word pair with the old one after a hand scroll is followed", () => {
  const one = [said("one question keeps you focus it", false)];
  const moved = voiceAt(voiceStep(lines, voiceStart(6), one).voice, 3, 3, one);
  const start = voiceStep(lines, moved, [said("one question keeps you focused"), said("hi im sam welcome the big idea", false)]);
  assert.ok(start.line >= 4, `followed from the new place (${start.line})`);
  const grown = voiceStep(lines, start.voice, [said("one question keeps you focused"), said("hi im sam welcome the big idea one question", false)]);
  assert.ok(grown.line >= 4, `still followed as it grows (${grown.line})`);
  const done = voiceStep(lines, grown.voice, [said("one question keeps you focused"), said("hi im sam welcome the big idea one question")]);
  assert.ok(done.voice.follow.line >= 4, `and once finished (${done.voice.follow.line})`);
});

test("voice at the reading line: a new sentence sharing a common pair with an old one finished shorter is followed", () => {
  const cam = ["Today we are testing the camera.", "It sits on a small arm.", "See how close we are.", "The light stays soft."].map(speechWords);
  const one = [said("today we are testing the camera", false)];
  const moved = voiceAt(voiceStep(cam, voiceStart(0), one).voice, 2, 2, one);
  for (const final of [false, true]) {
    const step = voiceStep(cam, moved, [said("today we test the camera"), said("see how close we are", final)]);
    assert.ok(step.line >= 2 && (final ? step.voice.follow.line : step.line) >= 2, `followed from the new place (${final ? "final" : "interim"}: ${step.line})`);
    assert.notEqual(step.line, -1);
  }
  const more = voiceStep(cam, moved, [said("today we test the camera"), said("see how close we are the light", false)]);
  assert.equal(more.line, 3, "and on to the next line");
});

test("app.js only feeds results in and draws: the follow decisions live here", () => {
  const app = readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8");
  for (const name of ["followWords", "heardLink", "followStart"]) {
    assert.ok(!new RegExp(`\\b${name}\\(`).test(app), `app.js calls ${name} itself`);
  }
  assert.match(app, /\bvoiceStep\(/);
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
