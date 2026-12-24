import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { join, resolve } from "node:path";
import { HELPER_FILES, INLINED, build, zipStore } from "../scripts/build.mjs";
import { HELPER_ASK_MS, HELPER_ASKS, HELPER_TAG, HELPER_ZIP, helperInstallable, helperLink } from "../src/helper.mjs";
import { PLAIN_WINDOW, pageAddress, prompterSite, screenArea, siteOf, startHelper } from "../helper/screen.js";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");

// A clock the test moves by hand.
function fakeClock() {
  let now = 0;
  const timers = new Map();
  let next = 1;
  return {
    now: () => now,
    setTimeout(fn, ms) { timers.set(next, { at: now + ms, fn }); return next++; },
    clearTimeout(id) { timers.delete(id); },
    tick(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
    },
  };
}
const flush = () => new Promise((r) => setImmediate(r));

test("the page inlines the helper's link after the main screen's rules", () => {
  assert.ok(INLINED.includes("src/helper.mjs"));
  assert.ok(INLINED.indexOf("src/main-screen.mjs") < INLINED.indexOf("src/helper.mjs"));
  assert.equal(HELPER_ZIP, "/helper/prompter-helper.zip");
  assert.deepEqual(HELPER_ASKS, { open: "open-screen", show: "show", wait: "wait", spot: "spot", sites: "sites" });
});

test("the page and the helper find each other: hello, then here", () => {
  const sent = [];
  let changes = 0;
  const link = helperLink({ post: (m) => sent.push(m), clock: fakeClock(), onChange: () => changes++ });
  assert.equal(link.linked, false);
  link.hello();
  assert.deepEqual(sent, [{ [HELPER_TAG]: "page", type: "hello" }]);
  link.receive({ [HELPER_TAG]: "page", type: "here", version: "9" });
  assert.equal(link.linked, false, "the page's own messages are not the helper's");
  link.receive({ type: "here", version: "9" });
  link.receive("here");
  link.receive(null);
  assert.equal(link.linked, false, "untagged messages are ignored");
  link.receive({ [HELPER_TAG]: "helper", type: "here", version: "1.0.0" });
  assert.equal(link.linked, true);
  assert.equal(link.version, "1.0.0");
  link.receive({ [HELPER_TAG]: "helper", type: "here", version: "1.0.0" });
  assert.equal(changes, 1, "told once");
});

test("an ask waits for its own answer, and gives up when none comes", async () => {
  const sent = [];
  const clock = fakeClock();
  const link = helperLink({ post: (m) => sent.push(m), clock, now: clock.now });
  clock.tick(1000);
  assert.deepEqual(await link.ask(HELPER_ASKS.show, { url: "https://a.example/" }), { ok: false, error: "no helper" }, "nothing is sent before the helper says it is here");
  assert.equal(sent.length, 0);
  link.receive({ [HELPER_TAG]: "helper", type: "here", version: "1" });
  const first = link.ask(HELPER_ASKS.show, { url: "https://a.example/", area: null });
  const second = link.ask(HELPER_ASKS.wait);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].type, "show");
  assert.equal(sent[0][HELPER_TAG], "page");
  assert.equal(sent[0].url, "https://a.example/");
  assert.equal(sent[0].until, 1000 + HELPER_ASK_MS, "each ask says when the page stops waiting for it, so the helper never acts on it later");
  assert.notEqual(sent[0].id, sent[1].id);
  link.receive({ [HELPER_TAG]: "helper", type: "reply", id: sent[1].id, ok: true });
  link.receive({ [HELPER_TAG]: "helper", type: "reply", id: sent[0].id, ok: "yes", opened: true });
  assert.deepEqual(await second, { ok: true });
  assert.deepEqual(await first, { ok: false, opened: true }, "only true is ok");
  const third = link.ask(HELPER_ASKS.show, { url: "https://b.example/" });
  clock.tick(HELPER_ASK_MS - 1);
  await flush();
  clock.tick(1);
  assert.deepEqual(await third, { ok: false, error: "no answer" });
  link.receive({ [HELPER_TAG]: "helper", type: "reply", id: sent[2].id, ok: true }); // too late: nothing happens
});

test("the helper is offered only where it can be installed: a Chromium browser on a computer", () => {
  const brands = (...names) => names.map((brand) => ({ brand, version: "142" }));
  assert.equal(helperInstallable({ brands: brands("Chromium", "Google Chrome", "Not_A Brand"), mobile: false, platform: "Windows" }), true, "Chrome");
  assert.equal(helperInstallable({ brands: brands("Chromium", "Microsoft Edge"), mobile: false, platform: "Windows" }), true, "Edge");
  // Opera, Brave and Vivaldi name Chromium too and load extensions the same way.
  assert.equal(helperInstallable({ brands: brands("Chromium", "Opera", "Not_A Brand"), mobile: false, platform: "macOS" }), true, "Opera");
  assert.equal(helperInstallable({ brands: brands("Chromium", "Google Chrome"), mobile: true, platform: "Android" }), false, "Chrome on a phone");
  assert.equal(helperInstallable({ brands: brands("Chromium", "Google Chrome"), mobile: false, platform: "Android" }), false, "Chrome on an Android tablet that says Android");
  assert.equal(helperInstallable(undefined), false, "Firefox and Safari have no userAgentData");
  assert.equal(helperInstallable({ brands: brands("Not_A Brand"), mobile: false, platform: "Linux" }), false, "no Chromium brand");
  assert.equal(helperInstallable({ brands: "Chromium", mobile: false }), false);
});

test("a main screen closed by hand is passed on", () => {
  const screens = [];
  const link = helperLink({ post() {}, clock: fakeClock(), onScreen: (open) => screens.push(open) });
  link.receive({ [HELPER_TAG]: "helper", type: "screen", open: false });
  link.receive({ [HELPER_TAG]: "page", type: "screen", open: false });
  assert.deepEqual(screens, [false]);
});

test("an answer on the main screen's site question is passed on", () => {
  let sites = 0;
  const link = helperLink({ post() {}, clock: fakeClock(), onSites: () => sites++ });
  link.receive({ [HELPER_TAG]: "helper", type: "sites" });
  link.receive({ [HELPER_TAG]: "page", type: "sites" });
  assert.equal(sites, 1);
});

test("the extension asks for as little as it can, on the Prompter's sites only", () => {
  const manifest = JSON.parse(read("helper/manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage", "scripting"], "no tabs, no history access");
  assert.equal(manifest.host_permissions, undefined, "no site's pages up front");
  assert.equal(manifest.optional_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://*/*"], "a site's pages only once the person allows that one site");
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.deepEqual(manifest.content_scripts, [{
    matches: ["https://prompter.techies.tools/*", "https://preview-prompter.techies.tools/*", "https://preview.prompter.techies.tools/*", "http://localhost/*", "http://127.0.0.1/*"],
    js: ["content.js"],
    run_at: "document_start",
  }]);
  assert.deepEqual(manifest.background, { service_worker: "background.js", type: "module" });
  const content = read("helper/content.js");
  assert.ok(content.includes(`const TAG = "${HELPER_TAG}";`), "the tab's part uses the page's tag");
  assert.match(content, /e\.source !== window \|\| e\.origin !== location\.origin/, "and hears only its own page");
  assert.match(content, /const ask = \{ type: m\.type, url: m\.url, area: m\.area, until: m\.until, click: m\.click === true \};/, "and passes on only the ask, the address, the area, until when the page waits and whether a click asked");
  assert.match(content, /sendMessage\(ask\)/);
  assert.doesNotMatch(content + read("helper/screen.js") + read("helper/waiting.js") + read("helper/spot.js"), /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|console\./, "nothing leaves the browser, nothing is logged");
});

test("only the Prompter's sites and web pages count", () => {
  for (const ok of ["https://prompter.techies.tools", "https://preview-prompter.techies.tools", "https://preview.prompter.techies.tools", "http://localhost:8787", "http://127.0.0.1:4173", "http://localhost"]) assert.ok(prompterSite(ok), ok);
  for (const no of ["https://prompter.techies.tools.evil.example", "https://preview-prompter.techies.tools.evil.example", "https://other.prompter.techies.tools", "http://prompter.techies.tools", "https://evil.example", "http://localhost.evil.example", "https://localhost:8787", "", undefined, "null"]) assert.ok(!prompterSite(no), String(no));
  assert.equal(pageAddress("https://a.example/x?y#z"), "https://a.example/x?y#z");
  assert.equal(pageAddress("http://a.example"), "http://a.example/");
  for (const no of ["javascript:alert(1)", "file:///c:/x", "chrome://settings", "data:text/html,x", "not a url", undefined]) assert.equal(pageAddress(no), "", String(no));
  assert.deepEqual(screenArea({ left: 1920, top: 0, width: 1920, height: 1040, extra: 1 }), { left: 1920, top: 0, width: 1920, height: 1040 });
  assert.deepEqual(screenArea({ left: -1280, top: -20, width: 1280, height: 1000 }), { left: -1280, top: -20, width: 1280, height: 1000 });
  for (const no of [null, undefined, "x", { left: 0, top: 0, width: 10, height: 900 }, { left: 0.5, top: 0, width: 900, height: 900 }, { left: 0, top: 0, width: 900 }]) assert.equal(screenArea(no), null);
  assert.equal(siteOf("https://a.example/x?y#z"), "https://a.example/*");
  assert.equal(siteOf("http://b.example:8080/"), "http://b.example/*");
  for (const no of ["javascript:alert(1)", "file:///c:/x", "chrome://settings", "not a url", undefined, "https://*.example/"]) assert.equal(siteOf(no), "", String(no));
});

// A browser that keeps windows and tabs in memory, enough for the helper's calls.
function fakeChrome() {
  const windows = new Map();
  const tabs = new Map();
  const session = new Map();
  const local = new Map();
  const granted = new Set();
  const calls = [];
  const listeners = { message: [], windowGone: [], tabGone: [] };
  let nextId = 100;
  const sentToTabs = [];
  const area = (map) => ({
    async get(key) {
      if (key === null) return Object.fromEntries(map);
      return map.has(key) ? { [key]: structuredClone(map.get(key)) } : {};
    },
    async set(items) { for (const [k, v] of Object.entries(items)) map.set(k, structuredClone(v)); },
    async remove(key) { map.delete(key); },
  });
  const chrome = {
    calls, wins: windows, tabMap: tabs, session, local, granted, sentToTabs, listeners,
    runtime: {
      getURL: (path) => `chrome-extension://abc/${path}`,
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
    storage: { session: area(session), local: area(local) },
    permissions: {
      async contains({ origins }) { return origins.every((o) => granted.has(o)); },
    },
    // What the page script answers (`result`), or a refusal (`fail`: the tab went to another site).
    scripting: {
      result: true,
      fail: false,
      loaded: Promise.resolve(), // the browser runs a script once the page has loaded
      async executeScript(opts) {
        calls.push(["scripting", opts.target.tabId, opts.files || opts.args]);
        await chrome.scripting.loaded;
        if (chrome.scripting.fail) throw new Error("Cannot access contents of the page");
        return [{ result: opts.files ? undefined : chrome.scripting.result }];
      },
    },
    windows: {
      async get(id) { if (!windows.has(id)) throw new Error("no window"); return windows.get(id); },
      async create(opts) {
        calls.push(["windows.create", opts]);
        const id = nextId++;
        const tab = { id: nextId++, windowId: id, url: opts.url, active: true };
        tabs.set(tab.id, tab);
        windows.set(id, { id, ...opts, tabs: [tab] });
        return windows.get(id);
      },
      async update(id, opts) { calls.push(["windows.update", id, opts]); return windows.get(id); },
      onRemoved: { addListener: (fn) => listeners.windowGone.push(fn) },
    },
    tabs: {
      async create(opts) {
        calls.push(["tabs.create", opts.url]);
        const tab = { id: nextId++, ...opts };
        tabs.set(tab.id, tab);
        return tab;
      },
      async update(id, opts) {
        if (!tabs.has(id)) throw new Error("no tab");
        calls.push(["tabs.update", id, opts]);
        return Object.assign(tabs.get(id), opts);
      },
      // As in the browser: a tab's address shows only for a site the helper may open (`landed`: where
      // the link went on to).
      async get(id) {
        if (!tabs.has(id)) throw new Error("no tab");
        const t = tabs.get(id);
        const u = new URL(t.landed ?? t.url);
        return { ...t, status: t.status ?? "complete", url: granted.has(`${u.protocol}//${u.hostname}/*`) ? u.href : undefined };
      },
      async sendMessage(id, m) { sentToTabs.push([id, m]); },
      onRemoved: { addListener: (fn) => listeners.tabGone.push(fn) },
    },
  };
  chrome.ask = (m, sender = { tab: { id: 7, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" }) => new Promise((resolve) => {
    const kept = listeners.message[0](m, sender, resolve);
    if (kept !== true) resolve("ignored");
  });
  return chrome;
}

test("the helper opens one main screen per Prompter tab, and a real tab per page that it brings back", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const area = { left: 1920, top: 0, width: 1920, height: 1080 };
  assert.deepEqual(await chrome.ask({ type: "open-screen", area }), { ok: true });
  const [, made] = chrome.calls[0];
  assert.deepEqual(made, { url: "chrome-extension://abc/waiting.html", focused: false, type: "normal", ...area }, "on the other screen, without taking the keys");
  const winId = [...chrome.wins.keys()][0];
  assert.deepEqual(chrome.calls.slice(1, 3), [["windows.update", winId, { state: "fullscreen" }], ["windows.update", 1, { focused: true }]], "full screen there, then the keys go back to the Prompter");
  chrome.calls.length = 0;
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://playground.wordpress.net/", area }), { ok: true, opened: true });
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://patchstack.com/", area }), { ok: true, opened: true });
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://playground.wordpress.net/", area }), { ok: true, opened: false }, "the Playground's tab comes back, never loaded again");
  assert.equal(chrome.calls.filter(([c]) => c === "tabs.create").length, 2);
  assert.equal(chrome.calls.filter(([c]) => c === "windows.create").length, 0, "the same window");
  const tabsMade = [...chrome.tabMap.values()].filter((t) => t.windowId === winId && t.url.startsWith("https://"));
  assert.ok(tabsMade.every((t) => t.active === true));
  assert.deepEqual(await chrome.ask({ type: "wait", area }), { ok: true });
  assert.deepEqual(chrome.calls.at(-1), ["tabs.update", 101, { active: true }], "the waiting page comes to the front again");
  // Another Prompter tab gets its own main screen.
  await chrome.ask({ type: "show", url: "https://patchstack.com/", click: true }, { tab: { id: 8, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" });
  assert.equal(chrome.wins.size, 2);
  assert.deepEqual(chrome.wins.get([...chrome.wins.keys()][1]).width, PLAIN_WINDOW.width, "with no screen known, a plain window");
});

test("the background answers the live site and both test addresses, and no other site", async () => {
  const ask = async (origin) => {
    const chrome = fakeChrome();
    startHelper(chrome);
    const answer = await chrome.ask({ type: "open-screen" }, { tab: { id: 7, windowId: 1 }, frameId: 0, origin });
    return [answer, chrome.wins.size];
  };
  for (const ok of ["https://prompter.techies.tools", "https://preview-prompter.techies.tools", "https://preview.prompter.techies.tools"]) assert.deepEqual(await ask(ok), [{ ok: true }, 1], ok);
  assert.deepEqual(await ask("https://other.prompter.techies.tools"), ["ignored", 0]);
});

test("a page tab closed by hand opens again; a main screen closed by hand is forgotten and its Prompter tab told", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "show", url: "https://a.example/", click: true });
  const tab = [...chrome.tabMap.values()].find((t) => t.url === "https://a.example/");
  chrome.tabMap.delete(tab.id);
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/" }), { ok: true, opened: true });
  const winId = [...chrome.wins.keys()][0];
  chrome.wins.delete(winId);
  await chrome.listeners.windowGone[0](winId);
  assert.deepEqual(chrome.sentToTabs, [[7, { type: "screen", open: false }]]);
  assert.equal(chrome.session.size, 0);
  await chrome.ask({ type: "show", url: "https://a.example/", click: true });
  assert.equal(chrome.wins.size, 1, "the next click opens a new main screen");
  chrome.listeners.tabGone[0](7);
  await flush();
  assert.equal(chrome.session.size, 0, "a closed Prompter tab's memory goes");
});

test("a page that comes by itself, or the waiting page, never opens a main screen: only Connect and a click do", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/" }), { ok: false, error: "no main screen" });
  assert.deepEqual(await chrome.ask({ type: "wait" }), { ok: false, error: "no main screen" });
  assert.deepEqual(chrome.calls, [], "no window, no tab");
  // Closed by hand a moment before the page settles at the reading line, before the page heard so.
  await chrome.ask({ type: "open-screen" });
  const winId = [...chrome.wins.keys()][0];
  chrome.wins.delete(winId);
  chrome.calls.length = 0;
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/" }), { ok: false, error: "no main screen" });
  assert.deepEqual(await chrome.ask({ type: "wait" }), { ok: false, error: "no main screen" });
  assert.equal(chrome.calls.filter(([c]) => c === "windows.create").length, 0, "the closed window does not come back by itself");
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", click: true }), { ok: true, opened: true }, "a link button or Connect's pre-open run opens it");
  assert.equal(chrome.calls.filter(([c]) => c === "windows.create").length, 1);
});

test("the helper hears only the Prompter's own top page, and only its asks", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const prompter = { tab: { id: 7, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" };
  assert.equal(await chrome.ask({ type: "show", url: "https://a.example/" }, { ...prompter, origin: "https://evil.example" }), "ignored");
  assert.equal(await chrome.ask({ type: "show", url: "https://a.example/" }, { ...prompter, frameId: 3 }), "ignored");
  assert.equal(await chrome.ask({ type: "show", url: "https://a.example/" }, { frameId: 0, origin: "https://prompter.techies.tools" }), "ignored");
  assert.equal(await chrome.ask({ type: "toString" }, prompter), "ignored");
  assert.equal(await chrome.ask(null, prompter), "ignored");
  assert.deepEqual(await chrome.ask({ type: "show", url: "javascript:alert(1)" }, prompter), { ok: false, error: "not a web page" });
  assert.equal(chrome.wins.size, 0);
});

test("two quick asks never open two main screens", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await Promise.all([chrome.ask({ type: "show", url: "https://a.example/", click: true }), chrome.ask({ type: "show", url: "https://a.example/", click: true }), chrome.ask({ type: "open-screen" })]);
  assert.equal(chrome.wins.size, 1);
  assert.equal(chrome.calls.filter(([c]) => c === "tabs.create").length, 1);
});

test("a failing browser call answers no, and the next ask still works", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const create = chrome.windows.create;
  chrome.windows.create = async () => { throw new Error("blocked"); };
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", click: true }), { ok: false, error: "could not switch" });
  chrome.windows.create = create;
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", click: true }), { ok: true, opened: true });
});

test("an ask the page has stopped waiting for is not carried out", async () => {
  let now = 50000;
  const chrome = fakeChrome();
  startHelper(chrome, () => now);
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", until: now - 1 }), { ok: false, error: "too late" });
  assert.deepEqual(chrome.calls, [], "no window, no tab: the screen stays where it was");
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", until: now, click: true }), { ok: true, opened: true });
  // Queued behind a slow ask, it is checked when its turn comes.
  const create = chrome.tabs.create;
  chrome.tabs.create = async (opts) => { now += 6000; return create(opts); };
  const slow = chrome.ask({ type: "show", url: "https://b.example/", until: now + 5000 });
  const late = chrome.ask({ type: "show", url: "https://a.example/", until: now + 5000 });
  assert.deepEqual(await slow, { ok: true, opened: true });
  assert.deepEqual(await late, { ok: false, error: "too late" });
  assert.equal(chrome.calls.filter(([c]) => c === "tabs.update").length, 0, "the earlier tab is not brought back late");
  // The waiting page only ever hides a page, so it still comes when its turn is late.
  const waitTab = [...chrome.session.values()][0].waitTabId;
  assert.deepEqual(await chrome.ask({ type: "wait", until: now - 1 }), { ok: true });
  assert.deepEqual(chrome.calls.at(-1), ["tabs.update", waitTab, { active: true }]);
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/" }), { ok: true, opened: false }, "an ask with no time still works");
});

test("a show that took too long getting the main screen ready does not switch the tab after all", async () => {
  let now = 0;
  const chrome = fakeChrome();
  startHelper(chrome, () => now);
  const create = chrome.windows.create;
  chrome.windows.create = async (opts) => { now += 6000; return create(opts); };
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/", until: 5000, click: true }), { ok: false, error: "too late" });
  assert.equal(chrome.calls.filter(([c]) => c === "tabs.create").length, 0, "its page did not open");
});

test("a reloaded Prompter tab gets its open main screen back", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "show", url: "https://a.example/" });
  await chrome.ask({ type: "open-screen" }); // the same tab, after a reload
  assert.equal(chrome.calls.filter(([c]) => c === "windows.create").length, 1, "no second window");
  assert.deepEqual(await chrome.ask({ type: "show", url: "https://a.example/" }), { ok: true, opened: false }, "and its page's tab comes back");
});

// The helper's own waiting page on the main screen (tab 101 of window 100).
const OWN_PAGE = { tab: { id: 101, windowId: 100 }, frameId: 0, url: "chrome-extension://abc/waiting.html", origin: "chrome-extension://abc" };

test("Connect asks on the main screen about each of the script's sites once, never one already answered", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  chrome.granted.add("https://ok.example/*");
  chrome.local.set("blocked", ["https://no.example/*"]);
  assert.deepEqual(await chrome.ask({ type: "sites", sites: ["https://a.example/*"] }), { ok: false, error: "no main screen" });
  assert.equal(chrome.session.has("asking"), false);
  await chrome.ask({ type: "open-screen" });
  chrome.calls.length = 0;
  const answer = await chrome.ask({ type: "sites", sites: ["https://ok.example/*", "https://no.example/*", "https://a.example/*", "https://a.example/*", "<all_urls>", "https://*.example/*", "https://b.example:8080/*", "https://b.example/x*", "javascript:x", 5] });
  assert.deepEqual(answer, { ok: true, allowed: ["https://ok.example/*"], blocked: ["https://no.example/*"], asking: ["https://a.example/*"] }, "only plain sites; never every site or a wildcard");
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://a.example/*", tabIds: [7] }]);
  assert.deepEqual(chrome.calls, [["tabs.update", 101, { active: true }]], "the waiting page comes forward with the question");
  chrome.calls.length = 0;
  assert.deepEqual(await chrome.ask({ type: "sites", sites: ["https://ok.example/*"] }), { ok: true, allowed: ["https://ok.example/*"], blocked: [], asking: [] });
  assert.deepEqual(chrome.calls, [], "nothing to ask: the main screen stays as it is");
  await chrome.ask({ type: "open-screen" }, { tab: { id: 8, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] }, { tab: { id: 8, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" });
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://a.example/*", tabIds: [7, 8] }], "one question, both Prompter tabs hear its answer");
  const many = Array.from({ length: 80 }, (_, i) => `https://s${i}.example/*`);
  assert.equal((await chrome.ask({ type: "sites", sites: many })).asking.length, 50, "at most 50");
});

test("only the main screen's own page answers: Allow lets the spotlight in, Block is remembered, the Prompter tab hears", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*", "https://b.example/*"] });
  assert.equal(await chrome.ask({ type: "answer", site: "https://a.example/*" }), "ignored", "the Prompter page cannot answer for the person");
  assert.equal(await chrome.ask({ type: "answer", site: "https://a.example/*" }, { tab: { id: 5, windowId: 1 }, frameId: 0, url: "https://a.example/", origin: "https://a.example" }), "ignored", "nor a web page");
  chrome.granted.add("https://a.example/*"); // Allow, then the browser's own yes
  assert.deepEqual(await chrome.ask({ type: "answer", site: "https://a.example/*" }, OWN_PAGE), { ok: true });
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://b.example/*", tabIds: [7] }]);
  assert.deepEqual(chrome.sentToTabs.at(-1), [7, { type: "sites" }]);
  assert.deepEqual(chrome.local.get("blocked"), undefined);
  assert.deepEqual(await chrome.ask({ type: "answer", site: "https://b.example/*", block: true }, OWN_PAGE), { ok: true });
  assert.deepEqual(chrome.local.get("blocked"), ["https://b.example/*"], "Block is kept for good");
  assert.equal(chrome.session.has("asking"), false);
  assert.deepEqual(await chrome.ask({ type: "answer", site: "https://c.example/*" }, OWN_PAGE), { ok: false, error: "not asked" });
  assert.deepEqual(await chrome.ask({ type: "sites", sites: ["https://a.example/*", "https://b.example/*"] }), { ok: true, allowed: ["https://a.example/*"], blocked: ["https://b.example/*"], asking: [] }, "the next Connect asks nothing again");
});

test("an Allow the browser's own question refused is no Block: not asked again at once, but at the next Connect or script", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] });
  assert.deepEqual(await chrome.ask({ type: "answer", site: "https://a.example/*", block: false }, OWN_PAGE), { ok: true }, "Allow, then the browser's question closed");
  assert.equal(chrome.local.get("blocked"), undefined, "not kept as Block");
  assert.equal(chrome.session.has("asking"), false);
  assert.deepEqual(await chrome.ask({ type: "sites", sites: ["https://a.example/*"], again: true }), { ok: true, allowed: [], blocked: [], asking: [] }, "the Prompter's ask after the answer does not put it up again");
  assert.equal(chrome.session.has("asking"), false);
  assert.deepEqual(await chrome.ask({ type: "sites", sites: ["https://a.example/*"] }), { ok: true, allowed: [], blocked: [], asking: ["https://a.example/*"] }, "the next Connect or script asks again");
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://a.example/*", tabIds: [7] }]);
  assert.equal(chrome.session.has("later"), false);
});

test("a closed Prompter tab's questions go with it", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] });
  chrome.listeners.tabGone[0](7);
  await flush();
  await flush();
  assert.equal(chrome.session.has("asking"), false);
});

test("a main screen closed by hand takes its Prompter tab's questions with it, never another tab's", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const eight = { tab: { id: 8, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" };
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] });
  await chrome.ask({ type: "open-screen" }, eight);
  await chrome.ask({ type: "sites", sites: ["https://a.example/*", "https://b.example/*"] }, eight);
  const winId = [...chrome.wins.keys()][0]; // tab 7's main screen
  chrome.wins.delete(winId);
  await chrome.listeners.windowGone[0](winId);
  await flush();
  await flush();
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://a.example/*", tabIds: [8] }, { site: "https://b.example/*", tabIds: [8] }], "tab 8's questions stay");
  // The next Connect asks again, on a new main screen.
  await chrome.ask({ type: "open-screen" });
  assert.deepEqual((await chrome.ask({ type: "sites", sites: ["https://a.example/*"] })).asking, ["https://a.example/*"]);
});

test("a take takes only that Prompter tab's questions off the main screen", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const eight = { tab: { id: 8, windowId: 1 }, frameId: 0, origin: "https://prompter.techies.tools" };
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] });
  await chrome.ask({ type: "open-screen" }, eight);
  await chrome.ask({ type: "sites", sites: ["https://a.example/*", "https://b.example/*"] }, eight);
  await chrome.ask({ type: "sites", sites: ["https://c.example/*"] });
  chrome.calls.length = 0;
  assert.deepEqual(await chrome.ask({ type: "sites", withdraw: true, sites: ["https://d.example/*"] }), { ok: true });
  assert.deepEqual(chrome.session.get("asking"), [{ site: "https://a.example/*", tabIds: [8] }, { site: "https://b.example/*", tabIds: [8] }], "another tab's questions stay");
  assert.deepEqual(chrome.calls, [], "nothing comes forward and nothing new is asked");
  assert.deepEqual(await chrome.ask({ type: "sites", withdraw: true }, eight), { ok: true });
  assert.equal(chrome.session.has("asking"), false);
});

test("a take's withdraw still takes the questions off when its turn comes late", async () => {
  const chrome = fakeChrome();
  const now = 1000;
  startHelper(chrome, () => now);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "sites", sites: ["https://a.example/*"] });
  assert.deepEqual(await chrome.ask({ type: "sites", withdraw: true, until: now - 1 }), { ok: true });
  assert.equal(chrome.session.has("asking"), false);
});

test("a spotlight runs only in the main screen's tab for that page, on an allowed site", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  const spot = (fields) => chrome.ask({ type: "spot", url: "https://a.example/", words: "pricing", on: true, ...fields });
  assert.deepEqual(await spot(), { ok: false, error: "no main screen" });
  await chrome.ask({ type: "open-screen" });
  assert.equal(chrome.wins.size, 1);
  await chrome.ask({ type: "show", url: "https://a.example/" });
  const tabId = [...chrome.tabMap.values()].find((t) => t.url === "https://a.example/").id;
  assert.deepEqual(await spot({ url: "https://b.example/" }), { ok: false, error: "missed" }, "its page is not open");
  assert.deepEqual(await spot(), { ok: false, error: "not asked" }, "a site never asked about is not Blocked: the Prompter asks first");
  chrome.local.set("blocked", ["https://a.example/*"]);
  assert.deepEqual(await spot(), { ok: false, error: "blocked" }, "only a site Lex blocked says Blocked");
  chrome.local.delete("blocked");
  assert.equal(chrome.calls.filter(([c]) => c === "scripting").length, 0, "nothing runs on a site not allowed");
  chrome.granted.add("https://a.example/*");
  assert.deepEqual(await spot(), { ok: true });
  assert.deepEqual(chrome.calls.filter(([c]) => c === "scripting"), [["scripting", tabId, ["spot.js"]], ["scripting", tabId, ["pricing", true, null, null]]]);
  const until = Date.now() + 60_000;
  await spot({ until });
  assert.deepEqual(chrome.calls.filter(([c]) => c === "scripting").at(-1), ["scripting", tabId, ["pricing", true, until, null]], "the page checks the deadline again before it zooms");
  chrome.scripting.result = false;
  assert.deepEqual(await spot({ words: "nowhere" }), { ok: false, error: "missed" }, "the words are not on the page");
  chrome.scripting.fail = true;
  assert.deepEqual(await spot(), { ok: false, error: "missed" }, "the tab went to another site while loading");
  chrome.scripting.fail = false;
  chrome.scripting.result = true;
  const calls = chrome.calls.length;
  const tab = chrome.tabMap.get(tabId);
  tab.landed = "https://www.a.example/";
  assert.deepEqual(await spot(), { ok: false, error: "other site" }, "a link that went on to another site says so, not a silent Missed");
  assert.equal(chrome.calls.length, calls, "nothing runs on the other site");
  tab.status = "loading";
  chrome.scripting.fail = true; // the browser refuses a page on a site not allowed
  assert.deepEqual(await spot(), { ok: false, error: "missed" }, "still loading: the Prompter tries again");
  chrome.scripting.fail = false;
  delete tab.status;
  chrome.granted.add("https://www.a.example/*");
  assert.deepEqual(await spot(), { ok: true }, "a site it went on to that was allowed too: the spotlight works there");
  chrome.granted.delete("https://www.a.example/*");
  delete tab.landed;
  for (const words of [5, "x".repeat(201)]) assert.deepEqual(await spot({ words }), { ok: false, error: "bad words" });
  assert.deepEqual(await spot({ until: 1 }), { ok: false, error: "too late" });
  assert.deepEqual(await spot({ on: false, until: 1 }), { ok: true }, "turning it off is never too late");
  assert.deepEqual(chrome.calls.filter(([c]) => c === "scripting").at(-1), ["scripting", tabId, ["pricing", false, 1, null]], "no turn named: the words say which spotlight to turn off");
  await spot({ turn: 7 });
  await spot({ on: false, turn: 7 });
  assert.deepEqual(chrome.calls.filter(([c, , args]) => c === "scripting" && args.length === 4).slice(-2).map(([, , args]) => args), [["pricing", true, null, 7], ["pricing", false, null, 7]], "a spotlight's turn goes to the page with its on and its off");
  assert.equal(chrome.wins.size, 1, "a spotlight never opens a window");
});

// helper/content.js in a stand-in tab: what the page posts, what goes to the background, what it hears back.
function contentTab(sendMessage) {
  const heard = [];
  const posted = [];
  let onMessage;
  let fromHelper;
  const window = {
    addEventListener: (type, fn) => { if (type === "message") onMessage = fn; },
    postMessage: (m, origin) => posted.push([m, origin]),
  };
  const chrome = { runtime: { getManifest: () => ({ version: "1.0.0" }), sendMessage: (m) => { heard.push(m); return sendMessage(m); }, onMessage: { addListener(fn) { fromHelper = fn; } } } };
  const location = { origin: "https://prompter.techies.tools" };
  new Function("window", "chrome", "location", read("helper/content.js"))(window, chrome, location);
  const page = (data, source = window) => onMessage({ source, origin: location.origin, data });
  const helper = (m) => fromHelper(m);
  return { heard, posted, page, helper, window };
}

test("a spotlight on a page that keeps loading does not hold up a switch to another page", async () => {
  const chrome = fakeChrome();
  startHelper(chrome);
  await chrome.ask({ type: "open-screen" });
  await chrome.ask({ type: "show", url: "https://a.example/" });
  chrome.granted.add("https://a.example/*");
  let finish;
  chrome.scripting.loaded = new Promise((done) => { finish = done; });
  const spot = chrome.ask({ type: "spot", url: "https://a.example/", words: "pricing", on: true });
  assert.equal((await chrome.ask({ type: "show", url: "https://b.example/" })).ok, true);
  finish();
  assert.deepEqual(await spot, { ok: true }, "the spotlight still answers once its page is ready");
});

test("the tab's part passes on a spotlight's words and a script's sites, and tells the page when a question was answered", async () => {
  const tab = contentTab(async () => ({ ok: true }));
  tab.posted.length = 0;
  tab.page({ [HELPER_TAG]: "page", type: "spot", id: 1, url: "https://a.example/", words: "pricing", on: true, script: "secret" });
  tab.page({ [HELPER_TAG]: "page", type: "spot", id: 2, url: "https://a.example/", words: 5, on: "yes" });
  tab.page({ [HELPER_TAG]: "page", type: "sites", id: 3, sites: ["https://a.example/*", 5, { x: 1 }], withdraw: "yes", again: "yes" });
  tab.page({ [HELPER_TAG]: "page", type: "sites", id: 4, withdraw: true });
  tab.page({ [HELPER_TAG]: "page", type: "sites", id: 5, sites: [], again: true });
  await flush();
  assert.deepEqual(tab.heard, [
    { type: "spot", url: "https://a.example/", area: undefined, until: undefined, click: false, words: "pricing", on: true },
    { type: "spot", url: "https://a.example/", area: undefined, until: undefined, click: false },
    { type: "sites", url: undefined, area: undefined, until: undefined, click: false, sites: ["https://a.example/*"] },
    { type: "sites", url: undefined, area: undefined, until: undefined, click: false, withdraw: true },
    { type: "sites", url: undefined, area: undefined, until: undefined, click: false, sites: [], again: true },
  ]);
  tab.posted.length = 0;
  tab.helper({ type: "sites" });
  assert.deepEqual(tab.posted, [[{ type: "sites", [HELPER_TAG]: "helper" }, "https://prompter.techies.tools"]]);
});

test("the tab's part passes on a spotlight's turn, a number only", async () => {
  const tab = contentTab(async () => ({ ok: true }));
  tab.page({ [HELPER_TAG]: "page", type: "spot", id: 1, url: "https://a.example/", words: "pricing", on: true, turn: 3 });
  tab.page({ [HELPER_TAG]: "page", type: "spot", id: 2, url: "https://a.example/", words: "pricing", turn: "script" });
  await flush();
  assert.deepEqual(tab.heard.map((m) => m.turn), [3, undefined]);
});

test("the tab's part passes on only the ask, and answers no when the helper has gone", async () => {
  const tab = contentTab(async () => ({ ok: true, opened: true, extra: "kept" }));
  assert.deepEqual(tab.posted.shift(), [{ type: "here", version: "1.0.0", [HELPER_TAG]: "helper" }, "https://prompter.techies.tools"]);
  tab.page({ [HELPER_TAG]: "page", type: "show", id: 3, url: "https://a.example/", area: null, until: 9, script: "secret" });
  await flush();
  assert.deepEqual(tab.heard, [{ type: "show", url: "https://a.example/", area: null, until: 9, click: false }], "never the script or anything else");
  assert.deepEqual(tab.posted.shift()[0], { ok: true, opened: true, extra: "kept", type: "reply", id: 3, [HELPER_TAG]: "helper" });
  tab.page({ [HELPER_TAG]: "page", type: "show", id: 4 }, {}); // another window's message
  assert.equal(tab.heard.length, 1);
  tab.page({ [HELPER_TAG]: "page", type: "show", id: 6, url: "https://a.example/", click: "yes" });
  tab.page({ [HELPER_TAG]: "page", type: "show", id: 7, url: "https://a.example/", click: true });
  await flush();
  assert.deepEqual(tab.heard.slice(1).map((m) => m.click), [false, true], "only true counts as a click");
  const gone = contentTab(() => { throw new Error("Extension context invalidated."); });
  gone.posted.length = 0;
  gone.page({ [HELPER_TAG]: "page", type: "show", id: 5, url: "https://a.example/" });
  assert.deepEqual(gone.posted, [[{ type: "reply", id: 5, ok: false, error: "helper not answering", [HELPER_TAG]: "helper" }, "https://prompter.techies.tools"]], "the helper was reloaded since the tab loaded");
});

test("the built download holds every file of helper/, exactly", () => {
  assert.deepEqual([...HELPER_FILES].sort(), readdirSync(join(root, "helper")).sort(), "every helper file is zipped, and only those");
  const out = join(root, ".scratch/test-dist-helper");
  try {
    const { dir } = build(out);
    const entries = unzip(readFileSync(join(dir, HELPER_ZIP)));
    assert.deepEqual(entries.map(([name]) => name), HELPER_FILES.map((f) => `prompter-helper/${f}`));
    for (const [name, data] of entries) assert.ok(data.equals(readFileSync(join(root, "helper", name.slice("prompter-helper/".length)))), name);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the download holds the extension's files in one folder, as the build zips them", () => {
  assert.deepEqual(HELPER_FILES, ["manifest.json", "background.js", "screen.js", "content.js", "spot.js", "waiting.html", "waiting.js"]);
  const zip = zipStore([["a/one.txt", Buffer.from("hello")], ["a/two.txt", Buffer.from("")]]);
  const entries = unzip(zip);
  assert.deepEqual(entries.map(([n, d]) => [n, d.toString()]), [["a/one.txt", "hello"], ["a/two.txt", ""]]);
  assert.deepEqual(zipStore([["x", Buffer.from("y")]]), zipStore([["x", Buffer.from("y")]]), "the same files give the same bytes");
});

// Reads a zip's entries from its central directory (stored or deflated), checking each CRC.
export function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "a zip's end record");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 0 ? raw : inflateRawSync(raw);
    assert.equal(crc32(data), crc, `${name}'s CRC`);
    out.push([name, data]);
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function crc32(data) {
  let c = ~0;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
