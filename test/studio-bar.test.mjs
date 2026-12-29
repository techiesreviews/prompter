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
  bar._helperConnected = true;
  const scripts = openScripts();
  const helper = { activeId: "a", videos: ["a", "b", "c"].map(id => ({ id })) };
  const signal = new AbortController().signal;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith("/api/videos")) return Response.json(helper);
    if (opts?.method === "POST") return helper.post(JSON.parse(opts.body).id);
    return Response.json({ id: helper.activeId });
  });
  const client = { readRole: async id => ({ text: "script " + id }) };
  linkStudio(bar, client, scripts, () => false, (text, studioId, request) =>
    scripts.open({ text, studioId }, { request, quiet: !request }));
  await bar._refreshHelperLibrary({ signal });
  await setImmediate();
  assert.equal(scripts.now.studioId, "a");
  return { bar, scripts, helper, signal, select, async pick(id) {
    select.value = id;
    capture();
    await change();
    await setImmediate();
  } };
}

const refused = () => new Response(null, { status: 409 });

test("a refusal restores the saved video in the list and the reader until the next choice", async t => {
  const { bar, pick, scripts, helper, select } = await studio(t);
  helper.post = refused;
  helper.activeId = "c"; // The list catches a save the page has not heard about yet.
  await pick("b");
  assert.equal(scripts.now.studioId, "c");
  assert.equal(select.value, "c");
  assert.equal(bar._videoNote.textContent, "Studio could not open that video.");
  helper.post = id => Response.json({ id });
  await pick("a");
  assert.equal(bar._videoNote.textContent, "");
  assert.equal(select.value, "a");
  assert.equal(scripts.now.studioId, "a");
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
  helper.post = () => { throw new Error("offline"); };
  await pick("b");
  assert.equal(scripts.now.studioId, "b");
  bar._helperConnected = false;
  await pick("c");
  assert.equal(scripts.now.studioId, "c");
  assert.equal(scripts.asking, false);
});
