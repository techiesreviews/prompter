import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { linkStudio, openScripts } from "../src/open-script.mjs";

// Exercise the bundled element and the real script queue without a browser.
let Bar;
globalThis.HTMLElement = class extends EventTarget {};
globalThis.customElements = { get: () => Bar, define: (_, element) => { Bar = element; } };
await import("../src/prompter-suite.mjs");

async function studio(t) {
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
  const scripts = openScripts({ held: () => Boolean(helper.taking) });
  const signal = new AbortController().signal;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith("/api/videos")) return helper.listFails ? failed() : Response.json(helper);
    if (opts?.method === "POST") return helper.post(JSON.parse(opts.body).id);
    if (helper.offline) throw new Error("offline");
    return Response.json({ id: helper.activeId });
  });
  const client = { readRole: async id => ({ text: "script " + id }) };
  const reader = linkStudio(bar, client, scripts, scripts.held, (text, studioId, request) =>
    scripts.open({ text, studioId }, { request, quiet: !request }));
  await bar._refreshHelperLibrary({ signal });
  await setImmediate();
  assert.equal(scripts.now.studioId, "a");
  return { bar, reader, scripts, helper, signal, select, async pick(id) {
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
