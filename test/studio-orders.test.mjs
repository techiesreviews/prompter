// Studio's messages in any order: the real menu and the real script queue beside a stand-in Studio Helper whose
// answers come late, get lost or are refused, and which restarts. The orders are random, but the same on every run.
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { ANSWER_MS, linkStudio, openScripts, studioFetch } from "../src/open-script.mjs";

let Bar;
globalThis.HTMLElement = class extends EventTarget {};
globalThis.customElements = { get: () => Bar, define: (_, element) => { Bar = element; } };
await import("../src/prompter-suite.mjs");

const ticks = async (many) => { for (let i = 0; i < many; i++) await tick(); };
const GIVES_UP = 25; // ticks: longer than any answer that does come

const NEVER_OPEN = { d: null, e: "notes without a section", f: "no answer" }; // what these videos have for a script
const hasSection = (text) => text !== NEVER_OPEN.e;

/**
 * What may be on screen once everything has come to rest: the newest choice made here that can open. Gives the texts
 * of files, "" for the start screen, "Studio" for a script from Studio, and "link" when that may be a link's own video.
 */
function mayBeOpen(choices) {
  const may = [];
  let ended = false; // a saved pick that opens nothing ended the pick before it, unless that one was open by then
  for (const { name, works, studioId, back, switched, pick, saved } of choices.toReversed()) {
    if (back) return [...may, "", ...(switched ? ["Studio"] : [])];
    if (studioId) return [...may, "Studio", "link"];
    if (works) return [...may, name];
    if (!saved) continue;
    if (pick in NEVER_OPEN) { ended = true; continue; }
    may.push("Studio");
    if (!ended) return may;
  }
  return [...may, "Studio"];
}

/**
 * Plays one random story and returns what is wrong at its end. `inStudio`: videos are also chosen in Studio itself.
 * `all`: also videos that open nothing or never answer, files that never answer, Back to the start screen, and links that take long to unpack, one of them as
 * the page loads. The orders that once went wrong were found without those, and only go the same way without them.
 */
async function story(t, seed, inStudio, all = true) {
  let x = seed * 2654435761 >>> 0;
  const dice = (sides) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % sides; };
  const lag = async (most = 6) => { for (let i = dice(most); i > 0; i--) await tick(); };
  const log = [], ids = all ? "abcdef" : "abc";
  const quiet = () => ticks(all ? 160 : 80);
  const helper = { active: "a", first: 100, seq: 100, events: [], saves: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }, over: false };
  const emit = (event) => helper.events.push({ seq: ++helper.seq, ...event });
  const switchTo = (id) => { helper.active = id; emit({ type: "active-changed", videoId: id }); };
  const save = (id) => { helper.saves[id]++; emit({ type: "file-changed", videoId: id, role: "prompter" }); };
  const restart = () => { helper.first = helper.seq = helper.seq + 1000; helper.events = []; };
  const unknown = (since) => since < helper.first || since > helper.seq;

  const listFails = seed % 2 === 0; // now and then, in half of the stories: the menu may then show an older video
  async function answer(url, body, signal) {
    if (url.endsWith("/api/health")) return Response.json({ ok: true });
    if (url.endsWith("/api/videos") && listFails && started && !dice(5)) return new Response(null, { status: 503 });
    if (url.endsWith("/api/videos")) return Response.json({ videos: [...ids].map((id) => ({ id })), activeId: helper.active });
    if (url.endsWith("/api/events/poll")) {
      while (!helper.over && body.since && helper.seq === body.since) await tick();
      if (helper.over) return new Response(null, { status: 503 });
      return Response.json(body.since && unknown(body.since) ? { seq: helper.seq, reset: true, events: helper.events }
        : { seq: helper.seq, events: helper.events.filter((event) => event.seq > body.since) });
    }
    if (!body) return Response.json({ id: helper.active });
    const end = ["refused", "failed", "lost", ...(all ? ["silent"] : [])][dice(all ? 7 : 6)] ?? "saved";
    log.push(`${body.id} ${end}`);
    if (end === "refused") return new Response(null, { status: 409 });
    if (end === "failed") return new Response(null, { status: 503 });
    const saved = end === "silent" ? dice(3) : 1; // a helper that falls silent saved it first, long after, or not at all
    if (saved === 1) switchTo(body.id);
    if (saved === 2) ticks(GIVES_UP + dice(GIVES_UP)).then(() => switchTo(body.id));
    if (end === "silent") return new Promise((_, fail) => { signal.addEventListener("abort", () => fail(signal.reason)); });
    return end === "lost" ? null : Response.json({ id: body.id, seq: helper.seq });
  }
  // Only a silent helper runs out of time here: the wait for news, which may last, is not played.
  const clock = { setTimeout: (go, ms) => { if (ms === ANSWER_MS) ticks(GIVES_UP).then(go); } };
  t.mock.method(globalThis, "fetch", studioFetch(async (url, options) => {
    await lag();
    const reply = await answer(url, options?.body && JSON.parse(options.body), options?.signal);
    await lag();
    if (!reply) throw Error("connection lost");
    return reply;
  }, clock));

  const bar = new Bar();
  let capture, change;
  const menu = { addEventListener(_, fn, before) { if (before) capture = fn; else change = fn; } };
  bar.shadowRoot = { querySelector: (name) => name === ".video-select" ? menu : new EventTarget(), querySelectorAll: () => [] };
  bar.getAttribute = () => null;
  bar.hasAttribute = (name) => name === "enable-helper";
  bar._renderVideos = () => { menu.value = bar._activeId; };
  bar._renderApps = () => {};
  bar._render();
  bar._trigger.setAttribute = () => {};
  bar._helperConnected = true;

  let take = false;
  const scripts = openScripts({ held: () => take && Boolean(scripts.now.text), clock: {
    setTimeout: (go) => { const timer = { go }; ticks(GIVES_UP).then(() => timer.go?.()); return timer; },
    clearTimeout: (timer) => { if (timer) timer.go = null; },
  } });
  const requests = [];
  const { ask } = scripts;
  scripts.ask = (...place) => { requests.push(ask(...place)); return requests.at(-1); };
  const saved = (id) => id in NEVER_OPEN ? NEVER_OPEN[id] : `${id} saved ${helper.saves[id]}`;
  const client = { readRole: async (id) => { const text = saved(id); if (id === "f") await new Promise(() => {}); await lag(); return { text }; } };
  const reader = linkStudio(bar, client, scripts, scripts.held, async (text, studioId, request) => {
    if (!hasSection(text)) return;
    scripts.open({ text, studioId }, { request, quiet: !request });
    queueMicrotask(() => reader.idle());
  }, hasSection);
  const free = () => { scripts.idle(); reader.idle(); };
  // The menu's own connection, which waits a second or more before it tries again.
  t.mock.method(globalThis, "setTimeout", (go) => { lag().then(go); });
  t.mock.method(globalThis, "clearTimeout", () => {});
  let files = 0;
  const choices = []; // what was asked for here, oldest first
  /** A file, or with a `studioId` the link to a script of Studio. */
  async function file(name, works, studioId = "", answers = true) {
    choices.push({ name, works, studioId });
    const request = scripts.ask();
    await (answers ? lag(12) : scripts.inTime(new Promise(() => {})).catch(() => {})); // safe to drop: this file is in the story as one that fails
    if (works && await scripts.turn(request)) scripts.open({ text: name, studioId }, { request }); else request.undo();
    free();
  }
  // The menu answers for its newest pick only.
  bar.addEventListener("techies:videoselect", () => { choices.findLast((choice) => choice.pick).saved = true; });
  // Back holds until the page hears that Studio has another video, or the same one chosen afresh.
  let has;
  const switched = () => { const back = choices.findLast((choice) => choice.back); if (back) back.switched = true; };
  bar.addEventListener("techies:videoselect", switched);
  bar.addEventListener("techies:videorefused", ({ detail }) => { if (detail.restoredId !== has) switched(); });
  bar.addEventListener("techies:helperevent", ({ detail }) => { if (detail.type === "active-changed") { has = detail.videoId; switched(); } });
  bar.addEventListener("techies:helperready", ({ detail }) => { if (started && detail.reconnected && detail.activeId !== has) switched(); has = detail.activeId; });
  let started = false; // the menu has its first list: from here there is something to pick, and a list may fail to load
  bar.addEventListener("techies:helperready", () => { started = true; });
  const reloads = all && !dice(3);
  if (reloads) { log.push("the page loads with a link to a"); file(saved("a"), true, "a"); }
  const early = all && !reloads && !dice(3); // a script opened by hand, and maybe Back, before Studio answers
  if (!reloads) scripts.close(); // the page's first start screen
  const unpacks = early && !dice(3); // that script is a link, still unpacking when Back comes
  if (unpacks) { log.push("a link to a before Studio answers"); file(saved("a"), true, "a"); }
  else if (early) { log.push("opened before Studio answers"); choices.push({ name: "file 0", works: true }); scripts.open({ text: "file 0" }); free(); }
  if (unpacks || (early && dice(2))) { log.push("Back"); choices.push({ back: true }); scripts.close(); free(); }
  const polling = bar._connectHelper();
  while (!reloads && !early && !scripts.now.text) await tick();

  for (let steps = 3 + dice(5); steps > 0; steps--) {
    await lag(8);
    if (all) await tick(); // in a browser no click comes in the middle of other work
    const id = ids[dice(ids.length)], what = dice(all ? 15 : 12);
    if (what < 4 && started && menu.value !== id) { log.push(`pick ${id}`); choices.push({ pick: id }); menu.value = id; capture(); change(); }
    else if (what === 4 && inStudio) { log.push(`Studio switches to ${id}`); switchTo(id); }
    else if (what === 5 || what === 6) {
      const name = `file ${++files}`, works = dice(4) > 0;
      const answers = works || !all || dice(2) > 0;
      log.push(works ? name : `${name} ${answers ? "cannot be read" : "never answers"}`);
      file(name, works, "", answers);
    } else if (what === 7) { log.push(`save ${id}`); save(id); }
    else if (what === 8) { log.push("restart"); restart(); if (dice(2)) save("a"); }
    else if (what === 12) { log.push("Back"); choices.push({ back: true }); scripts.close(); free(); }
    else if (what === 13) { log.push("a link to a"); file(saved("a"), true, "a"); }
    else if (what > 9) { take = !take; log.push(take ? "take" : "the take ends"); free(); }
  }
  await quiet();
  take = false;
  free();
  await quiet();

  const { text, studioId } = scripts.now, wrong = [];
  const may = mayBeOpen(choices);
  if (requests.some((request) => request.out())) wrong.push("a request never ends");
  if (!listFails && menu.value !== helper.active) wrong.push(`the menu shows ${menu.value}`);
  if (!may.includes(studioId ? "Studio" : text)) wrong.push(`"${text}" is on screen, not ${may.map((one) => one || "the start screen").join(" or ")}`);
  if (studioId && text !== saved(studioId)) wrong.push(`"${text}" is on screen, not "${saved(studioId)}"`);
  if (studioId && studioId !== helper.active && !(helper.active in NEVER_OPEN) && !may.includes("link")) wrong.push(`"${text}" is on screen, and Studio has ${helper.active}`);
  // Whatever is left over must not come back: a script opened by hand stays, so does the start screen until Studio
  // switches, and a script from Studio is followed.
  const then = async (what, want) => {
    await quiet();
    if (!wrong.length && scripts.now.text !== want()) wrong.push(`then ${what} gives "${scripts.now.text}" after "${text}", not "${want()}"`);
  };
  if (all) {
    save(studioId || helper.active);
    await then("a save", () => studioId ? saved(studioId) : text);
    const { active } = helper;
    if (!text && dice(2)) helper.active = "";
    restart();
    if (helper.active && dice(2)) emit({ type: "active-changed", videoId: active }); // an old switch, in the replay
    await then("a restart", () => studioId ? saved(studioId) : text);
    helper.active = active;
  }
  for (const id of ["b", "c", "a"]) {
    switchTo(id);
    await then(`a switch to ${id} in Studio`, () => studioId || !text ? saved(id) : text);
  }
  helper.over = true;
  bar._stopHelper();
  await polling;
  t.mock.restoreAll();
  return wrong.map((what) => `${seed}: ${what}, after ${log.join(", ")}`);
}

// ORDERS=20000 FROM=1 node --test test/studio-orders.test.mjs plays more of them.
const ORDERS = Number(process.env.ORDERS || 500), FROM = Number(process.env.FROM || 1);
test("orders that once went wrong end right", async (t) => {
  const wrong = [];
  for (const seed of [5016666, 1050416, 106329, 120865, 137855, 140274, 152545, 168186]) wrong.push(...await story(t, seed, true, false));
  for (const seed of [4665, 7211, 11885]) wrong.push(...await story(t, seed, false, false), ...await story(t, seed, true, false));
  assert.deepEqual(wrong, []);
});

for (const inStudio of [true, false]) {
  test(`picks, files, links, saves, takes, restarts and Back in ${ORDERS} random orders${inStudio ? ", with switches in Studio itself" : ""}: menu, reader and Studio agree, and nothing stays waiting`, async (t) => {
    const wrong = [];
    for (let seed = FROM; seed < FROM + ORDERS; seed++) wrong.push(...await story(t, seed, inStudio));
    assert.equal(wrong.length, 0, `${wrong.length} wrong:\n${wrong.slice(0, 12).join("\n")}`);
  });
}
