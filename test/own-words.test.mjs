// [Your words: …] reminders: where voice follow stops, and what takes the reader on (TOOLS-577).
import test from "node:test";
import assert from "node:assert/strict";
import { speechWords, voiceStart } from "../src/follow.mjs";
import { goOnWords, ownWordsState, ownWordsStep, sameStop, stopAhead, voiceGoOn } from "../src/own-words.mjs";

const final = (transcript) => ({ transcript, isFinal: true });
const interim = (transcript) => ({ transcript, isFinal: false });

/** A script of spoken lines with stops before the lines `nexts`, read with Follow my voice from line `at`. */
function reader(texts, nexts, at = 0, options = {}) {
  const lines = texts.map(speechWords);
  const own = ownWordsState(nexts.map((next) => ({ next, texts: [{ text: "talk", section: 0 }] })));
  let voice = voiceStart(at);
  let results = [];
  return {
    lines,
    own,
    get voice() { return voice; },
    hear(...now) {
      results = results.filter((r) => r.isFinal).concat(now);
      const step = ownWordsStep(lines, voice, results, own, options);
      voice = step.voice;
      own.up = step.up;
      own.heard = step.heard;
      return step;
    },
    goOn() { voice = voiceGoOn(voice, own, results); own.up = -1; },
  };
}

const SCRIPT = ["Today we test the new camera.", "It records straight to disk.", "Back to the settings page now.", "Every option lives there."];

test("a question ahead needs only one pass over the script for a speech update", () => {
  const r = reader(SCRIPT, [2]);
  let reads = 0;
  const first = r.lines[0];
  Object.defineProperty(first, 0, { get() { reads++; return "today"; } });
  assert.equal(r.hear(interim("today we test the new camera")).line, 1);
  assert.equal(reads, 1);
});

test("voice stops at the reminder as soon as the line before it is read", () => {
  const r = reader(SCRIPT, [2]);
  assert.equal(r.hear(interim("today we test the new camera")).up, -1);
  assert.equal(r.hear(final("today we test the new camera"), interim("it records straight to")).up, -1);
  const step = r.hear(interim("it records straight to disk"));
  assert.equal(step.up, 0);
  assert.equal(step.line, -1);
});

test("free talk that repeats the script never moves the line; the next line's first three words do", () => {
  const r = reader(SCRIPT, [2]);
  r.hear(final("it records straight to disk"));
  assert.equal(r.own.up, 0);
  for (const talk of ["I love this every option lives there", "today we test the new camera", "the settings page is great", "go back to start"]) {
    const step = r.hear(final(talk));
    assert.equal(step.up, 0, talk);
    assert.equal(step.line, -1, talk);
  }
  assert.equal(r.hear(interim("so anyway back")).heard, 1);
  assert.equal(r.hear(interim("so anyway back to")).heard, 2);
  const step = r.hear(interim("so anyway back to the"));
  assert.equal(step.up, -1);
  assert.equal(step.line, 2);
  assert.equal(step.word, 3);
  assert.equal(r.hear(final("so anyway back to the settings page now")).line, 3);
});

test("the interim that goes on to a stop, its free talk and the next line in one result", () => {
  const r = reader(SCRIPT, [2]);
  const step = r.hear(final("today we test the new camera it records straight to disk and I really like that back to the settings page"));
  assert.equal(step.up, -1);
  assert.equal(step.line, 2);
  assert.equal(step.word, 5);
});

test("reading straight on never shows the reminder", () => {
  const r = reader(SCRIPT, [2]);
  assert.equal(r.hear(final("it records straight to disk back to the settings")).up, -1);
  const lost = reader(SCRIPT, [2]);
  assert.equal(lost.hear(final("it goes on your drive")).up, -1, "the line before was said in other words");
  assert.equal(lost.hear(final("back to the settings page")).line, 2);
});

test("a misheard last word still reaches the reminder", () => {
  const pause = reader(SCRIPT, [2]);
  assert.equal(pause.hear(interim("it records straight to this")).up, -1, "more may come");
  assert.equal(pause.hear(final("it records straight to this")).up, 0);
  const talk = reader(SCRIPT, [2]);
  assert.equal(talk.hear(interim("it records straight to this and")).up, 0);
  const on = reader(SCRIPT, [2]);
  assert.equal(on.hear(interim("it records straight to this back to the")).line, 2, "read straight on after it");
});

test("the speech service may correct its words while the reminder shows", () => {
  const r = reader(SCRIPT, [2]);
  r.hear(interim("it records straight to disk I can not"));
  assert.equal(r.own.up, 0);
  assert.equal(r.hear(interim("it record straight to disk I cannot back to")).heard, 2);
  assert.equal(r.hear(final("it record straight to disk I cannot back"), interim("to the")).line, 2, "split over two results");
});

test("a stop after the last line stays until the reader goes on by hand", () => {
  const r = reader(SCRIPT, [4], 3);
  assert.equal(r.hear(final("every option lives there")).up, 0);
  assert.equal(r.hear(final("every option lives there back to the settings")).up, 0);
  assert.deepEqual(goOnWords(r.lines, r.own.stops, 0), []);
});

test("two stops close together: each shows in turn", () => {
  const r = reader(["One good camera.", "Now sound.", "Microphones matter most here."], [1, 2]);
  assert.deepEqual(goOnWords(r.lines, r.own.stops, 0), [{ w: "now", k: 1 }, { w: "sound", k: 1 }], "the words stop at the next reminder");
  assert.equal(r.hear(final("one good camera")).up, 0);
  assert.equal(r.hear(final("talk talk now sound")).up, 1, "the short line between them is read in the same breath");
  assert.equal(r.hear(final("more talk microphones matter most")).line, 2);
});

test("finding the three words after a question leaves the rest of the script unread", () => {
  const lines = [["one"], [], ["two", "three", "four"], ["five"]];
  Object.defineProperty(lines, 3, { get() { assert.fail("read a later line"); } });
  Object.defineProperty(lines[2], 2, { get() { assert.fail("read a fourth word"); } });
  assert.deepEqual(goOnWords(lines, [{ next: 0 }], 0), [
    { w: "one", k: 0 }, { w: "two", k: 2 }, { w: "three", k: 2 },
  ]);
});

test("a short next line reads on into the one after it; a few common words never go on by voice", () => {
  const lines = ["First line.", "Right.", "So here we are.", "And so."].map(speechWords);
  assert.deepEqual(goOnWords(lines, [{ next: 1 }], 0).map(({ w, k }) => [w, k]), [["right", 1], ["so", 2], ["here", 2]]);
  assert.deepEqual(goOnWords(lines, [{ next: 3 }], 0), []);
  assert.deepEqual(goOnWords([speechWords("Thanks.")], [{ next: 0 }], 0), [], "nor does a single word, which free talk may well hold");
});

test("going on by hand follows only what is said after it", () => {
  const r = reader(SCRIPT, [2]);
  r.hear(final("it records straight to disk"), interim("every option"));
  r.goOn();
  assert.equal(r.hear(interim("every option lives there")).line, -1, "that phrase began before the reader went on");
  r.hear(final("every option lives there"));
  assert.equal(r.hear(interim("back to the settings")).line, 2);
});

test("a link's label said just before the stop still opens it, free talk opens none", () => {
  const links = [{ label: "Straight to disk", key: "0:0", url: "https://a.test" }, { label: "Claude", key: "0:1", url: "https://b.test" }];
  const r = reader(SCRIPT, [2], 0, { links });
  assert.equal(r.hear(interim("it records straight to disk")).link?.key, "0:0");
  assert.equal(r.hear(interim("it records straight to disk with claude")).link, null);
});

test("the stop ahead: after the reader's line, and never again once the last one is passed", () => {
  const lines = SCRIPT.map(speechWords);
  const own = ownWordsState([0, 2, 4].map((next) => ({ next, texts: [{ text: "talk", section: 0 }] })));
  assert.deepEqual([-1, 0, 1, 2, 3].map((line) => stopAhead(own, line, lines)), [0, 1, 1, 2, 2]);
  assert.equal(stopAhead({ ...own, ended: true }, 3, lines), -1);
});

test("a reader who jumped past a section's last reminder is not stopped by it", () => {
  const lines = SCRIPT.map(speechWords);
  const at = (...sections) => ownWordsState([{ next: 2, texts: sections.map((section) => ({ text: "talk", section })) }]);
  assert.equal(stopAhead(at(0), 1, lines, 0), 0);
  assert.equal(stopAhead(at(0), 1, lines, 1), -1, "the reader is at the heading after it");
  assert.equal(stopAhead(at(0, 1), 1, lines, 1), 0, "one of its reminders is still ahead");
  const heard = [final("back to the settings")];
  const step = ownWordsStep(lines, voiceStart(1), heard, at(0), { section: 1 });
  assert.deepEqual([step.up, step.line], [-1, 2]);
});

test("a stop that is up is found again in the script saved again", () => {
  const stop = (next, ...texts) => ({ next, texts: texts.map(([text, section]) => ({ text, section })) });
  const up = { stops: [stop(2, ["why", 0]), stop(5, ["how", 1])], up: 1, section: 1 };
  assert.deepEqual(sameStop(up, [stop(3, ["why", 0]), stop(6, ["how", 1])], 6), { up: 1, section: 1 });
  assert.deepEqual(sameStop(up, [stop(6, ["how", 2])], 6), { up: 0, section: 2 }, "a stop and a section moved");
  assert.deepEqual(sameStop(up, [stop(1, ["how", 0]), stop(7, ["how", 1])], 6), { up: 1, section: 1 }, "same words twice: the nearest");
  assert.equal(sameStop(up, [stop(3, ["why", 0])], 6), null, "its reminder is gone");
  assert.equal(sameStop({ ...up, up: -1 }, up.stops, 5), null, "none up");
  const joined = { stops: [stop(4, ["first", 0], ["second", 1])], up: 0, section: 1 };
  assert.equal(sameStop(joined, [stop(4, ["first", 0])], 4), null, "a reminder already passed does not count");
});
