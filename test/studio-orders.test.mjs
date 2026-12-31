// Studio's messages in any order: the real menu and the real script queue beside a stand-in Studio Helper whose
// answers come late, get lost or are refused, and which restarts. The orders are random, but the same on every run.
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { linkStudio, openScripts } from "../src/open-script.mjs";

let Bar;
globalThis.HTMLElement = class extends EventTarget {};
globalThis.customElements = { get: () => Bar, define: (_, element) => { Bar = element; } };
await import("../src/prompter-suite.mjs");

const quiet = async () => { for (let i = 0; i < 80; i++) await tick(); };

const tally = { kept: 0 };

/** Plays one random story and returns what is wrong at its end. `inStudio`: videos are also chosen in Studio itself. */
async function story(t, seed, inStudio) {
  let x = seed * 2654435761 >>> 0;
  const dice = (sides) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % sides; };
  const lag = async (most = 6) => { for (let i = dice(most); i > 0; i--) await tick(); };
  const log = [];
  const helper = { active: "a", first: 100, seq: 100, events: [], saves: { a: 0, b: 0, c: 0 }, over: false };
  const emit = (event) => helper.events.push({ seq: ++helper.seq, ...event });
  const own = new Set(); // the numbers of the switches made in Studio itself
  const switchTo = (id) => { helper.active = id; emit({ type: "active-changed", videoId: id }); };
  const save = (id) => { helper.saves[id]++; emit({ type: "file-changed", videoId: id, role: "prompter" }); };
  const unknown = (since) => since < helper.first || since > helper.seq;

  const listFails = seed % 2 === 0; // now and then, in half of the stories: the menu may then show an older video
  async function answer(url, body) {
    if (url.endsWith("/api/health")) return Response.json({ ok: true });
    if (url.endsWith("/api/videos") && listFails && started && !dice(5)) return new Response(null, { status: 503 });
    if (url.endsWith("/api/videos")) return Response.json({ videos: ["a", "b", "c"].map((id) => ({ id })), activeId: helper.active });
    if (url.endsWith("/api/events/poll")) {
      while (!helper.over && body.since && helper.seq === body.since) await tick();
      if (helper.over) return new Response(null, { status: 503 });
      return Response.json(body.since && unknown(body.since) ? { seq: helper.seq, reset: true, events: helper.events }
        : { seq: helper.seq, events: helper.events.filter((event) => event.seq > body.since) });
    }
    if (!body) return Response.json({ id: helper.active });
    const end = ["refused", "failed", "lost"][dice(6)] ?? "saved";
    log.push(`${body.id} ${end}`);
    if (end === "refused") return new Response(null, { status: 409 });
    if (end === "failed") return new Response(null, { status: 503 });
    switchTo(body.id);
    return end === "lost" ? null : Response.json({ id: body.id, seq: helper.seq });
  }
  t.mock.method(globalThis, "fetch", async (url, options) => {
    await lag();
    const reply = await answer(url, options?.body && JSON.parse(options.body));
    await lag();
    if (!reply) throw Error("connection lost");
    return reply;
  });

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
  const scripts = openScripts({ held: () => take });
  const requests = [];
  const { ask } = scripts;
  scripts.ask = () => { requests.push(ask()); return requests.at(-1); };
  const client = { readRole: async (id) => { const text = `${id} saved ${helper.saves[id]}`; await lag(); return { text }; } };
  const reader = linkStudio(bar, client, scripts, scripts.held, (text, studioId, request) => {
    scripts.open({ text, studioId }, { request, quiet: !request });
    queueMicrotask(() => reader.idle());
  });
  const free = () => { scripts.idle(); reader.idle(); };
  // The menu's own connection, which waits a second or more before it tries again.
  t.mock.method(globalThis, "setTimeout", (go) => { lag().then(go); });
  t.mock.method(globalThis, "clearTimeout", () => {});
  let started = false;
  const polling = bar._connectHelper();
  while (!scripts.now.text) await tick();
  started = true;

  let files = 0, last = "", picked = "", kept = "";
  bar.addEventListener("techies:videoselect", ({ detail }) => { picked = detail.id; });
  bar.addEventListener("techies:helperevent", ({ detail }) => { if (own.has(detail.seq)) last = ""; }); // now it is the newest choice
  bar.addEventListener("techies:helperready", ({ detail }) => { if (detail.reconnected && take) kept = picked; });
  async function file(name, works) {
    const request = scripts.ask();
    await lag(12);
    if (works && await scripts.turn(request)) scripts.open({ text: name }, { request }); else request.undo();
    free();
  }
  for (let steps = 3 + dice(5); steps > 0; steps--) {
    await lag(8);
    const id = "abc"[dice(3)], what = dice(12);
    if (what < 4 && menu.value !== id) { log.push(`pick ${id}`); last = ""; menu.value = id; capture(); change(); }
    else if (what === 4 && inStudio) { log.push(`Studio switches to ${id}`); switchTo(id); own.add(helper.seq); }
    else if (what === 5 || what === 6) {
      const name = `file ${++files}`, works = dice(4) > 0;
      log.push(works ? name : `${name} cannot be read`);
      if (works) last = name;
      file(name, works);
    } else if (what === 7) { log.push(`save ${id}`); save(id); }
    else if (what === 8) { log.push("restart"); helper.first = helper.seq = helper.seq + 1000; helper.events = []; if (dice(2)) save("a"); }
    else if (what > 9) { take = !take; log.push(take ? "take" : "the take ends"); free(); }
  }
  await quiet();
  take = false;
  free();
  await quiet();

  const { text, studioId } = scripts.now, wrong = [];
  helper.active0 = helper.active;
  if (scripts.asking) wrong.push("a request never ends");
  if (!listFails && menu.value !== helper.active) wrong.push(`the menu shows ${menu.value}`);
  // A pick made here that waits for a take stays, whatever the menu finds after a restart in that take.
  const right = [helper.active, kept].filter(Boolean).map((id) => `${id} saved ${helper.saves[id]}`);
  if (studioId ? !right.includes(text) : !text) wrong.push(`"${text}" is on screen`);
  if (last && text !== last) wrong.push(`"${text}" took the place of ${last}`);
  // Whatever is left over must not come back: a script opened by hand stays, and one from Studio is followed.
  for (const id of ["b", "c", "a"]) {
    switchTo(id);
    await quiet();
    const now = scripts.now;
    if (studioId ? now.studioId !== id : now.text !== text) { wrong.push(`then a switch to ${id} in Studio gives "${now.text}" after "${text}"`); break; }
  }
  helper.over = true;
  bar._stopHelper();
  await polling;
  t.mock.restoreAll();
  if (studioId && kept && studioId !== helper.active0) tally.kept++;
  return wrong.map((what) => `${seed}: ${what}, after ${log.join(", ")}`);
}

// ORDERS=20000 FROM=1 node --test test/studio-orders.test.mjs plays more of them.
const ORDERS = Number(process.env.ORDERS || 500), FROM = Number(process.env.FROM || 1);
test("orders that once went wrong end right", async (t) => {
  const wrong = [];
  for (const seed of [5016666, 1050416, 106329, 120865, 137855, 140274, 152545, 168186]) wrong.push(...await story(t, seed, true));
  for (const seed of [4665, 7211, 11885]) wrong.push(...await story(t, seed, false), ...await story(t, seed, true));
  assert.deepEqual(wrong, []);
});

for (const inStudio of [true, false]) {
  test(`picks, files, saves, takes and restarts in ${ORDERS} random orders${inStudio ? ", with switches in Studio itself" : ""}: menu, reader and Studio agree, and nothing stays waiting`, async (t) => {
    const wrong = [];
    for (let seed = FROM; seed < FROM + ORDERS; seed++) wrong.push(...await story(t, seed, inStudio));
    t.diagnostic(`a waiting pick stayed after a restart in a take: ${tally.kept}`);
    assert.equal(wrong.length, 0, `${wrong.length} wrong:\n${wrong.slice(0, 12).join("\n")}`);
  });
}
