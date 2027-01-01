import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { ANSWER_MS, linkStudio, openScripts, studioFetch } from "../src/open-script.mjs";

// Exercise the bundled element and the real script queue without a browser.
let Bar;
globalThis.HTMLElement = class extends EventTarget {};
globalThis.customElements = { get: () => Bar, define: (_, element) => { Bar = element; } };
await import("../src/prompter-suite.mjs");

/** A helper that never answers, or (`body`) whose answer stops halfway. As in a browser, only the signal ends it. */
const silence = (signal, body) => body
  ? new Response(new ReadableStream({ start(stream) { signal?.addEventListener("abort", () => stream.error(signal.reason)); } }))
  : new Promise((_, fail) => { signal?.addEventListener("abort", () => fail(signal.reason)); });

const hasSection = text => !text.startsWith("notes");

/** `connect: false`: Studio Helper has not answered yet. The test lets it in with `connect()`. */
async function studio(t, { connect: atOnce = true } = {}) {
  const bar = new Bar();
  let capture, change;
  const select = { addEventListener(type, fn, before) {
    assert.equal(type, "change");
    if (before) capture = fn; else change = fn;
  } };
  bar.shadowRoot = {
    querySelector: name => name === ".video-select" ? select : new EventTarget(),
    querySelectorAll: () => [],
  };
  bar.getAttribute = () => null;
  bar.hasAttribute = name => name === "enable-helper";
  bar._renderVideos = () => { select.value = bar._activeId; };
  bar._renderApps = () => {};
  bar._render();
  bar._trigger.setAttribute = () => {};
  bar.open();
  bar._helperConnected = true;
  const helper = { activeId: "a", videos: ["a", "b", "c", "d"].map(id => ({ id, title: "Video " + id })) };
  const timers = new Set(); // what waits for an answer, and only gives up when a test says so
  const clock = { setTimeout: fn => { const timer = { fn }; timers.add(timer); return timer; }, clearTimeout: timer => { timers.delete(timer); } };
  const scripts = openScripts({ held: () => Boolean(helper.taking), clock });
  const requests = []; // every one ever asked for
  const { ask } = scripts;
  scripts.ask = (...place) => { requests.push(ask(...place)); return requests.at(-1); };
  const signal = new AbortController().signal;
  // The page gives the menu its own fetch, which breaks off a helper that stays silent (scripts/build.mjs).
  const calls = new Set(); // the time each helper call still has
  const callClock = { setTimeout: (fn, ms) => { const call = { fn, ms }; calls.add(call); return call; } };
  const menuFetch = studioFetch(async (url, opts) => {
    const silent = helper.silent?.[`${opts?.method ?? "GET"} ${new URL(url).pathname}`];
    if (silent) return silence(opts?.signal, silent === "body");
    if (url.endsWith("/api/videos")) await helper.listWaits;
    if (url.endsWith("/api/videos")) return helper.listFails ? failed() : Response.json(helper);
    if (opts?.method === "POST") return helper.post(JSON.parse(opts.body).id);
    if (helper.offline) throw new Error("offline");
    return Response.json({ id: helper.activeId });
  }, callClock);
  t.mock.method(globalThis, "fetch", (...call) => menuFetch(...call));
  const client = { readRole: async id => ({ text: "script " + id }) };
  // As in app.js: a script with no section does not open.
  const reader = linkStudio(bar, client, scripts, scripts.held, async (text, studioId, request) =>
    hasSection(text) && scripts.open({ text, studioId }, { request, quiet: !request }), hasSection);
  scripts.close(); // the page's first start screen, which nobody went back to
  const connect = async () => { await bar._refreshHelperLibrary({ signal }); await setImmediate(); };
  if (atOnce) { await connect(); assert.equal(scripts.now.studioId, "a"); }
  return { connect, bar, reader, client, scripts, helper, signal, select, requests, timers, async silenceEnds(ms = ANSWER_MS) {
    for (const call of calls) if (call.ms <= ms) { calls.delete(call); call.fn(); }
    for (let i = 0; i < 5; i++) await setImmediate();
  }, async late() {
    const due = [...timers];
    timers.clear();
    for (const { fn } of due) fn();
    await setImmediate();
  }, async pick(id) {
    select.value = id;
    capture();
    await change();
    await setImmediate();
  } };
}

const refused = () => new Response(null, { status: 409 });
const failed = () => new Response(null, { status: 503 });
const dropped = () => { throw new Error("connection lost"); };
const notice = "Studio could not open “\u2068Video b\u2069”.";

test("a refusal leaves an open file in place", async t => {
  const { pick, scripts, helper, select } = await studio(t);
  const file = scripts.open({ text: "local file" });
  helper.post = refused;
  await pick("b");
  assert.equal(select.value, "a");
  assert.equal(scripts.now, file);
  assert.equal(scripts.asking, false);
});

for (const order of ["before", "after"]) {
  test(`a refusal preserves a file dropped ${order} the pick while it is still being read`, async t => {
    const { pick, scripts, helper } = await studio(t);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    let file;
    if (order === "before") file = scripts.ask();
    const saving = pick("b");
    if (order === "after") file = scripts.ask();
    save.resolve(refused());
    await saving;
    assert.ok(file(), "the pending file still owns the next turn");
    scripts.open({ text: "local file" }, { request: file });
    await setImmediate();
    assert.equal(scripts.now.text, "local file");
    assert.equal(scripts.asking, false);
  });
}

test("a restart ignores older switches in the replay and waits for a pending file", async t => {
  const { bar, reader, scripts, helper, signal, select } = await studio(t);
  const file = scripts.ask();
  helper.activeId = "b";
  // Seeing the current video once does not mean the replay has ended.
  const events = ["b", "c", "b"].map(videoId => ({ type: "active-changed", videoId }));
  const polls = [];
  bar._fetchEvents = async since => {
    polls.push(since);
    if (since === 7) return { seq: 3, events: [] };
    if (since === 0) return { seq: 3, events };
    return null;
  };
  await bar._pollHelper(7, signal);
  await setImmediate();
  assert.deepEqual(polls, [7, 0, 3]);
  assert.equal(select.value, "b");
  assert.ok(file(), "replaying c must not cancel the file");
  assert.equal(scripts.now.studioId, "a");
  file.undo(); // The file could not be read. Follow the saved video again.
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.studioId, "b");
  assert.equal(scripts.asking, false);
});

test("after a restart a new switch survives a failed list refresh, an empty poll and a reconnect", async t => {
  const { bar, scripts, helper, signal, select } = await studio(t);
  const change = (seq, videoId) => ({ type: "active-changed", seq, videoId });
  const states = [];
  const ready = [];
  bar.addEventListener("techies:helperready", ({ detail }) => ready.push([detail.activeId, detail.reconnected]));
  bar._fetchEvents = async since => {
    await setImmediate();
    states.push([since, select.value, scripts.now.studioId, scripts.now.text]);
    switch (states.length) {
      case 1:
        helper.activeId = "b";
        return { reset: true, seq: 3, events: [change(2, "c"), change(3, "b")] };
      case 2:
        helper.activeId = "d";
        helper.listFails = true;
        return { seq: 4, events: [change(4, "d")] };
      case 3:
        helper.listFails = false;
        return { seq: 4, events: [] };
      case 4:
        return { reset: true, seq: 0, events: [] };
      default:
        return null;
    }
  };
  await bar._pollHelper(7, signal);
  assert.deepEqual(ready, [["b", true], ["d", true]]);
  assert.deepEqual(states, [
    [7, "a", "a", "script a"],
    [3, "b", "b", "script b"],
    [4, "b", "d", "script d"], // Only the list is stale.
    [4, "b", "d", "script d"],
    [0, "d", "d", "script d"],
  ]);
});

test("after an empty replay a new Studio switch with no list waits for the take to end", async t => {
  const { bar, scripts, helper, signal, reader } = await studio(t);
  helper.taking = true;
  bar._fetchEvents = async since => {
    if (since === 7) return { reset: true, seq: 0, events: [] };
    if (since !== 0) return null;
    helper.activeId = "b";
    helper.listFails = true;
    return { seq: 1, events: [{ type: "active-changed", videoId: "b" }] };
  };
  await bar._pollHelper(7, signal);
  await setImmediate();
  assert.equal(scripts.now.text, "script a");
  helper.taking = false;
  scripts.idle();
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "script b");
  assert.equal(scripts.asking, false);
});

test("a refusal restores the saved video in the list and the reader until the next choice", async t => {
  const { bar, pick, scripts, helper, select } = await studio(t);
  helper.post = refused;
  helper.activeId = "c"; // The list catches a save the page has not heard about yet.
  await pick("b");
  assert.equal(scripts.now.studioId, "c");
  assert.equal(select.value, "c");
  assert.equal(bar._videoNote.textContent, "", "a different saved video clears the old refusal");
  helper.post = id => Response.json({ id });
  await pick("a");
  assert.equal(bar._videoNote.textContent, "");
  assert.equal(select.value, "a");
  assert.equal(scripts.now.studioId, "a");
});

for (const [reason, reply] of [["refusal", refused], ["server error", failed], ["lost reply", dropped]]) {
  test(`a ${reason} restores the saved picker without replacing a local file, then a retry works`, async t => {
    const { bar, scripts, helper, pick, select } = await studio(t);
    const file = scripts.open({ text: "local file" });
    const refusals = [];
    bar.addEventListener("techies:videorefused", event => refusals.push(event.detail));
    helper.post = reply;
    await pick("b");
    assert.deepEqual(refusals, [{ id: "b", restoredId: "a" }]);
    assert.equal(select.value, "a");
    assert.equal(scripts.now, file);
    assert.equal(scripts.asking, false);
    assert.equal(bar._videoNote.textContent, notice);
    assert.equal(bar._videoNote.title, "Video b");
    helper.post = id => Response.json({ id });
    await pick("b");
    assert.equal(bar._videoNote.textContent, "");
    assert.equal(bar._videoNote.title, "");
    assert.equal(select.value, "b");
    assert.equal(scripts.now.studioId, "b");
    assert.equal(refusals.length, 1);
  });
}

test("a lost reply still opens a video Studio saved", async t => {
  const { bar, helper, scripts, pick, select } = await studio(t);
  helper.post = id => { helper.activeId = id; return dropped(); };
  await pick("b");
  assert.equal(scripts.now.studioId, "b");
  assert.equal(select.value, "b");
  assert.equal(bar._videoNote.textContent, "");
  assert.equal(scripts.asking, false);
});

test("a late refusal stays out of a reopened menu", async t => {
  const { bar, helper, pick, select, scripts } = await studio(t);
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const saving = pick("b");
  bar.close();
  bar.open();
  save.resolve(refused());
  await saving;
  assert.equal(bar._videoNote.textContent, "");
  assert.equal(select.value, "a");
  assert.equal(scripts.now.studioId, "a");
  assert.equal(scripts.asking, false);
});

test("switching videos in Studio clears an old refusal in the open menu", async t => {
  const { bar, helper, scripts, pick, select, signal } = await studio(t);
  helper.post = refused;
  await pick("b");
  assert.equal(bar._videoNote.textContent, notice);
  helper.activeId = "c";
  bar._fetchEvents = async since => since === 0
    ? { seq: 1, events: [{ type: "active-changed", videoId: "c" }] }
    : null;
  await bar._pollHelper(0, signal);
  await setImmediate();
  assert.equal(bar._videoNote.textContent, "");
  assert.equal(bar._videoNote.title, "");
  assert.equal(select.value, "c");
  assert.equal(scripts.now.studioId, "c");
});

test("a restart releases the old pick even if its answer is lost", async t => {
  const { bar, helper, scripts, pick, select, signal } = await studio(t);
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const saving = pick("b");
  helper.activeId = "c";
  bar._fetchEvents = async since => since === 7 ? { seq: 0, events: [] } : null;
  await bar._pollHelper(7, signal);
  await setImmediate();
  assert.equal(scripts.asking, false);
  assert.equal(scripts.now.studioId, "c");
  save.resolve(refused());
  await saving;
  assert.equal(select.value, "c");
  assert.equal(scripts.now.studioId, "c");
  assert.equal(bar._videoNote.textContent, "");
});

for (const [result, reply] of [["refusal", refused], ["success", () => Response.json({ id: "b" })]]) {
  test(`a late ${result} cannot replace a newer video or a dropped file`, async t => {
    const { pick, scripts, helper, select } = await studio(t);
    const slow = Promise.withResolvers();
    helper.post = id => id === "b" ? slow.promise : Response.json({ id });
    const first = pick("b");
    await setImmediate();
    assert.equal(scripts.now.studioId, "a", "the unconfirmed script stays closed");
    await pick("c");
    slow.resolve(reply());
    await first;
    assert.equal(select.value, "c");
    assert.equal(scripts.now.studioId, "c");
    const later = Promise.withResolvers();
    helper.post = () => later.promise;
    const next = pick("b");
    scripts.open({ text: "file" });
    later.resolve(reply());
    await next;
    assert.equal(scripts.now.text, "file");
    assert.equal(scripts.asking, false);
  });
}

test("an early Studio echo waits for the save and keeps a later file's turn", async t => {
  const { bar, pick, scripts, helper } = await studio(t);
  const slow = Promise.withResolvers();
  helper.post = () => slow.promise;
  const saving = pick("b");
  const file = scripts.ask();
  bar._sendHelperEvent({ type: "active-changed", videoId: "b" });
  await setImmediate();
  assert.equal(scripts.now.studioId, "a");
  assert.ok(file());
  slow.resolve(Response.json({ id: "b" }));
  await saving;
  assert.ok(file());
  scripts.open({ text: "file" }, { request: file });
  await setImmediate();
  assert.equal(scripts.now.text, "file");
  assert.equal(scripts.asking, false);
});

for (const [kind, data] of [
  ["at zero", { seq: 0, events: [] }],
  ["with replay", { seq: 1, reset: true, events: [{ type: "active-changed", videoId: "b" }] }],
]) {
  test(`after a helper restart ${kind} the reader hears of the active video once`, async t => {
    const { bar, scripts, helper, signal, select } = await studio(t);
    helper.activeId = "b";
    const changes = [];
    let reconnects = 0;
    bar.addEventListener("techies:helperready", ({ detail }) => { if (detail.reconnected) reconnects++; });
    bar.addEventListener("techies:helperevent", ({ detail }) => changes.push(detail));
    const polls = [];
    bar._fetchEvents = async since => {
      polls.push(since);
      return polls.length === 1 ? data : null;
    };
    await bar._pollHelper(7, signal);
    await setImmediate();
    assert.equal(scripts.now.studioId, "b");
    assert.equal(select.value, "b");
    assert.deepEqual(polls, [7, data.seq]);
    assert.equal(reconnects, 1);
    assert.deepEqual(changes, [{ type: "active-changed", videoId: "b" }]);
  });
}

test("a replay after reconnect never cancels a file still being read", async t => {
  const { bar, scripts, helper, signal } = await studio(t);
  const file = scripts.ask();
  helper.activeId = "b";
  bar._fetchEvents = async since => since === 7
    ? { reset: true, seq: 1, events: [{ type: "active-changed", videoId: "b" }] }
    : null;
  await bar._pollHelper(7, signal);
  await setImmediate();
  assert.ok(file());
  assert.equal(scripts.now.studioId, "a");
});

test("choosing a video without a helper answer keeps the choice local", async t => {
  const { bar, scripts, helper, pick } = await studio(t);
  helper.offline = true;
  helper.post = dropped;
  await pick("b");
  assert.equal(scripts.now.studioId, "b");
  bar._helperConnected = false;
  await pick("c");
  assert.equal(scripts.now.studioId, "c");
  assert.equal(scripts.asking, false);
});

const switched = (seq, videoId) => ({ type: "active-changed", seq, videoId });

for (const late of ["after", "before"]) {
  test(`switching back in Studio ends a pick whose answer comes ${late} the switch, so a waiting file opens`, async t => {
    const { bar, pick, scripts, helper, select, signal, requests } = await studio(t);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    const file = scripts.ask();
    const saving = pick("b");
    const list = Promise.withResolvers();
    if (late === "before") helper.listWaits = list.promise; // Studio's switch is known, but not passed on yet.
    let polls = 0;
    bar._fetchEvents = async () => polls++ ? null : { seq: 2, events: [switched(1, "b"), switched(2, "a")] };
    const polling = bar._pollHelper(0, signal);
    await setImmediate();
    if (late === "after") await polling;
    save.resolve(Response.json({ id: "b", seq: 1 }));
    await saving;
    list.resolve();
    await polling;
    await setImmediate();
    assert.equal(select.value, "a");
    assert.equal(scripts.now.studioId, "a");
    assert.ok(file(), "the file has its turn back");
    assert.equal(await scripts.turn(file), true);
    assert.deepEqual(requests.filter(request => request.out()), [file], "the pick has left the queue");
    scripts.open({ text: "local file" }, { request: file });
    helper.activeId = "b";
    polls = 0;
    bar._fetchEvents = async () => polls++ ? null : { seq: 3, events: [switched(3, "b")] };
    await bar._pollHelper(2, signal);
    await setImmediate();
    assert.equal(scripts.now.text, "local file", "a later switch in Studio leaves the file open");
    assert.equal(requests.some(request => request.out()), false);
  });
}

test("a pick Studio saved after another switch still opens, whichever message comes first", async t => {
  for (const first of ["answer", "event"]) {
    const { bar, pick, scripts, helper, select, signal } = await studio(t);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    const saving = pick("b");
    const second = Promise.withResolvers();
    let polls = 0;
    bar._fetchEvents = async () => [{ seq: 1, events: [switched(1, "c")] }, second.promise][polls++] ?? null;
    helper.activeId = "c";
    const polling = bar._pollHelper(0, signal);
    await setImmediate();
    assert.equal(scripts.now.studioId, "c", "the switch in Studio is followed at once");
    helper.activeId = "b";
    const answer = async () => { save.resolve(Response.json({ id: "b", seq: 2 })); await saving; };
    const event = async () => { second.resolve({ seq: 2, events: [switched(2, "b")] }); await polling; };
    for (const comes of first === "answer" ? [answer, event] : [event, answer]) { await comes(); await setImmediate(); }
    assert.equal(select.value, "b", first);
    assert.equal(scripts.now.studioId, "b", first);
    assert.equal(scripts.asking, false, first);
    t.mock.restoreAll();
  }
});

for (const listFails of [false, true]) for (const opens of [true, false]) {
  test(`a failed save that finds another video in Studio keeps the turn of a file dropped after the pick, which ${opens ? "opens" : "cannot be read"}${listFails ? ", also when the list cannot be read" : ""}`, async t => {
    const { bar, pick, scripts, helper, select, signal, reader } = await studio(t);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    const saving = pick("b");
    const file = scripts.ask();
    helper.activeId = "c";
    save.resolve(failed());
    await saving;
    assert.equal(select.value, "c");
    assert.ok(file(), "finding c is no new choice");
    // Studio's own messages about both videos come last.
    helper.listFails = listFails;
    let polls = 0;
    bar._fetchEvents = async () => polls++ ? null : { seq: 2, events: [switched(1, "b"), switched(2, "c")] };
    await bar._pollHelper(0, signal);
    await setImmediate();
    assert.ok(file(), "nor are Studio's late messages");
    if (opens) scripts.open({ text: "local file" }, { request: file }); else file.undo();
    reader.idle();
    await setImmediate();
    assert.equal(scripts.now.text, opens ? "local file" : "script c");
    assert.equal(select.value, "c");
    assert.equal(scripts.asking, false);
  });
}

for (const order of ["alone", "with a file dropped before it", "with a file dropped after it"]) {
  test(`a pick Studio confirmed before it restarted opens without its answer, or leaves a file its turn, ${order}`, async t => {
    const { bar, pick, scripts, helper, select, signal, reader } = await studio(t);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    const before = order.includes("before") && scripts.ask();
    const saving = pick("b");
    const after = order.includes("after") && scripts.ask();
    helper.activeId = "b";
    const replies = [{ seq: 1, events: [switched(1, "b")] }, { reset: true, seq: 9, events: [] }];
    bar._fetchEvents = async () => replies.shift() ?? null;
    await bar._pollHelper(0, signal);
    await setImmediate();
    assert.equal(select.value, "b");
    if (after) {
      assert.ok(after(), "the newer file keeps its turn");
      scripts.open({ text: "local file" }, { request: after });
    } else {
      if (before) { // the restart took the menu's answer with it, so the file keeps its turn
        assert.ok(before());
        before.undo(); // it could not be read after all: then the reader follows Studio
        reader.idle();
        await setImmediate();
      }
      assert.equal(scripts.now.studioId, "b");
    }
    save.resolve(Response.json({ id: "b", seq: 1 }));
    await saving;
    await setImmediate();
    assert.equal(scripts.now.text, after ? "local file" : "script b");
    assert.equal(scripts.asking, false);
  });
}

test("a save of the old video in a replay never takes the place of the video Studio switched to", async t => {
  for (const events of [[switched(8, "b"), "save a"], ["save a", switched(8, "b")], [switched(7, "c"), "save a", switched(8, "b"), "save a"]]) {
    const { bar, scripts, helper, select, signal } = await studio(t);
    helper.activeId = "b";
    const replies = [{ reset: true, seq: 9, events: events.map(event => event === "save a" ? { type: "file-changed", videoId: "a", role: "prompter", seq: 9 } : event) }];
    bar._fetchEvents = async () => replies.shift() ?? null;
    await bar._pollHelper(20, signal);
    await setImmediate();
    assert.equal(select.value, "b");
    assert.equal(scripts.now.studioId, "b");
    t.mock.restoreAll();
  }
});

test("a switch in Studio to the video picked here, then the pick's own, keep the turn of a file asked for in between", async t => {
  const { bar, pick, scripts, helper, signal, reader } = await studio(t);
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const saving = pick("b");
  const file = scripts.ask();
  helper.activeId = "b";
  helper.listFails = true;
  const replies = [{ seq: 1, events: [switched(1, "b")] }, { seq: 2, events: [switched(2, "b")] }];
  bar._fetchEvents = async () => replies.shift() ?? null;
  await bar._pollHelper(0, signal);
  await setImmediate();
  assert.ok(file());
  save.resolve(Response.json({ id: "b", seq: 2 }));
  await saving;
  file.undo();
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.studioId, "b");
  assert.equal(scripts.asking, false);
});

test("a file asked for here opens, also when Studio switches to another video after it", async t => {
  const { bar, pick, scripts, helper, signal, reader } = await studio(t);
  let seq = 0, told;
  bar._fetchEvents = async () => { const now = told; told = null; return now; };
  for (const id of ["b", "c"]) { // Studio tells of each pick before the menu gets its answer
    helper.post = async () => {
      helper.activeId = id;
      told = { seq: ++seq, events: [switched(seq, id)] };
      await bar._pollHelper(seq - 1, signal);
      return Response.json({ id, seq });
    };
    await pick(id);
    assert.equal(scripts.now.studioId, id);
  }
  helper.taking = true;
  const file = scripts.ask();
  const opens = scripts.turn(file);
  for (const id of ["a", "b"]) { // one that was never picked here, and one that was
    helper.activeId = id;
    told = { seq: ++seq, events: [switched(seq, id)] };
    await bar._pollHelper(seq - 1, signal);
  }
  helper.taking = false;
  scripts.idle();
  reader.idle();
  await setImmediate();
  assert.equal(await opens, true);
  scripts.open({ text: "local file" }, { request: file });
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "local file");
  helper.post = id => Response.json({ id, seq: seq + 1 });
  await pick("c");
  assert.equal(scripts.now.text, "script c", "a new pick here does replace it");
});

test("a switch back to the video on screen ends a late saved pick that waits for a take", async t => {
  const { bar, pick, scripts, helper, signal, reader } = await studio(t);
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const saving = pick("b");
  const tell = async (seq, id) => {
    helper.activeId = id;
    let polls = 0;
    bar._fetchEvents = async () => polls++ ? null : { seq, events: [switched(seq, id)] };
    await bar._pollHelper(seq - 1, signal);
    await setImmediate();
  };
  await tell(1, "c");
  assert.equal(scripts.now.text, "script c");
  helper.taking = true;
  save.resolve(Response.json({ id: "b", seq: 2 }));
  await saving;
  await tell(3, "c");
  helper.taking = false;
  scripts.idle();
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "script c");
  assert.equal(scripts.asking, false);
});

test("after a restart in a take the reader follows the video Studio has, as the menu does", async t => {
  for (const events of [[], [switched(31, "c")]]) {
    const { bar, pick, scripts, helper, select, signal, reader, requests } = await studio(t);
    helper.taking = true;
    helper.post = id => Response.json({ id, seq: 1 });
    await pick("b");
    helper.activeId = "c";
    let polls = 0;
    bar._fetchEvents = async () => polls++ ? null : { reset: true, seq: 31, events };
    await bar._pollHelper(1, signal);
    await setImmediate();
    assert.equal(scripts.now.text, "script a", "never during the take");
    helper.taking = false;
    scripts.idle();
    reader.idle();
    await setImmediate();
    assert.equal(scripts.now.text, "script c");
    assert.equal(select.value, "c");
    assert.equal(requests.some(request => request.out()), false);
    t.mock.restoreAll();
  }
});

for (const listFails of [false, true]) {
  test(`picks still unanswered at a restart are known when Studio repeats them, and a newer file keeps its turn${listFails ? ", also when the list cannot be read" : ""}`, async t => {
    const { bar, pick, scripts, helper, signal } = await studio(t);
    const saves = { b: Promise.withResolvers(), c: Promise.withResolvers() };
    helper.post = id => saves[id].promise;
    const picks = [pick("b"), pick("c")];
    const file = scripts.ask();
    const later = Promise.withResolvers();
    const replies = [{ reset: true, seq: 30, events: [] }, later.promise];
    bar._fetchEvents = async () => await replies.shift() ?? null;
    const polling = bar._pollHelper(7, signal);
    await setImmediate();
    helper.listFails = listFails;
    helper.activeId = "c"; // the new helper saves both after its first answer
    later.resolve({ seq: 32, events: [switched(31, "b"), switched(32, "c")] });
    await polling;
    await setImmediate();
    assert.ok(file(), "the file was asked for last");
    scripts.open({ text: "local file" }, { request: file });
    saves.b.resolve(Response.json({ id: "b", seq: 31 }));
    saves.c.resolve(Response.json({ id: "c", seq: 32 }));
    await Promise.all(picks);
    await setImmediate();
    assert.equal(scripts.now.text, "local file");
  });
}

/** Studio tells of a switch in a batch of its own, or restarts with this video active. */
const teller = ({ bar, helper, signal }) => async (seq, id, restarts = false) => {
  helper.activeId = id;
  const replies = [restarts ? { reset: true, seq, events: [] } : { seq, events: [switched(seq, id)] }];
  bar._fetchEvents = async () => replies.shift() ?? null;
  await bar._pollHelper(seq - 1, signal);
  await setImmediate();
};

for (const listFails of [false, true]) {
  test(`a failed save that finds another video in Studio keeps a newer file's turn, also when Studio told of the pick first${listFails ? " and the list cannot be read" : ""}`, async t => {
    const at = await studio(t), { pick, scripts, helper, reader, requests } = at, tell = teller(at);
    const save = Promise.withResolvers();
    helper.post = () => save.promise;
    const saving = pick("b");
    const file = scripts.ask();
    helper.listFails = listFails;
    await tell(1, "b");
    helper.activeId = "c";
    save.resolve(failed());
    await saving;
    await setImmediate();
    assert.ok(file(), "the file keeps its turn");
    assert.deepEqual(requests.filter(request => request.out()), [file]);
    scripts.open({ text: "local file" }, { request: file });
    reader.idle();
    await setImmediate();
    assert.equal(scripts.now.text, "local file");
  });
}

test("a pick refused once and tried again leaves nothing behind when Studio switches back", async t => {
  const at = await studio(t), { pick, scripts, helper, reader, requests } = at, tell = teller(at);
  helper.post = refused;
  await pick("b");
  const file = scripts.ask();
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const saving = pick("b");
  await tell(1, "b");
  await tell(2, "a");
  save.resolve(Response.json({ id: "b", seq: 1 }));
  await saving;
  assert.deepEqual(requests.filter(request => request.out()), [file]);
  scripts.open({ text: "local file" }, { request: file });
  await tell(3, "b");
  await tell(9, "b", true);
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "local file");
  assert.equal(scripts.asking, false);
});

test("a pick whose answer a restart discarded leaves nothing behind", async t => {
  const at = await studio(t), { pick, scripts, helper, reader, requests } = at, tell = teller(at);
  const save = Promise.withResolvers();
  helper.post = () => save.promise;
  const file = scripts.ask();
  const saving = pick("b");
  await tell(5, "a", true);
  save.resolve(Response.json({ id: "b", seq: 1 }));
  await saving;
  assert.deepEqual(requests.filter(request => request.out()), [file]);
  scripts.open({ text: "local file" }, { request: file });
  await tell(6, "b");
  await tell(9, "b", true);
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "local file");
  assert.equal(scripts.asking, false);
});

test("a script that never comes does not hold up the next video", async t => {
  const at = await studio(t), { scripts, client } = at, tell = teller(at);
  const { readRole } = client;
  client.readRole = id => id === "b" ? new Promise(() => {}) : readRole(id);
  await tell(1, "b");
  await tell(2, "c");
  assert.equal(scripts.now.text, "script c");
});

test("a pick made while the menu reconnects keeps its place behind a newer file", async t => {
  const { bar, pick, scripts, helper, signal, reader } = await studio(t);
  const list = Promise.withResolvers(), save = Promise.withResolvers();
  helper.listWaits = list.promise;
  helper.post = () => save.promise;
  const replies = [{ reset: true, seq: 30, events: [] }];
  bar._fetchEvents = async () => replies.shift() ?? null;
  const polling = bar._pollHelper(7, signal);
  await setImmediate();
  const saving = pick("b");
  const file = scripts.ask();
  list.resolve();
  await polling;
  save.resolve(Response.json({ id: "b", seq: 31 }));
  await saving;
  await setImmediate();
  assert.ok(file(), "the file was asked for last");
  scripts.open({ text: "local file" }, { request: file });
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "local file");
});

// What Studio has for the video picked here: no script at all, or one that opens nothing.
const NOTHING = [["no script", null], ["only spaces", "notes  "], ["notes without a section", "notes of a draft"]];
/** Each video's script can be changed; `save` lets Studio tell of it. */
const files = (at) => {
  const texts = { a: "script a", b: "script b", c: "script c", d: "script d" };
  at.client.readRole = async id => ({ text: texts[id] });
  return { texts, async save(id, text) {
    texts[id] = text;
    at.bar._sendHelperEvent({ type: "file-changed", videoId: id, role: "prompter" });
    await setImmediate();
  } };
};

for (const [what, text] of NOTHING) {
  test(`a pick with ${what} gives a waiting file its turn back, also when Studio switched to another video since`, async t => {
    for (const since of [null, "c"]) {
      const at = await studio(t), { pick, scripts, helper, select, reader, requests } = at, tell = teller(at);
      files(at).texts.b = text;
      helper.taking = true;
      const file = scripts.ask();
      const opens = scripts.turn(file);
      helper.post = id => Response.json({ id, seq: 1 });
      await pick("b");
      if (since) await tell(2, since);
      assert.equal(scripts.now.text, "script a", "never during the take");
      helper.taking = false;
      scripts.idle();
      reader.idle();
      await setImmediate();
      assert.equal(scripts.now.text, "script a", "the file has the next turn");
      assert.deepEqual(requests.filter(request => request.out()), [file]);
      assert.equal(await opens, true);
      scripts.open({ text: "local file" }, { request: file });
      reader.idle();
      await setImmediate();
      assert.equal(scripts.now.text, "local file");
      assert.equal(select.value, since ?? "b");
      assert.equal(requests.some(request => request.out()), false);
      t.mock.restoreAll();
    }
  });

  test(`after a pick with ${what} the saves of the video still on screen come through`, async t => {
    const at = await studio(t), { pick, scripts, helper } = at, { texts, save } = files(at);
    texts.b = text;
    helper.post = id => Response.json({ id });
    await pick("b");
    assert.equal(scripts.now.text, "script a");
    await save("a", "a corrected");
    assert.equal(scripts.now.text, "a corrected");
    await save("a", "a corrected again");
    assert.equal(scripts.now.text, "a corrected again");
    await save("b", "b written");
    assert.equal(scripts.now.text, "b written", "and the one picked opens once it has a script");
  });
}

test("a pick that waits for a take, then a switch in Studio: the newer video opens once, or the pick when that one has nothing", async t => {
  for (const [text, want] of [["script c", "script c"], [null, "script b"], ["notes", "script b"]]) {
    const at = await studio(t), { pick, scripts, helper, reader, requests } = at, tell = teller(at);
    files(at).texts.c = text;
    helper.taking = true;
    const file = scripts.ask();
    helper.post = id => Response.json({ id, seq: 1 });
    await pick("b");
    await tell(2, "c");
    helper.taking = false;
    const { open } = scripts, opened = [];
    scripts.open = (fields, how) => { opened.push(fields.text); return open(fields, how); };
    scripts.idle();
    reader.idle();
    await setImmediate();
    assert.deepEqual(opened, [want]);
    assert.equal(file.out(), false, "the pick came after the file");
    assert.equal(requests.some(request => request.out()), false);
    t.mock.restoreAll();
  }
});

test("a save of a pick while it is being read is not lost, also when Studio has switched to a video with nothing", async t => {
  const at = await studio(t), { pick, scripts, helper, client, reader } = at, tell = teller(at);
  const { texts, save } = files(at);
  texts.c = null;
  helper.taking = true;
  helper.post = id => Response.json({ id, seq: 1 });
  await pick("b");
  await tell(2, "c");
  const { readRole } = client, slow = Promise.withResolvers();
  client.readRole = async id => { const answer = await readRole(id); if (id === "b") await slow.promise; return answer; };
  helper.taking = false;
  scripts.idle();
  reader.idle();
  await setImmediate();
  await save("b", "b corrected");
  slow.resolve();
  await setImmediate();
  assert.equal(scripts.now.text, "b corrected");
  assert.equal(scripts.asking, false);
});

test("a save while the video's own link still unpacks is shown once it opens", async t => {
  for (const active of ["a", "b"]) { // the page was reloaded, and Studio may have another video by then
    const at = await studio(t), { bar, client, helper, signal } = at;
    const { save } = files(at);
    const scripts = openScripts();
    const again = linkStudio(bar, client, scripts, scripts.held, (text, studioId, request) =>
      scripts.open({ text, studioId }, { request, quiet: !request }), hasSection);
    const link = scripts.ask();
    helper.activeId = active;
    await bar._refreshHelperLibrary({ signal });
    await save("a", "a corrected");
    assert.equal(scripts.now.text, "", "the link comes first");
    scripts.open({ text: "script a", studioId: "a" }, { request: link });
    again.idle();
    await setImmediate();
    assert.equal(scripts.now.text, "a corrected");
    assert.equal(scripts.asking, false);
    t.mock.restoreAll();
  }
});

test("after Back the start screen stays, whatever a reconnect, a save or a refused pick brings, until Studio switches", async t => {
  for (const active of ["", "a"]) {
    const at = await studio(t), { bar, pick, scripts, helper, signal, reader, select, requests } = at, tell = teller(at);
    const { save } = files(at);
    scripts.close();
    reader.idle();
    const videos = helper.videos;
    if (!active) helper.videos = [];
    helper.activeId = active;
    const replies = [{ reset: true, seq: 9, events: [] }];
    bar._fetchEvents = async () => replies.shift() ?? null;
    await bar._pollHelper(8, signal);
    await setImmediate();
    assert.equal(scripts.now.text, "", `reconnected with ${active || "no video"}`);
    assert.equal(select.value, active, "the picker shows what Studio has");
    assert.equal(requests.some(request => request.out()), false);
    await save("a", "a corrected");
    assert.equal(scripts.now.text, "", "a save");
    helper.videos = videos;
    helper.post = refused;
    await pick("b");
    assert.equal(scripts.now.text, "", "a refused pick");
    await tell(10, "c");
    assert.equal(scripts.now.text, "script c", "a switch in Studio is followed");
    t.mock.restoreAll();
  }
});

for (const since of [null, "c"]) for (const fileWaits of [false, true]) {
  test(`a saved pick whose script never answers ends, ${since ? "and the video Studio switched to since opens" : "and the script on screen stays"}${fileWaits ? ", or the file that waits" : ""}`, async t => {
    const at = await studio(t), { pick, scripts, helper, client, select, reader, requests, late } = at, tell = teller(at);
    const { save } = files(at), { readRole } = client;
    client.readRole = (id, role) => id === "b" ? new Promise(() => {}) : readRole(id, role);
    const file = fileWaits && scripts.ask();
    helper.post = id => Response.json({ id, seq: 1 });
    await pick("b");
    if (since) await tell(2, since);
    assert.equal(scripts.now.text, "script a", "it may still answer");
    await late();
    assert.deepEqual(requests.filter(request => request.out()), fileWaits ? [file] : []);
    if (fileWaits) {
      scripts.open({ text: "local file" }, { request: file });
      reader.idle();
      await setImmediate();
    }
    assert.equal(scripts.now.text, fileWaits ? "local file" : `script ${since ?? "a"}`);
    assert.equal(select.value, since ?? "b");
    if (fileWaits || since) return;
    await save("a", "a corrected");
    assert.equal(scripts.now.text, "a corrected", "its corrections do not wait for b again");
    client.readRole = readRole;
    await save("b", "b corrected");
    assert.equal(scripts.now.text, "b corrected", "b opens once it answers");
  });
}

test("events that keep coming give a script that never answers no more time", async t => {
  const at = await studio(t), { pick, scripts, client, helper, requests, timers, late } = at;
  const { save } = files(at), { readRole } = client;
  const breakOff = [];
  client.readRole = (id, role) => id === "b" ? new Promise((_, fail) => { breakOff.push(fail); }) : readRole(id, role);
  helper.post = id => Response.json({ id });
  await pick("b");
  const [first] = timers;
  for (const id of ["a", "b", "a", "b"]) await save(id, `${id} corrected`);
  breakOff[0](Error("the browser broke off the first read"));
  await setImmediate();
  assert.deepEqual([...timers], [first]);
  await late();
  assert.equal(scripts.now.text, "a corrected");
  assert.equal(requests.some(request => request.out()), false);
});

for (const fileWaits of [false, true]) {
  test(`an older read that answers leaves the newer one its limit${fileWaits ? ", so a file that waits opens" : ""}`, async t => {
    const at = await studio(t), { pick, scripts, client, helper, reader, requests, late } = at, tell = teller(at);
    const { save } = files(at), { readRole } = client, reads = [];
    client.readRole = (id, role) => id === "b" ? new Promise(answer => { reads.push(answer); }) : readRole(id, role);
    const file = fileWaits && scripts.ask();
    helper.post = id => Response.json({ id, seq: 1 });
    await pick("b");
    await save("b", "b corrected"); // read again, while the first read is still out
    assert.equal(reads.length, 2);
    reads[0]({ text: "script b" });
    await setImmediate();
    assert.equal(scripts.now.text, "script a", "the older text is not shown");
    await late();
    assert.deepEqual(requests.filter(request => request.out()), fileWaits ? [file] : []);
    if (fileWaits) { assert.ok(file(), "the file has its turn"); return; }
    await tell(2, "c");
    assert.equal(scripts.now.text, "script c", "and Studio is followed");
    client.readRole = readRole;
    await tell(3, "b");
    assert.equal(scripts.now.text, "b corrected", "b opens once it answers");
  });
}

test("reads of one video share one clock until the last has answered, and a video that did answer is asked again later", async t => {
  const at = await studio(t), { pick, scripts, client, helper, reader, timers, late } = at;
  const { texts, save } = files(at), { readRole } = client, reads = [];
  client.readRole = (id, role) => id === "b" ? new Promise(answer => { reads.push(answer); }) : readRole(id, role);
  helper.post = id => Response.json({ id });
  await pick("b");
  const [clock] = timers;
  await save("b", "b corrected");
  reads[0]({ text: "script b" });
  await setImmediate();
  await save("b", "b corrected again");
  assert.deepEqual([...timers], [clock], "no new time for the third read");
  reads[2]({ text: texts.b }); // the second never answers
  await setImmediate();
  assert.equal(scripts.now.text, "b corrected again");
  await late();
  client.readRole = readRole;
  texts.b = "b corrected while it was closed";
  scripts.close();
  reader.idle();
  scripts.open({ text: "script b", studioId: "b" }); // Continue
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "b corrected while it was closed");
});

for (const second of ["answers", "fails too"]) {
  test(`a read that fails leaves no old clock behind when the one still out ${second}: the video is asked again later`, async t => {
    const at = await studio(t), { pick, scripts, client, helper, reader, timers, late } = at;
    const { texts, save } = files(at), { readRole } = client, first = Promise.withResolvers();
    const replies = [() => first.promise, () => { throw Error("connection lost"); }];
    client.readRole = async (id, role) => id === "b" ? replies.shift()() : readRole(id, role);
    helper.post = id => Response.json({ id });
    await pick("b");
    await save("b", "b corrected"); // read again, which fails at once
    assert.equal(replies.length, 0);
    if (second === "answers") first.resolve({ text: "script b" }); else first.reject(Error("connection lost"));
    await setImmediate();
    await late();
    client.readRole = readRole;
    texts.b = "b corrected while it was closed";
    scripts.close();
    reader.idle();
    scripts.open({ text: "script b", studioId: "b" }); // Continue
    reader.idle();
    await setImmediate();
    assert.equal(scripts.now.text, "b corrected while it was closed");
    assert.equal(timers.size, 0, "no clock is left");
  });
}

test("Back, Forward and Back again leave nothing of a switch in Studio that came meanwhile", async t => {
  const at = await studio(t), { scripts, reader, requests } = at, tell = teller(at);
  const { save } = files(at);
  scripts.close();
  reader.idle();
  scripts.ask(); // Forward: the link unpacks
  await tell(1, "b");
  assert.equal(scripts.now.text, "", "the link comes first");
  scripts.close();
  await save("b", "b corrected");
  reader.idle();
  await setImmediate();
  assert.equal(scripts.now.text, "");
  assert.equal(requests.some(request => request.out()), false);
  await tell(2, "c");
  assert.equal(scripts.now.text, "script c", "a fresh switch is followed");
});

test("after Back an old switch in the replay of a reconnect opens nothing, a fresh one does", async t => {
  const at = await studio(t), { bar, scripts, reader, signal, select, requests } = at, tell = teller(at);
  scripts.close();
  reader.idle();
  const replies = [{ reset: true, seq: 9, events: [switched(9, "a")] }];
  bar._fetchEvents = async () => replies.shift() ?? null;
  await bar._pollHelper(20, signal);
  await setImmediate();
  assert.equal(scripts.now.text, "");
  assert.equal(select.value, "a");
  assert.equal(requests.some(request => request.out()), false);
  await tell(10, "a");
  assert.equal(scripts.now.text, "script a", "chosen again in Studio");
});

// Everything that can still be on its way when the person goes Back to the start screen. `before` sets it off and
// returns how it arrives. `opens`: the one exception, a video picked here that Studio then has.
const readLater = (at) => { // as app.js reads a link, a file or a folder
  const request = at.scripts.ask();
  return async () => {
    if (await at.scripts.turn(request)) at.scripts.open({ text: "a local file" }, { request });
  };
};
const AFTER_BACK = {
  "the first answer of Studio, after a script opened by hand": { connect: false, before: at => { at.scripts.open({ text: "demo" }); return at.connect; } },
  "the first answer of Studio, after a link that still unpacked": { connect: false, before: at => { const link = readLater(at); return async () => { await at.connect(); await link(); }; } },
  "the first answer of Studio, after a broken link opened with Forward": { connect: false, before: at => {
    at.scripts.open({ text: "demo" });
    return async () => { const link = at.scripts.ask(); at.scripts.close({ quiet: true }); link.undo(); at.reader.idle(); await at.connect(); };
  } },
  "the first answer of Studio, after Back twice": { connect: false, before: at => { at.scripts.open({ text: "demo" }); at.scripts.close(); at.reader.idle(); return at.connect; } },
  "the first answer of Studio, when the connection fails at first": { connect: false, before: at => {
    at.scripts.open({ text: "demo" });
    at.helper.listFails = true;
    return async () => { await at.connect(); at.helper.listFails = false; await at.connect(); };
  } },
  "a reconnect": { before: at => () => teller(at)(20, "a", true) },
  "a reconnect, after a pick while Studio was away": { before: async at => {
    at.bar._helperConnected = false;
    await at.pick("b");
    return () => teller(at)(20, "a", true);
  } },
  "an old switch in the replay of a reconnect": { before: at => async () => {
    const replies = [{ reset: true, seq: 20, events: [switched(19, "b"), switched(20, "a")] }];
    at.bar._fetchEvents = async () => replies.shift() ?? null;
    await at.bar._pollHelper(30, at.signal);
  } },
  "a link, file or folder that is read late": { before: at => readLater(at) },
  "a link, file or folder that is read late, then a save": { before: at => { const read = readLater(at); return async () => { await read(); await at.save("a", "a corrected"); }; } },
  "a save of the script that was open": { before: at => () => at.save("a", "a corrected") },
  "a save of a picked video": { before: async at => { at.helper.post = id => Response.json({ id, seq: 1 }); await at.pick("b"); return () => at.save("b", "b corrected"); } },
  "the script of a picked video": { before: async at => {
    const read = Promise.withResolvers(), { readRole } = at.client;
    at.helper.post = id => Response.json({ id, seq: 1 });
    at.client.readRole = async (id, role) => { if (id === "b") await read.promise; return readRole(id, role); };
    await at.pick("b");
    return read.resolve;
  } },
  "the script of a video Studio switched to": { before: async at => {
    const read = Promise.withResolvers(), { readRole } = at.client;
    at.client.readRole = async (id, role) => { if (id === "b") await read.promise; return readRole(id, role); };
    await teller(at)(1, "b");
    return read.resolve;
  } },
  "a pick that is refused": { before: at => { const save = Promise.withResolvers(); at.helper.post = () => save.promise; at.pick("b"); return () => save.resolve(refused()); } },
  "a pick that fails": { before: at => { const save = Promise.withResolvers(); at.helper.post = () => save.promise; at.pick("b"); return () => save.resolve(failed()); } },
  "a pick that is saved": { opens: "script b", before: at => { const save = Promise.withResolvers(); at.helper.post = () => save.promise; at.pick("b"); return () => save.resolve(Response.json({ id: "b", seq: 1 })); } },
};
for (const [what, { connect, before, opens = "" }] of Object.entries(AFTER_BACK)) {
  test(`after Back comes ${what}: ${opens ? "it opens, as Studio has it now" : "the start screen stays"}, and a fresh switch in Studio opens`, async t => {
    const at = await studio(t, { connect }), { scripts, reader, requests, timers } = at;
    Object.assign(at, files(at));
    const arrives = await before(at);
    scripts.close();
    reader.idle();
    await arrives();
    for (let i = 0; i < 5; i++) await setImmediate();
    reader.idle();
    await setImmediate();
    assert.equal(scripts.now.text, opens);
    assert.equal(requests.some(request => request.out()), false);
    assert.equal(timers.size, 0);
    await teller(at)(40, "c");
    assert.equal(scripts.now.text, "script c");
  });
}

test("a first start screen nobody went back to still shows the video Studio has, also after a link that could not be opened", async t => {
  for (const broken of [false, true]) {
    const { connect, scripts } = await studio(t, { connect: false });
    if (broken) { const link = scripts.ask(); scripts.close({ quiet: true }); link.undo(); }
    await connect();
    assert.equal(scripts.now.text, "script a");
    t.mock.restoreAll();
  }
});

for (const silent of ["answer", "body"]) {
  const what = silent === "body" ? "stops halfway its answer" : "never answers";
  for (const [found, want] of [["b", "b"], ["a", "a"], ["nothing", "b"]]) {
    if (silent === "body" && found === "a") continue; // it began with "200 OK": Studio did save it
    test(`a save in the menu that ${what} ends: ${{ b: "Studio did save it", a: "Studio did not save it", nothing: "Studio does not say, so the choice stays here" }[found]}, and a retry works`, async t => {
      const at = await studio(t), { bar, scripts, helper, select, requests, silenceEnds } = at;
      const refusals = [];
      bar.addEventListener("techies:videorefused", ({ detail }) => refusals.push(detail.id));
      helper.silent = { "POST /api/active": silent };
      if (found === "nothing") helper.silent["GET /api/active"] = silent; else helper.activeId = found;
      const saving = at.pick("b");
      await setImmediate();
      assert.equal(scripts.now.text, "script a");
      await silenceEnds(); // of the save
      await silenceEnds(); // of the question which video Studio has
      await saving;
      assert.equal(select.value, want);
      assert.equal(scripts.now.text, `script ${want}`);
      assert.deepEqual(refusals, found === "a" ? ["b"] : []);
      assert.equal(requests.some(request => request.out()), false);
      helper.silent = null;
      helper.post = id => { helper.activeId = id; return Response.json({ id }); };
      await at.pick("c");
      assert.equal(select.value, "c");
      assert.equal(scripts.now.text, "script c");
    });
  }

  test(`a refusal is told, also when the list after it ${silent === "body" ? "stops halfway" : "never comes"}`, async t => {
    const at = await studio(t), { bar, scripts, helper, select, silenceEnds } = at;
    helper.post = refused;
    helper.silent = { "GET /api/videos": silent };
    const saving = at.pick("b");
    await setImmediate();
    await silenceEnds();
    await saving;
    assert.equal(bar._videoNote.textContent, notice);
    assert.equal(select.value, "a");
    assert.equal(scripts.now.text, "script a");
  });

  for (const path of ["GET /api/videos", "GET /api/active", "POST /api/events/poll"]) {
    test(`Studio is followed again after ${path} ${silent === "body" ? "stopped halfway" : "was not answered"}`, async t => {
      const at = await studio(t), { bar, scripts, helper, signal, silenceEnds } = at, tell = teller(at);
      const fetchEvents = bar._fetchEvents;
      helper.activeId = "b";
      helper.silent = { [path]: silent };
      if (!path.includes("poll")) bar._fetchEvents = async since => since === 0 ? { seq: 1, events: [switched(1, "b")] } : null;
      let ended = false;
      const polling = bar._pollHelper(0, signal).then(() => { ended = true; });
      await setImmediate();
      await silenceEnds();
      if (path.includes("poll")) assert.equal(ended, false, "Studio may be quiet for 25 seconds: that is no silence");
      await silenceEnds(25_000 + ANSWER_MS);
      assert.equal(ended, true, "the menu can connect again");
      await polling;
      helper.silent = null;
      bar._fetchEvents = fetchEvents;
      await tell(2, "c");
      assert.equal(scripts.now.text, "script c");
    });
  }
}
