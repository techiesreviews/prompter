// The open script's own state (openScripts in src/open-script.mjs): one object made fresh each time a script
// opens, so nothing from the script before (its sections, the section and link at the reading line, the link
// waiting to go on the main screen, the voice's place, the cues) is still there when the next one opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { voiceStart } from "../src/follow.mjs";
import { DOUBT_MS, linkStudio, matchLines, openScripts, scriptState, takeHold } from "../src/open-script.mjs";
import { takeRuns } from "../src/obs.mjs";

/** Timers that run only when the test calls `run()`. */
function fakeClock() {
  let ids = 0;
  const timers = new Map();
  return {
    clock: {
      setTimeout: (fn) => { timers.set(++ids, fn); return ids; },
      clearTimeout: (id) => { timers.delete(id); },
    },
    pending: () => timers.size,
    run() { const due = [...timers.values()]; timers.clear(); for (const fn of due) fn(); },
  };
}

const SECTIONS_A = [{ title: "A", time: "00:00", items: [], links: [{ label: "a", url: "https://a.test/" }] }];
const SECTIONS_B = [{ title: "B", time: "00:00", items: [], links: [] }];

// What a script picks up while it is read: every per-script field changed.
function dirty(s) {
  s.active = 3;
  s.anchor = { s: 0, l: 0 };
  s.anchorKey = "0:0";
  s.shownUrl = "https://a.test/";
  s.ownShown.add("https://a.test/");
  s.ownUrl = "https://a.test/";
  s.voiceLines.push(["hello", "world"]);
  s.voiceSections.push(0);
  s.voice = { follow: { ...s.voice.follow, line: 4, word: 2, moved: true }, final: 3, linkKey: "0:0", linkAt: 7 };
  s.ownWords.stops.push({ next: 1, texts: ["x"] });
  s.ownWords.up = 0;
  s.ownWords.ended = true;
  s.cues.push({ size: "small" });
  s.cueAbove = new Set([0]);
  s.pushOwed = true;
  s.switches.push({ kind: "you", text: "Smile" });
  s.passed = 1;
  s.missedKey = "0:0";
  s.anchorDue = 120;
  s.prepared.set("https://a.test/", "ready");
  s.spots.push({ start: 1, end: 2, words: "x" });
  s.spotOn = 0;
  s.spotLit = { url: "https://a.test/", words: "x" };
}

function assertClean(s) {
  assert.equal(s.active, -1, "no section at the reading line yet");
  assert.equal(s.anchor, null, "no link above the reading line");
  assert.equal(s.anchorKey, "");
  assert.equal(s.settleTimer, 0, "no link waiting to go on the main screen");
  assert.equal(s.shownUrl, "", "the main screen's page is not this script's yet");
  assert.equal(s.ownShown.size, 0, "no page opened in a window of its own yet");
  assert.equal(s.ownUrl, "", "no own window's page marked as showing");
  assert.equal(s.prepared.size, 0, "no page opened before recording yet");
  assert.deepEqual(s.voiceLines, []);
  assert.deepEqual(s.voiceSections, [], "no section numbers for the spoken lines yet");
  assert.deepEqual(s.voice, voiceStart(-1), "the voice starts from the top, with no result followed and no link opened by voice");
  assert.deepEqual(s.ownWords, { stops: [], up: -1, section: 0, heard: 0, ended: false }, "no reminder to talk freely, and none on the screen");
  assert.deepEqual(s.cues, []);
  assert.equal(s.cueAbove, null, "the first look after opening sends no cue");
  assert.equal(s.pushOwed, false, "no history entry owed");
  assert.deepEqual(s.switches, [], "no Text only switches");
  assert.equal(s.passed, 0, "none of them reached the reading line");
  assert.equal(s.missedKey, "", "no page missed the main screen");
  assert.equal(s.anchorDue, null, "no page owed to the main screen by a Text only switch");
  assert.deepEqual(s.spots, [], "no spotlights yet");
  assert.equal(s.spotOn, -1, "no spotlight at the reading line");
  assert.equal(s.spotLit, null, "no spotlight on the main screen");
  assert.equal(s.spotTimer, 0, "no spotlight waiting to go on");
}

test("a fresh state holds the script and nothing else", () => {
  const s = scriptState({ text: "### **A · 00:00**", saved: "2026-11-05", sections: SECTIONS_A });
  assert.equal(s.text, "### **A · 00:00**");
  assert.equal(s.saved, "2026-11-05");
  assert.equal(s.sections, SECTIONS_A);
  assertClean(s);
  assert.equal(s.name, "", "no file name given");
  assert.equal(scriptState({ text: "A", name: "melapress-black-friday" }).name, "melapress-black-friday", "the loaded file's name");
  const empty = scriptState();
  assert.deepEqual([empty.text, empty.saved, empty.sections, empty.name], ["", null, [], ""]);
  assertClean(empty);
});

test("two states never share their lists", () => {
  const a = scriptState();
  const b = scriptState();
  dirty(a);
  assertClean(b);
  assert.notEqual(a.sections, b.sections);
});

test("opening script B after script A starts with clean state", () => {
  const { clock } = fakeClock();
  const scripts = openScripts({ clock });
  const a = scripts.open({ text: "A", saved: "2026-11-01", sections: SECTIONS_A });
  assert.equal(scripts.now, a);
  dirty(a);
  const b = scripts.open({ text: "B", sections: SECTIONS_B });
  assert.equal(scripts.now, b);
  assert.notEqual(b, a, "a new object, not the old one cleared");
  assert.deepEqual([b.text, b.saved, b.sections], ["B", null, SECTIONS_B], "B's date is its own: A's never carries over");
  assertClean(b);
});

test("the start screen holds no script and none of the last one's state", () => {
  const { clock } = fakeClock();
  const scripts = openScripts({ clock });
  assert.deepEqual([scripts.now.text, scripts.now.sections], ["", []], "before any script: empty");
  const a = scripts.open({ text: "A", saved: "2026-11-01", sections: SECTIONS_A });
  dirty(a);
  const empty = scripts.close();
  assert.equal(scripts.now, empty);
  assert.deepEqual([empty.text, empty.saved, empty.sections], ["", null, []]);
  assertClean(empty);
});

test("a script that has gone is no longer the open one, so its late answers change nothing", () => {
  const { clock } = fakeClock();
  const scripts = openScripts({ clock });
  const a = scripts.open({ text: "A", sections: SECTIONS_A });
  assert.equal(scripts.current(a), true);
  const b = scripts.open({ text: "B", sections: SECTIONS_B });
  assert.equal(scripts.current(a), false, "A, after B opened");
  assert.equal(scripts.current(b), true);
  scripts.close();
  assert.equal(scripts.current(b), false, "B, after the start screen");
});

test("only the newest request to open a script may open: a newer request, script or start screen makes an older one stale", () => {
  const { clock } = fakeClock();
  const scripts = openScripts({ clock });
  const first = scripts.ask(); // a link still being unpacked
  const second = scripts.ask(); // a second link, asked for just after
  assert.equal(first(), false, "the first link, once the second was asked for");
  assert.equal(second(), true);
  scripts.open({ text: "B", sections: SECTIONS_B }); // the second link opened, before the first finished unpacking
  assert.equal(first(), false, "the first link stays stale after the second opened");
  const third = scripts.ask();
  scripts.open({ text: "A", sections: SECTIONS_A }); // a script pasted while the third link unpacks
  assert.equal(third(), false, "a script opened after the request");
  const fourth = scripts.ask();
  scripts.close(); // the start screen
  assert.equal(fourth(), false, "the start screen shown after the request");
  assert.equal(scripts.ask()(), true, "a request with nothing after it may open");
});

test("a fetch that never answers fails in the end, and one that answers leaves no timer", async () => {
  const { clock, pending, run } = fakeClock();
  const scripts = openScripts({ clock });
  const before = scripts.ask(), slow = scripts.ask();
  const fetched = scripts.inTime(new Promise(() => {}), 30).catch(() => slow.undo());
  assert.equal(before(), false);
  run();
  await fetched;
  assert.ok(before(), "what was asked for before it has its turn");
  assert.equal(await scripts.inTime(Promise.resolve("text"), 30), "text");
  await assert.rejects(scripts.inTime(Promise.reject(Error("gone")), 30), /gone/);
  assert.equal(pending(), 0);
});

test("app.js lets no request wait for a fetch without a limit", () => {
  const app = readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8");
  const fetches = [...app.matchAll(/await ([^;]*(?:decodeScript|file\.text|suiteOpenBrowserVideoFolder)\()/g)].map(([, call]) => call);
  assert.equal(fetches.length, 3);
  for (const call of fetches) assert.match(call, /^scripts\.inTime\(/);
});

test("a link waiting to go on the main screen dies with its script", () => {
  const time = fakeClock();
  const scripts = openScripts({ clock: time.clock });
  const shown = [];
  scripts.open({ text: "A", sections: SECTIONS_A });
  scripts.settle(() => shown.push("A"), 700);
  assert.equal(time.pending(), 1);
  scripts.open({ text: "B", sections: SECTIONS_B });
  assert.equal(time.pending(), 0, "opening B cancels A's wait");
  time.run();
  assert.deepEqual(shown, []);

  scripts.settle(() => shown.push("B1"), 700);
  scripts.settle(() => shown.push("B2"), 700);
  assert.equal(time.pending(), 1, "a newer link replaces the one waiting");
  time.run();
  assert.deepEqual(shown, ["B2"]);

  scripts.settle(() => shown.push("B3"), 700);
  scripts.unsettle();
  time.run();
  scripts.settle(() => shown.push("B4"), 700);
  scripts.close();
  time.run();
  assert.deepEqual(shown, ["B2"], "unsettle, or the start screen, drops it");
});

test("a wait whose timer slipped through still checks its script", () => {
  // A stand-in clock that cannot cancel: the wait must still see that its script has gone.
  const due = [];
  const scripts = openScripts({ clock: { setTimeout: (fn) => due.push(fn), clearTimeout: () => {} } });
  const shown = [];
  scripts.open({ text: "A", sections: SECTIONS_A });
  scripts.settle(() => shown.push("A"), 700);
  scripts.open({ text: "B", sections: SECTIONS_B });
  for (const fn of due) fn();
  assert.deepEqual(shown, []);
});

test("app.js keeps no per-script state loose", () => {
  // Each of these lives in the open script's state; a loose copy in app.js is one a reset can forget.
  const app = readFileSync(resolve(import.meta.dirname, "../src/app.js"), "utf8");
  const loose = ["scriptText", "scriptSaved", "sections", "active", "shownUrl", "ownShown", "ownUrl", "settleTimer", "anchor", "anchorKey",
    "voiceLinkKey", "voiceLinkAt", "voiceLines", "voiceSections", "voiceState", "voice", "voiceFinal", "ownWords", "cues", "cueAbove"]
    .filter((name) => new RegExp(`^(let|var|const)\\s(.*[,\\s])?${name}\\s*(=|;|,|$)`, "m").test(app));
  assert.deepEqual(loose, []);
});

test("a corrected script keeps each line's place", () => {
  const at = (before, after) => matchLines([...before], [...after]);
  assert.deepEqual(at("abcd", "abcd"), [0, 1, 2, 3]);
  assert.deepEqual(at("abcd", "xabcd"), [1, 2, 3, 4], "a line added above");
  assert.deepEqual(at("abcd", "abXd"), [0, 1, 2, 3], "a reworded line stays the same line");
  assert.deepEqual(at("abcd", "abd"), [0, 1, 2, 2], "a removed line goes to the next one");
  assert.deepEqual(at("abcd", "abc"), [0, 1, 2, 2], "a removed last line goes to the one before");
  assert.deepEqual(at("abcdef", "af"), [0, 0, 0, 1, 1, 1], "the nearest one still there");
  assert.deepEqual(at("abcde", "xaYbde"), [1, 3, 4, 4, 5], "changes in several spots");
  assert.deepEqual(at("abc", "xy"), [0, 1, 1], "nothing left");
  assert.deepEqual(at("ab", ""), [-1, -1]);
  const repeated = at("aaaa", "aaaaa");
  assert.ok(repeated.every((k, i) => k >= 0 && (i === 0 || k > repeated[i - 1])), "repeated lines stay in order");
  // Too long to compare every pair: still a place for each line, in order, and the same ends.
  const long = (word) => ["first", ...Array.from({ length: 3000 }, (_, i) => `${word} ${i}`), "last"];
  const far = matchLines(long("old"), long("new"));
  assert.ok(far.every((k, i) => k >= 0 && (i === 0 || k >= far[i - 1])));
  assert.deepEqual([far[0], far.at(-1)], [0, 3001]);
});

// ---------- the script stays during a take ----------

const NO_TAKE = { on: true, state: "on", asking: false, recording: false, starting: "", pending: "", maybe: "", stopping: false };

test("a take runs while OBS starts, records or stops one, and while it is not certain; never with OBS off", () => {
  assert.equal(takeRuns(NO_TAKE), false);
  for (const part of [{ starting: "t" }, { pending: "t" }, { recording: true }, { recording: true, state: "lost" }, { maybe: "t" }, { stopping: true, state: "connecting" }, { left: true, state: "connecting" }]) {
    assert.equal(takeRuns({ ...NO_TAKE, ...part }), true, JSON.stringify(part));
    assert.equal(takeRuns({ ...NO_TAKE, ...part, on: false, state: "off" }), false, `OBS off: ${JSON.stringify(part)}`);
  }
});

/** The page's open script, its hold and Studio's link, with an OBS link whose state the test sets. */
function during(take, read = async (id) => `video ${id}`) {
  const { clock, pending, run } = fakeClock();
  const link = { ...NO_TAKE, ...take };
  const page = { scrolls: false };
  const opened = [];
  let studio = null;
  const free = () => { scripts.idle(); studio.idle(); };
  const scripts = openScripts({ held: () => hold.holds() });
  const hold = takeHold({
    runs: () => takeRuns(link), sure: () => link.state === "on" && link.recording && !link.stopping,
    open: () => Boolean(scripts.now.text), reading: () => page.scrolls, asking: () => link.asking, free, clock,
  });
  const suite = new EventTarget();
  const send = (type, detail) => suite.dispatchEvent(Object.assign(new Event(type), { detail }));
  const open = (text, studioId = "", request = null) => {
    opened.push(text);
    scripts.open({ text, studioId }, { quiet: Boolean(studioId) && !request, request });
    queueMicrotask(() => studio.idle());
  };
  studio = linkStudio(suite, { readRole: async (id) => ({ text: await read(id) }) }, scripts, () => page.scrolls || scripts.held(), open);
  open("A", "a");
  hold.look();
  const texts = { z: "video z", b: "video b" }; // for a test that reads them, and changes one
  const t = {
    texts,
    /** What app.js does with a file, a link or the agent's script: `text` null opens nothing. */
    async asks(kind, { text, ready }) {
      if (kind === "agent") { if (text && !scripts.held()) open(text); return; }
      const request = scripts.ask();
      const inTake = scripts.held();
      await ready;
      if (text) { if (await scripts.turn(request)) open(text, "", request); return; }
      if (kind === "link" && request() && !inTake && !scripts.held()) scripts.close({ quiet: true });
      request.undo();
      free();
    },
    page, scripts, opened, free, timers: pending, later: run,
    set(part) { Object.assign(link, part); hold.look(); free(); },
    scrolls(on) { page.scrolls = on; free(); },
    file: (text) => t.asks("file", { text }),
    choose: (id) => send("techies:videoselect", { id }),
    /** A file asked for now and read later: gives the end of its reading. */
    slowFile(text) {
      let read;
      const done = t.asks("file", { text, ready: new Promise((go) => { read = go; }) });
      return () => { read(); return done; };
    },
    ready: (id) => send("techies:helperready", { activeId: id }),
    reconnect(id) {
      send("techies:helperready", { reconnected: true, activeId: id });
      send("techies:helperevent", { type: "active-changed", videoId: id });
    },
    chooseInApp: (id) => send("techies:helperevent", { type: "active-changed", videoId: id }),
    save: (id) => send("techies:helperevent", { type: "file-changed", videoId: id, role: "prompter" }),
    back: () => send("techies:helperready", { reconnected: true }),
  };
  return t;
}
const settled = () => new Promise((done) => { setImmediate(done); });

test("a script that comes during a take opens once the take has ended, and only the newest", async () => {
  const t = during({ starting: "t" });
  t.file("B");
  t.file("C");
  for (const part of [{ pending: "t", starting: "" }, { recording: true, pending: "" }, { stopping: true }]) {
    t.set(part);
    await settled();
    assert.deepEqual(t.opened, ["A"], JSON.stringify(part));
  }
  t.set({ recording: false, stopping: false });
  await settled();
  assert.deepEqual(t.opened, ["A", "C"]);
});

test("the next take, asked for while one stops, keeps the script too", async () => {
  const t = during({ recording: true });
  t.file("B");
  t.set({ stopping: true, starting: "t2" });
  t.set({ stopping: false, recording: false });
  await settled();
  assert.deepEqual(t.opened, ["A"]);
  t.set({ starting: "" });
  await settled();
  assert.deepEqual(t.opened, ["A", "B"]);
});

test("during a take the newest file or video chosen here opens afterwards, and a switch in Studio never takes the turn of a file", async () => {
  const file = during({ recording: true });
  file.choose("b");
  file.file("B");
  file.set({ recording: false });
  await settled();
  assert.deepEqual(file.opened, ["A", "B"], "the file came last");

  const video = during({ recording: true });
  video.file("B");
  video.choose("b");
  video.set({ recording: false });
  await settled();
  assert.deepEqual(video.opened, ["A", "video b"], "the video came last");

  const app = during({ recording: true });
  app.file("B");
  app.chooseInApp("b");
  app.set({ recording: false });
  await settled();
  assert.deepEqual(app.opened, ["A", "B"], "a switch in Studio itself leaves the file its turn");

  const alone = during({ recording: true });
  alone.chooseInApp("b");
  alone.set({ recording: false });
  await settled();
  assert.deepEqual(alone.opened, ["A", "video b"], "with no file it is followed");
});

test("a file still read when a video is chosen here during a take is cancelled, one asked for after it wins, and a switch in Studio cancels none", async () => {
  for (const choose of ["choose", "chooseInApp"]) {
    const t = during({ recording: true });
    const read = t.slowFile("B");
    t[choose]("b");
    read();
    t.set({ recording: false });
    await settled();
    assert.deepEqual(t.opened, ["A", choose === "choose" ? "video b" : "B"], choose);

    const after = during({ recording: true });
    after[choose]("b");
    const late = after.slowFile("B");
    after.set({ recording: false });
    await settled();
    await late();
    assert.deepEqual(after.opened, ["A", "B"], `${choose}, then the file, read only after the take`);
  }
});

test("a file that opens nothing gives its turn back to the video chosen before it, also when it fails after the take", async () => {
  for (const late of [false, true]) {
    const t = during({ recording: true });
    t.choose("b");
    const newest = t.scripts.ask();
    const fail = () => { newest.undo(); t.free(); };
    if (!late) fail();
    t.set({ recording: false });
    await settled();
    if (late) { assert.deepEqual(t.opened, ["A"], "the file may still open"); fail(); }
    await settled();
    assert.deepEqual(t.opened, ["A", "video b"]);
  }
});

test("Studio's echo of the video already chosen cancels no file asked for after it", async () => {
  const t = during({ recording: true });
  t.choose("b");
  const read = t.slowFile("B");
  t.chooseInApp("b");
  read();
  t.set({ recording: false });
  await settled();
  assert.deepEqual(t.opened, ["A", "B"]);
});

test("what Studio sends by itself, a save or the video it finds after a lost connection, cancels no file", async () => {
  for (const sent of [(t) => t.save("a"), (t) => t.reconnect("b"), (t) => t.ready("b")]) {
    const waits = during({ recording: true });
    waits.file("B");
    sent(waits);
    waits.set({ recording: false });
    await settled();
    assert.deepEqual(waits.opened, ["A", "B"], "a file that waits");

    const reads = during({ recording: true });
    const read = reads.slowFile("B");
    sent(reads);
    reads.set({ recording: false });
    await settled();
    await read();
    assert.equal(reads.opened.at(-1), "B", "a file still read");
  }
});

test("a save in Studio during a take never takes the place of a file that waits", async () => {
  const t = during({ recording: true });
  t.file("B");
  t.save("a");
  t.back();
  t.set({ recording: false });
  await settled();
  assert.deepEqual(t.opened, ["A", "B"]);
});

test("a waiting script opens in the end: OBS turned off, or gone, or never answering", async () => {
  const off = during({ recording: true });
  off.file("B");
  off.set({ on: false, state: "off", recording: false });
  await settled();
  assert.deepEqual(off.opened, ["A", "B"], "turned off");

  for (const part of [{ recording: true, state: "lost" }, { maybe: "t" }, { pending: "t" }, { recording: true, stopping: true }]) {
    const t = during({ recording: true });
    t.choose("b");
    t.set({ recording: false, ...part });
    await settled();
    assert.deepEqual(t.opened, ["A"], `waits at first: ${JSON.stringify(part)}`);
    assert.equal(t.timers(), 1);
    t.page.scrolls = true;
    t.later();
    await settled();
    assert.deepEqual(t.opened, ["A"], "never while the reader reads");
    t.scrolls(false);
    await settled();
    assert.deepEqual(t.opened, ["A", "video b"], `opens in the end: ${JSON.stringify(part)}`);
  }
  assert.ok(DOUBT_MS >= 5 * 60_000, "long enough for a take to be over");
});

test("while OBS says it records, no time limit runs, and an open start screen has nothing to keep", async () => {
  const t = during({ recording: true, state: "reconnecting" });
  assert.equal(t.timers(), 1);
  t.set({ state: "on" });
  assert.equal(t.timers(), 0);
  t.scripts.close();
  await t.file("B");
  assert.deepEqual(t.opened, ["A", "B"], "opened on the start screen while OBS records");
});

test("a file that waits, and a newer one that opens nothing: the one that waits opens", async () => {
  const t = during({ recording: true });
  t.file("B");
  let read;
  const newer = t.asks("file", { text: null, ready: new Promise((go) => { read = go; }) });
  t.set({ recording: false });
  await settled();
  read();
  await newer;
  await settled();
  assert.deepEqual(t.opened, ["A", "B"], "the file that can open does");
});

test("a script waits while OBS, just back, has not said whether it records", async () => {
  const t = during({ asking: true });
  t.file("B");
  await settled();
  assert.deepEqual(t.opened, ["A"]);
  t.set({ asking: false, recording: true });
  await settled();
  assert.deepEqual(t.opened, ["A"], "it records");
  t.set({ recording: false });
  await settled();
  assert.deepEqual(t.opened, ["A", "B"]);
});

test("three in a row during a take: the last video chosen counts, and the script on screen stays when it has none", async () => {
  const texts = {};
  const start = () => {
    Object.assign(texts, { a: "A", b: "video b", c: null });
    return during({ recording: true }, async (id) => texts[id]);
  };
  const save = (t, id, text) => { texts[id] = text; t.save(id); };
  const ends = async (t, want, why) => {
    await settled();
    assert.equal(t.scripts.now.text, "A", why);
    t.set({ recording: false });
    await settled();
    await settled();
    assert.equal(t.scripts.now.text, want, why);
  };
  for (const choose of ["choose", "chooseInApp"]) {
    let t = start();
    t[choose]("b"); save(t, "b", "b saved"); t[choose]("a");
    await ends(t, "A", "back to the video on screen");
    save(t, "a", "a saved later");
    await settled();
    assert.equal(t.scripts.now.text, "a saved later", "which is followed again");

    t = start();
    save(t, "a", "a saved"); t[choose]("b"); t[choose]("a");
    await ends(t, "a saved", "its own save is not lost");

    t = start();
    t[choose]("b"); save(t, "b", "b saved"); t[choose]("c");
    await ends(t, "A", "the last one has no script, and the one before it does not come back");
    save(t, "a", "a saved later");
    await settled();
    assert.equal(t.scripts.now.text, "a saved later", "the saves of the one on screen still come through");
    save(t, "c", "c written");
    await settled();
    assert.equal(t.scripts.now.text, "c written", "and the last one opens once it has a script");

    t = start();
    save(t, "a", "a saved"); t[choose]("b"); save(t, "b", null);
    await ends(t, "a saved", "the one chosen was emptied");
  }

  // A video Studio finds after a lost connection, over the one chosen here.
  const t = start();
  t.choose("a"); t.reconnect("b");
  await ends(t, "video b", "the reader shows the video the menu shows");
  save(t, "b", "b saved");
  await settled();
  assert.equal(t.scripts.now.text, "b saved", "and follows it");
});

test("a video chosen after one still being read takes its place, also when it has no script", async () => {
  let read = null;
  const texts = { a: "A", b: "video b", c: null };
  const t = during({}, async (id) => {
    const text = texts[id];
    if (id === "b" && !read) await new Promise((go) => { read = go; });
    return text;
  });
  t.choose("b");
  await settled();
  t.choose("c");
  await settled();
  texts.b = "b saved";
  t.save("b");
  read();
  await settled();
  await settled();
  assert.equal(t.scripts.now.text, "A");
  t.chooseInApp("b");
  await settled();
  assert.equal(t.scripts.now.text, "b saved", "chosen again, with its newest text");
});

test("Studio's echoes of two videos chosen on this page, however late, cancel no file asked for after them", async () => {
  const t = during({ recording: true });
  t.choose("b");
  t.choose("c");
  t.file("B");
  t.chooseInApp("b");
  t.chooseInApp("c");
  t.set({ recording: false });
  await settled();
  assert.deepEqual(t.opened, ["A", "B"]);

  const own = during({});
  own.choose("b");
  own.chooseInApp("b");
  await settled();
  own.chooseInApp("a");
  await settled();
  own.chooseInApp("b");
  await settled();
  assert.deepEqual(own.opened, ["A", "video b", "video a", "video b"], "chosen again in Studio is no echo");
});

test("any two requests, in any order, failing, slow or overtaken, with and without a take: the newest that can open does, and nothing stays waiting", async () => {
  const KINDS = ["file", "link", "choice", "save", "agent"];
  const TAKES = ["none", "ends before both are read", "ends between", "ends after", "begins once both are asked for"];
  const wrong = [];
  let cases = 0;
  for (const first of KINDS) for (const second of KINDS) for (const works of [[1, 1], [0, 1], [1, 0], [0, 0]]) for (const order of [[0, 1], [1, 0]]) for (const take of TAKES) {
    cases++;
    const asked = [first, second].map((kind, i) => {
      const one = { kind, id: kind === "save" ? "a" : "bc"[i], text: works[i] ? `${kind} ${i + 1}` : null };
      one.ready = new Promise((go) => { one.go = go; });
      return one;
    });
    const reads = {}; // what Studio gives for a video: the text and when
    const t = during({ recording: take.startsWith("ends") }, async (id) => {
      const from = reads[id];
      await from?.ready;
      return from ? from.text : t.texts[id];
    });
    for (const one of asked) {
      if (one.kind === "choice" || one.kind === "save") reads[one.id] = one;
      if (one.kind === "choice") t.choose(one.id); else if (one.kind === "save") t.save("a"); else t.asks(one.kind, one);
      await settled();
    }
    if (take.startsWith("begins")) t.set({ recording: true });
    if (take === "ends before both are read") t.set({ recording: false });
    asked[order[0]].go();
    await settled();
    if (take === "ends between") t.set({ recording: false });
    await settled();
    asked[order[1]].go();
    await settled();
    t.set({ recording: false });
    await settled();
    await settled();

    // What must be on screen: "" is the start screen, where a link that cannot open leads when no take runs and
    // nothing newer was still being read.
    const overtaken = order[0] === 0 && ["file", "link", "choice"].includes(second);
    let want = "A";
    let ready = "";
    for (const [i, { kind, text }] of asked.entries()) {
      const opens = text && (kind !== "agent" || !take.startsWith("ends")); // during a take the agent is told no
      if (kind === "save") { if (want === "A" && asked.findLast((one) => one.kind === "save").text) want = "saved"; }
      else if (kind === "agent") { if (opens) { want = text; ready = ""; } }
      else if (kind === "choice" && first === "choice" && second === "choice") ready = text || ""; // only the last one counts
      else if (opens) ready = text;
      else if (kind === "link" && take === "none" && (i === 1 || !overtaken)) want = "";
    }
    want = ready || (want === "saved" ? asked.findLast((one) => one.kind === "save").text : want);
    const name = `${first} ${works[0] ? "works" : "fails"}, ${second} ${works[1] ? "works" : "fails"}, ${order[0] ? "second" : "first"} read first, take: ${take}`;
    const got = t.scripts.now.text;
    if (got !== want) wrong.push(`${name}: "${got}" is on screen, not "${want}"`);

    // Nothing is left over: a save of the video on screen during a take comes through, and the next video chosen opens.
    const { studioId } = t.scripts.now;
    if (studioId) {
      t.set({ recording: true });
      delete reads[studioId];
      t.texts[studioId] = "saved in a take";
      t.save(studioId);
      await settled();
      t.set({ recording: false });
      await settled();
      if (t.scripts.now.text !== "saved in a take") wrong.push(`${name}: then a save stays waiting`);
    }
    t.choose("z");
    await settled();
    if (t.scripts.now.text !== "video z") wrong.push(`${name}: then video z does not open`);
  }
  assert.equal(cases, 1000);
  assert.equal(wrong.length, 0, `${wrong.length} wrong in ${cases} orders:\n${wrong.join("\n")}`);
});

test("a save of the video on screen never overtakes another video still being read, and is not lost when that one has nothing", async () => {
  for (const [found, want] of [["video b", "video b"], [null, "A saved"], ["fails", "A saved"]]) {
    let answer;
    const slow = new Promise((go) => { answer = go; });
    const t = during({}, async (id) => {
      if (id === "a") return "A saved";
      await slow;
      if (found === "fails") throw Error("the helper went away");
      return found;
    });
    t.reconnect("b");
    await settled();
    t.save("a");
    await settled();
    answer();
    await settled();
    assert.equal(t.scripts.now.text, want, String(found));
  }
});

test("after a lost connection the video whose script could not be read is tried again", async () => {
  let gone = true;
  const t = during({}, async (id) => {
    if (gone) throw Error("the helper went away");
    return `video ${id}`;
  });
  t.choose("b");
  await settled();
  assert.deepEqual(t.opened, ["A"]);
  gone = false;
  t.back();
  await settled();
  assert.equal(t.scripts.now.studioId, "b");
});
