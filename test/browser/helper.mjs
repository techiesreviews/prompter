// TOOLS-491 step 3 (Lex, 2026-11-27: "install a small helper in the recording browser once"): with the
// browser helper (helper/, a Chrome or Edge extension) in the browser, the main screen is the helper's
// window, and each page gets a real tab there. Connect main screen pre-opens every page once and they
// stay open; at its line the Prompter brings the right tab to the front, so a page never loads again (the
// Playground keeps its state), and scrolling back brings the earlier tab back. When a switch fails, the words keep scrolling, nothing pops up, the screen stays
// where it was, and Text only's strip says Missed with its Open button. Without the helper the page
// suite (page.mjs) checks that everything works as before.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { makeLink } from "../../src/core.mjs";
import { startObsStandin } from "../obs-standin.mjs";
import { OBS_PORT, PORT_ARGS } from "../specs-ports.mjs";

const HELPER_DIR = resolve(import.meta.dirname, "../../helper");

export async function run({ browser, base, out }) {
  const checks = [];
  const screenshots = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };
  const shot = async (page, name) => {
    const file = join(out, `helper-${name}.png`);
    await page.screenshot({ path: file });
    screenshots.push(file);
  };
  // Another site (the page is on 127.0.0.1): each page counts its loads, and is never cached, so a page
  // loaded again would show.
  const loads = {};
  const site = createServer((req, res) => {
    if (req.url !== "/favicon.ico") loads[req.url] = (loads[req.url] || 0) + 1;
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" }).end(`<!doctype html><title>${req.url}</title><p>${req.url}</p>`);
  });
  await new Promise((done) => site.listen(0, "localhost", done));
  site.unref();
  const host = `http://localhost:${site.address().port}`;
  const ctx = await browser.browserType().launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1366, height: 900 },
    args: [`--disable-extensions-except=${HELPER_DIR}`, `--load-extension=${HELPER_DIR}`, ...PORT_ARGS],
  });
  try {
    await ctx.addInitScript(() => {
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
      delete window.getScreenDetails; // no window placement ask: the helper opens a plain window
      localStorage.setItem("prompter-text-only", "on");
    });
    const P = ctx.pages()[0] || await ctx.newPage(); // the window the browser opens with
    const errors = [];
    P.on("pageerror", (e) => errors.push(e.message));
    const SCRIPT = `### **INTRO · 00:00**\n\n- Plain: ${host}/plain\n\nHello there.\nA plain page first.\n\n### **1 · PLAY · 01:00**\n\n- Play: ${host}/play\n\nThe playground.\nIt keeps its state.\n\n### **2 · AGAIN · 02:00**\n\n- Plain again: ${host}/plain\n\nThe first page again.\nShown twice.\n\n### **3 · EXTRA · 03:00**\n\n- Extra: ${host}/extra\n\nOne more page.\nThe last one.\n`;
    await P.goto(await makeLink(SCRIPT, "lex", base));
    await P.locator(".section").first().waitFor();
    await P.waitForFunction(() => document.querySelector(".screen").dataset.helper === "yes", null, { timeout: 5000 });
    const scrollTo = (i) => P.evaluate((n) => {
      const el = document.querySelectorAll(".section")[n];
      window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
    }, i);
    const dock = async (sel) => {
      await P.mouse.move(683, 870);
      await P.locator('.dock[data-tucked="false"], .dock:not([data-tucked])').waitFor();
      await P.waitForTimeout(300);
      return P.locator(`.dock ${sel}`);
    };
    // What the status line reads out (screen readers only), in order.
    await P.evaluate(() => {
      window.__said = [];
      const el = document.querySelector(".status");
      new MutationObserver(() => { if (el.textContent) window.__said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    const opening = () => P.evaluate(() => window.__said.filter((s) => /^Opening \d+ pages?…$|^All \d+ open\.$|^The page is open\.$|did not open\.$/.test(s)));
    const connectNow = async () => {
      await (await dock("#screen-btn")).click();
      await P.locator("#screen-pop .screen").click();
      await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "true", null, { timeout: 15000 });
      await P.keyboard.press("Escape");
    };
    // The run is over: every page open, or the ones that did not open said.
    const preopened = () => P.waitForFunction(() => window.__said.some((s) => /^All \d+ open\.$|^The page is open\.$|did not open\.$/.test(s)), null, { timeout: 20000 });

    // Connect main screen pre-opens (TOOLS-491 step 5): the helper's main screen (its waiting page), then
    // each page in a tab of its own, by itself. Only Connect opens the window: the run's steps ask with
    // click false (a window closed meanwhile stays closed).
    await P.evaluate(() => {
      const real = window.postMessage;
      window.__runClicks = [];
      window.postMessage = (m, target) => { if (m?.type === "show") window.__runClicks.push(m.click); real(m, target); };
    });
    const clicked = Date.now();
    await connectNow();
    await preopened();
    const tookMs = Date.now() - clicked;
    console.log(`  pre-open timing (helper path, 3 pages): ${tookMs} ms from Connect to "All 3 open."`);
    assert.ok(tookMs < 6000, `the pages open without waiting a few seconds on each (before TOOLS-540 about 9.9 s for three): ${tookMs} ms`);
    const runClicks = await P.evaluate(() => window.__runClicks);
    assert.ok(runClicks.length >= 3 && runClicks.every((c) => c === false), `the run's pages never open a window: ${runClicks}`);
    assert.deepEqual(await opening(), ["Opening 3 pages…", "All 3 open."], "one short line while they open, one when all are open");
    assert.equal(await P.locator("#screen-btn").getAttribute("data-state"), "on");
    const screenTabs = () => ctx.pages().filter((p) => p !== P);
    const urls = screenTabs().map((p) => p.url().replace(host, "")).sort();
    assert.equal(urls.length, 4, `the waiting page and three tabs: ${urls}`);
    assert.deepEqual(urls.slice(0, 3), ["/extra", "/plain", "/play"]);
    assert.match(urls[3], /^chrome-extension:\/\/[a-z]+\/waiting\.html$/);
    assert.deepEqual(loads, { "/plain": 1, "/play": 1, "/extra": 1 }, "each page loaded once");
    // The tab in front of the main screen's window, as the helper sees it (a headless browser calls every
    // tab visible). The helper has no right to read tabs' addresses: its own note of which tab holds which
    // page names them.
    const worker = ctx.serviceWorkers().find((w) => w.url().endsWith("/background.js"));
    const front = () => worker.evaluate(async () => {
      const screens = Object.values(await chrome.storage.session.get(null));
      const tabs = await Promise.all(screens.map(async ({ windowId, waitTabId, tabs }) => {
        const [active] = await chrome.tabs.query({ active: true, windowId });
        return active.id === waitTabId ? "waiting.html" : Object.keys(tabs).find((url) => tabs[url] === active.id) || `tab ${active.id}`;
      }));
      return tabs;
    }).then((urls) => urls.map((u) => u.replace(host, "")));
    const waiting = screenTabs().find((p) => p.url().endsWith("/waiting.html"));
    assert.equal(await waiting.locator("body > p:not([hidden])").last().textContent(), "Main screen. Pages open here, each in a tab of its own.");
    assert.ok(await waiting.locator(".ask").isHidden(), "no site question: no spotlight in this script");
    await shot(waiting, "waiting-page");
    ok("Connect main screen opens the helper's main screen and pre-opens each page once, in a tab of its own; they stay open (each loaded once)");

    // At its line the Prompter brings the right tab to the front; nothing loads again.
    const shows = async (path, label) => {
      const deadline = Date.now() + 5000;
      let now = [];
      while (Date.now() < deadline) {
        now = await front();
        if (now.length === 1 && now[0] === path) return;
        await P.waitForTimeout(100);
      }
      assert.fail(`${label}: ${path} should be in front, found ${JSON.stringify(now)}`);
    };
    await scrollTo(1);
    await P.mouse.wheel(0, 0);
    await shows("/play", "at Play's line");
    await scrollTo(2);
    await shows("/plain", "at Plain again's line");
    await scrollTo(3);
    await shows("/extra", "at Extra's line");
    ok("at each line the right tab comes to the front");
    await scrollTo(1);
    await shows("/play", "scrolled back to Play");
    await scrollTo(0);
    await shows("/plain", "scrolled back to the top");
    assert.deepEqual(loads, { "/plain": 1, "/play": 1, "/extra": 1 }, "no page loaded again (the Playground keeps its state)");
    ok("scrolling back brings the earlier tab back; no page loads again");

    // A switch that gets no answer in time (the helper's answer held back past HELPER_ASK_MS, then let
    // through): the words keep scrolling, nothing pops up, the strip says Missed with Open, and the
    // screen stays where it was, also once the late ask reaches the helper.
    await P.evaluate(() => {
      const real = window.postMessage.bind(window);
      window.__shows = [];
      window.postMessage = (m, target) => {
        if (m?.type !== "show") return real(m, target);
        window.__shows.push(m.url);
        if (window.__holdShows) setTimeout(() => real(m, target), 5600);
        else real(m, target);
      };
      window.__holdShows = true;
    });
    await scrollTo(1);
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "missed", null, { timeout: 8000 });
    assert.equal(await P.locator(".alert:not([hidden])").count(), 0, "nothing pops up");
    assert.equal(await P.locator(".next-up .redo").textContent(), "Open");
    await shot(P, "missed");
    await P.waitForTimeout(1500); // the held ask reaches the helper now, too late
    assert.deepEqual(await front(), ["/plain"], "the screen stays where it was");
    await P.evaluate(() => { window.__holdShows = false; });
    await P.locator(".next-up .redo").click();
    await shows("/play", "its Open button");
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "done", null, { timeout: 3000 });
    // Connected, the popover says only Main screen and Connected: no Open again (TOOLS-552), and no Show pages (TOOLS-556).
    await (await dock("#screen-btn")).click();
    assert.deepEqual([await P.locator("#screen-s").textContent(), await P.locator("#screen-pop .screen").isVisible(), await P.locator('#screen-pop [data-action="toggle-pages"]').count(), await P.locator("#screen-close").isVisible()], ["Connected", false, 0, false], "connected: no button (no Close with the helper)");
    await P.keyboard.press("Escape");
    ok("a switch that fails: the screen stays (also when the late ask arrives), nothing pops up, the strip says Missed and its Open button shows the page; the popover still says Connected, with no button");
    // After a missed switch the main screen's page is not taken for granted: scrolled back, the page
    // before is sent again.
    await P.evaluate(() => { window.__holdShows = true; });
    await scrollTo(2);
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "missed", null, { timeout: 8000 });
    await P.evaluate(() => { window.__holdShows = false; window.__shows = []; });
    await scrollTo(1);
    // The main screen still shows it (the late ask was skipped), so the ask itself is what shows.
    await P.waitForFunction(() => window.__shows.length > 0, null, { timeout: 3000 }).catch(() => {});
    assert.deepEqual(await P.evaluate(() => window.__shows), [`${host}/play`], "the page before is asked for again");
    await shows("/play", "scrolled back after a missed switch");
    assert.deepEqual(loads, { "/plain": 1, "/play": 1, "/extra": 1 }, "still no page loaded again");
    ok("after a missed switch, scrolling back sends the earlier page again");

    // The main screen closed by hand: the button says Connect again, and a page that comes by itself is Missed.
    await Promise.all(screenTabs().map((p) => p.close()));
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });
    await scrollTo(3);
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "missed", null, { timeout: 5000 });
    assert.equal(screenTabs().length, 0, "nothing opens by itself");
    ok("the helper's window closed by hand: Connect main screen again, and pages say Missed until connected");

    // Connect again with two screens allowed: the helper's window fills the other screen, and the keys
    // stay with the Prompter.
    // The browser here has one display (headless), so the stand-in second screen lies inside it: a window
    // placed off every display is refused. A headless browser neither keeps those bounds nor a window's
    // full screen reliably, so the checks are the calls the helper made to the browser.
    const second = { availLeft: 40, availTop: 30, availWidth: 1200, availHeight: 700, isPrimary: false };
    await P.evaluate((other) => {
      const here = { availLeft: 0, availTop: 0, availWidth: 1366, availHeight: 900, isPrimary: true };
      window.getScreenDetails = () => Promise.resolve({ screens: [here, other], currentScreen: here });
    }, second);
    await worker.evaluate(() => {
      const { create, update } = chrome.windows;
      self.__calls = [];
      chrome.windows.create = (opts) => { self.__calls.push(["create", opts]); return create.call(chrome.windows, opts); };
      chrome.windows.update = (id, opts) => { self.__calls.push(["update", id, opts]); return update.call(chrome.windows, id, opts); };
    });
    const prompterWindow = await worker.evaluate(async () => (await chrome.windows.getAll()).map((w) => w.id));
    await P.evaluate(() => { window.__said.length = 0; });
    // Open pressed from the keyboard: once the helper answers, Open goes and the keys stay in the
    // popover's status words, not the page body (TOOLS-552).
    await (await dock("#screen-btn")).click();
    await P.locator("#screen-pop .screen").focus();
    await P.keyboard.press("Enter");
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "true", null, { timeout: 15000 });
    assert.deepEqual(await P.evaluate(() => [document.activeElement.id, document.querySelector(".screen").hidden]), ["screen-s", true], "Open from the keyboard with the helper: the keys stay in the popover");
    await P.keyboard.press("Escape");
    const [calls, screenWindow] = await worker.evaluate(async () => {
      const [screen] = Object.values(await chrome.storage.session.get(null));
      return [self.__calls, screen.windowId];
    });
    assert.equal(prompterWindow.length, 1, "only the Prompter's window before Connect");
    const [[, asked], ...updates] = calls;
    assert.deepEqual([asked.left, asked.top, asked.width, asked.height, asked.focused], [second.availLeft, second.availTop, second.availWidth, second.availHeight, false], "opened on the other screen, filling it, without taking the keys");
    assert.deepEqual(updates, [["update", screenWindow, { state: "fullscreen" }], ["update", prompterWindow[0], { focused: true }]], "full screen there, then the keys go back to the Prompter's window");
    assert.equal(await P.evaluate(() => document.hasFocus()), true, "the Prompter keeps the keys");
    await preopened();
    assert.equal((await opening())[0], "Opening 3 pages…", "its tabs closed with it: connected again, every page pre-opens again");
    ok("connected again with two screens: full screen on the other one, the Prompter keeps the keys, and every page pre-opens again");

    // Closed by hand again: a page that comes by itself is Missed, and its Open button (a click, through
    // the content script) opens the main screen again with that page.
    await Promise.all(screenTabs().map((p) => p.close()));
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });
    await scrollTo(2);
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "missed", null, { timeout: 5000 });
    assert.equal(screenTabs().length, 0, "nothing opens by itself");
    await P.locator(".next-up .redo").click();
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "true", null, { timeout: 8000 });
    await shows("/plain", "the Open button after the window was closed"); // one main screen, that page in front
    await P.waitForFunction(() => document.querySelector(".next-up li")?.dataset.state === "done", null, { timeout: 3000 });
    ok("after the window was closed by hand, a click on Missed's Open button opens the main screen again with that page");

    // Closed by hand again, then connected while the helper never answers about one page: that page is
    // named with why on the main screen's control, without the helper's link (it is here). The first
    // Retry gets the helper tab's own "helper not answering" reply, named the same; the next one opens it.
    await Promise.all(screenTabs().map((p) => p.close()));
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });
    await P.evaluate((url) => {
      const real = window.postMessage;
      let asks = 0;
      window.postMessage = (m, target) => {
        if (m?.type === "show" && m.url === url && asks < 2) {
          asks++;
          if (asks === 2) real({ "techies-prompter-helper": "helper", type: "reply", id: m.id, ok: false, error: "helper not answering" }, location.origin);
          return;
        }
        real(m, target);
      };
      window.__said.length = 0;
    }, `${host}/extra`);
    await connectNow();
    await preopened();
    assert.deepEqual(await opening(), ["Opening 3 pages…", "1 of 3 pages did not open."], "only what failed is said");
    assert.equal(await P.locator("#screen-btn").getAttribute("data-state"), "warn");
    await (await dock("#screen-btn")).click();
    assert.deepEqual(await P.locator("#page-fails .row b").allTextContents(), ["Extra"], "the page the helper did not answer about");
    assert.deepEqual(await P.locator("#page-fails .row .s").allTextContents(), ["The helper did not answer"]);
    assert.equal(await P.locator("#screen-pop a.helper-link:visible").count(), 0, "no helper link: the helper is here");
    await P.evaluate(() => { window.__said.length = 0; });
    await P.locator('#page-fails [data-action="retry-pages"]').click();
    await preopened();
    assert.deepEqual(await opening(), ["Opening 1 page…", "The page did not open."], "the helper tab's own failed reply");
    assert.deepEqual(await P.locator("#page-fails .row .s").allTextContents(), ["The helper did not answer"], "\"helper not answering\" reads the same");
    await P.evaluate(() => { window.__said.length = 0; });
    await P.locator('#page-fails [data-action="retry-pages"]').click();
    await preopened();
    assert.deepEqual(await opening(), ["Opening 1 page…", "The page is open."], "Retry opens it through the helper");
    await P.keyboard.press("Escape");
    ok("a page the helper does not answer about, or whose helper tab says it is not answering: named with why on the main screen's control (no helper link, it is here), and Retry opens it");

    // Closed by hand again, for the next check.
    await Promise.all(screenTabs().map((p) => p.close()));
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });

    // A Connect the helper does not answer: the button still says Connect, nothing pops up, no window.
    await P.evaluate(() => {
      const real = window.postMessage;
      window.__dropped = 0;
      window.postMessage = (m, target) => { if (m?.type === "open-screen") window.__dropped++; else real(m, target); };
    });
    await (await dock("#screen-btn")).click();
    await P.locator("#screen-pop .screen").click();
    await P.waitForTimeout(6000);
    assert.equal(await P.evaluate(() => window.__dropped), 1, "the click asked the helper to open its window");
    assert.equal(await P.locator("#screen-pop .screen").getAttribute("data-on"), "false", "still Connect main screen");
    assert.equal(await P.locator(".alert:not([hidden])").count(), 0, "nothing pops up");
    assert.equal(screenTabs().length, 0, "no window");
    ok("a Connect the helper does not answer leaves the button at Connect, with nothing popping up");
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await ctx.close();
    site.close();
  }
  await spotChecks({ browser, base, out, ok, shot });
  return { checks, screenshots };
}

// TOOLS-491 step 5 (Lex, 2026-12-03: "spotlight en zoom seems like the best way, make sure that the
// whole highlight is visible"; "once per site, and only for that script's sites"): on Connect the main
// screen asks about the script's sites, one at a time; at a spotlight's lines the page on the main
// screen zooms in on its words and dims the rest, and goes back after them. A headless browser cannot
// answer the browser's own question after Allow, so this copy of the helper is given localhost up front
// (a site allowed before); 127.0.0.2 is a site still to ask about, and Block keeps it out.
async function spotChecks({ browser, base, out, ok, shot }) {
  const dir = join(out, "helper-spot-copy");
  cpSync(HELPER_DIR, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ ...manifest, host_permissions: ["http://localhost/*"] }));
  const filler = Array.from({ length: 30 }, (_, i) => `<p>Line ${i} of the page, nothing to see.</p>`).join("");
  const site = createServer((req, res) => {
    const body = req.url === "/price" ? `${filler}<h2>Plans</h2><p>See the pricing table below.</p>${filler}` : `<p>${req.url}</p>`;
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" }).end(`<!doctype html><title>${req.url}</title>${body}`);
  });
  await new Promise((done) => site.listen(0, done)); // every address, so 127.0.0.2 reaches it too
  site.unref();
  const { port } = site.address();
  const host = `http://localhost:${port}`;
  const other = `http://127.0.0.2:${port}`;
  const ctx = await browser.browserType().launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 1366, height: 900 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, ...PORT_ARGS],
  });
  try {
    await ctx.addInitScript(() => {
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
      delete window.getScreenDetails;
    });
    const P = ctx.pages()[0] || await ctx.newPage();
    const errors = [];
    P.on("pageerror", (e) => errors.push(e.message));
    await P.clock.install(); // time runs as usual; the 60 s wait for a site question is skipped below
    const SCRIPT = `### **INTRO · 00:00**\n\n- Plain: ${host}/plain\n\nHello there.\nA plain page first.\n\n### **1 · PRICE · 01:00**\n\n- Price: ${host}/price\n\n[Spotlight: the pricing table]\n\nThe pricing table is right here.\nIt costs a little.\n\n### **2 · OTHER · 02:00**\n\n- Other: ${other}/other\n\n[Spotlight: other words]\n\nAnother site now.\nIts own words.\n`;
    await P.goto(await makeLink(SCRIPT, "lex", base));
    await P.locator(".section").first().waitFor();
    await P.waitForFunction(() => document.querySelector(".screen").dataset.helper === "yes", null, { timeout: 5000 });
    assert.equal(await P.locator(".note.spot").count(), 2, "each spotlight shows in its reminder");
    assert.match(await P.locator(".note.spot").first().textContent(), /Spotlight: the pricing table/);
    ok("a [Spotlight: …] reminder shows on its line, with its icon and words");

    await P.evaluate(() => {
      window.__said = [];
      const el = document.querySelector(".status");
      new MutationObserver(() => { if (el.textContent) window.__said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
      const real = window.postMessage;
      window.__asks = [];
      window.postMessage = (m, target) => { if (m?.type === "spot" || m?.type === "sites" || m?.type === "show") window.__asks.push({ ...m }); real(m, target); };
    });
    const toLine = (text) => P.evaluate((t) => {
      const el = [...document.querySelectorAll(".script [data-k]")].find((e) => e.textContent.includes(t));
      window.scrollTo(0, scrollY + el.getBoundingClientRect().top - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
    }, text);
    // Connect with the reading line already inside a spotlight's lines: the site question and the pre-open
    // run come first, and the spotlight still goes once they are done (it does not use up its tries).
    await toLine("The pricing table is right here.");
    await P.mouse.wheel(0, 0);
    await P.mouse.move(683, 870);
    await P.locator('.dock[data-tucked="false"], .dock:not([data-tucked])').waitFor();
    await P.waitForTimeout(300); // the bar's slide-up ends before its button is clicked
    await P.locator(".dock #screen-btn").click();
    await P.locator("#screen-pop .screen").click();
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "true", null, { timeout: 15000 });
    await P.keyboard.press("Escape");
    const sitesAsks = await P.evaluate(() => window.__asks.filter((m) => m.type === "sites").map((m) => m.sites));
    assert.deepEqual(sitesAsks, [["http://localhost/*", "http://127.0.0.2/*"]], "only the sites of the pages around a spotlight, never the Prompter's own");
    const waiting = () => ctx.pages().find((p) => p.url().endsWith("/waiting.html"));
    await P.waitForFunction(() => window.__said.includes("Answer the site question on the main screen."), null, { timeout: 5000 });
    const card = waiting().locator(".ask");
    await card.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await card.locator(".host").textContent(), "127.0.0.2", "asks only about the site not yet allowed");
    await shot(waiting(), "site-question");
    await P.waitForTimeout(800); // a check that nothing happens: the pages get time to (wrongly) start
    assert.ok(!(await P.evaluate(() => window.__said)).some((s) => /^Opening \d+ pages?…$/.test(s)), "the pages wait while the question is up");
    await card.locator('[data-a="block"]').click();
    await card.waitFor({ state: "hidden", timeout: 5000 });
    await P.waitForFunction(() => window.__said.some((s) => /^All \d+ open\.$|^The page is open\.$/.test(s)), null, { timeout: 20000 });
    ok("Connect asks on the main screen about the script's sites not yet allowed, one at a time; the pages open once it is answered");
    await P.waitForFunction(() => window.__asks.some((m) => m.type === "spot" && m.on === true), null, { timeout: 8000 });
    await P.waitForFunction(() => document.querySelector('[data-spot="0"] .spot-state')?.textContent === "", null, { timeout: 5000 });
    ok("a spotlight at the reading line during Connect goes once the question and the pre-open run are done, not Missed");

    // At the spotlight's lines: the main screen's page zooms in on the words, the rest dimmed.
    const price = () => ctx.pages().find((p) => p.url() === `${host}/price`);
    const zoom = () => price().evaluate(() => {
      const box = document.querySelector("techies-spot");
      return { transform: document.documentElement.style.transform, dim: box ? getComputedStyle(box).opacity : "" };
    });
    await toLine("The pricing table is right here.");
    await P.mouse.wheel(0, 0);
    await P.waitForFunction(() => window.__asks.some((m) => m.type === "spot" && m.on === true), null, { timeout: 8000 });
    await price().waitForFunction(() => /scale\((?!1\))/.test(document.documentElement.style.transform), null, { timeout: 5000 });
    await P.waitForTimeout(1200); // the zoom's 900 ms move ends before it is measured
    const lit = await zoom();
    assert.match(lit.transform, /scale\(/, "zoomed in");
    assert.equal(lit.dim, "1", "the rest dimmed");
    const room = await price().evaluate(() => {
      const r = document.querySelector("techies-spot").getBoundingClientRect();
      return { left: r.left, top: r.top, right: innerWidth - r.right, bottom: innerHeight - r.bottom };
    });
    assert.ok(Object.values(room).every((v) => v > 0), `the whole highlight in view, with room on every side: ${JSON.stringify(room)}`);
    const spotAsk = await P.evaluate(() => window.__asks.find((m) => m.type === "spot" && m.on === true));
    assert.deepEqual([spotAsk.url, spotAsk.words], [`${host}/price`, "the pricing table"], "the section's page and the words, nothing else of the script");
    assert.equal(typeof spotAsk.turn, "number", "each spotlight's on says which turn it is");
    await shot(price(), "spotlight-on");
    assert.equal(await P.locator('[data-spot="0"] .spot-state').textContent(), "", "nothing to say while it works");
    ok("at a spotlight's lines the page on the main screen zooms in on its words, whole and with room around them, and dims the rest");

    // Past its lines (the next section): back to the page; the blocked site's spotlight says so on its line.
    await toLine("Another site now.");
    await P.mouse.wheel(0, 0);
    await price().waitForFunction(() => !document.documentElement.style.transform, null, { timeout: 5000 });
    await P.waitForFunction(() => document.querySelector('[data-spot="1"] .spot-state')?.textContent === "Blocked", null, { timeout: 8000 });
    assert.equal(await P.locator(".alert:not([hidden])").count(), 0, "nothing pops up");
    // Screen readers hear it once, through the status line.
    await P.waitForFunction(() => window.__said.includes("Spotlight blocked: other words"), null, { timeout: 5000 });
    const turns = await P.evaluate(() => window.__asks.filter((m) => m.type === "spot" && m.words === "the pricing table").map((m) => [m.on, m.turn]));
    assert.deepEqual(turns.at(-1), [false, turns.findLast(([on]) => on)[1]], "its off names the same turn as its on");
    assert.equal(typeof turns.at(-1)[1], "number");
    ok("after its lines the page goes back; a spotlight on a blocked site says Blocked on its line and the status line reads it out, nothing pops up");

    // Text only hides the reminders, but the spotlight still runs on the main screen.
    const showAs = (v) => P.evaluate((value) => {
      const i = document.querySelector(`input[name="show"][value="${value}"]`);
      i.checked = true;
      i.dispatchEvent(new Event("change", { bubbles: true }));
    }, v);
    const spotsOn = () => P.evaluate(() => window.__asks.filter((m) => m.type === "spot" && m.on === true).length);
    await showAs("text");
    await P.waitForFunction(() => document.documentElement.dataset.textOnly === "on");
    const spotsBefore = await spotsOn();
    await toLine("The pricing table is right here.");
    await P.mouse.wheel(0, 0);
    await P.waitForFunction((n) => window.__asks.filter((m) => m.type === "spot" && m.on === true).length > n, spotsBefore, { timeout: 8000 });
    await price().waitForFunction(() => /scale\((?!1\))/.test(document.documentElement.style.transform), null, { timeout: 5000 });
    await showAs("all");
    ok("in Text only the spotlight still zooms in on the main screen's page");

    // Another script opened while the main screen is connected: its new site is asked about too, and
    // its first page waits behind the question.
    const third = `http://127.0.0.3:${port}`;
    const sitesCount = () => P.evaluate(() => window.__asks.filter((m) => m.type === "sites").length);
    const shows = (url) => P.evaluate((u) => window.__asks.filter((m) => m.type === "show" && m.url === u).length, url);
    const paste = async (text) => {
      await P.mouse.move(683, 870);
      await P.locator(".dock .open-btn").click();
      await P.locator('#open-menu [data-action="paste"]').click();
      await P.locator("#paste-text").fill(text);
      await P.locator('[data-action="open-paste"]').click();
    };
    await paste(`### **1 · HERE · 00:00**\n\n- Here: ${host}/held\n\nA new script.\nIts first page.\n\n### **2 · NEW · 01:00**\n\n- New: ${third}/new\n\n[Spotlight: new words]\n\nWith its own site.\nAnd its words.\n`);
    await P.waitForFunction((s) => window.__asks.some((m) => m.type === "sites" && m.sites.includes(s)), `${third.replace(/:\d+$/, "")}/*`, { timeout: 5000 });
    await card.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await card.locator(".host").textContent(), "127.0.0.3", "the new script's site");
    await P.waitForTimeout(1000); // a check that nothing happens: the first page gets time to (wrongly) show
    assert.equal(await shows(`${host}/held`), 0, "the first page waits while the question is up");
    ok("a script opened while the main screen is connected asks about its own new sites too; its first page waits");

    // Nobody answers: after 60 s the page comes anyway. At the unanswered site's spotlight the line says
    // Missed; the question is not asked again over the page (the next Connect or script asks again).
    const asked = await sitesCount();
    // This jumps every timer on the Prompter page, not only the 60 s wait (OBS, CamFrame, helper asks).
    await P.clock.fastForward(61_000);
    await P.waitForFunction((u) => window.__asks.some((m) => m.type === "show" && m.url === u), `${host}/held`, { timeout: 8000 });
    await toLine("With its own site.");
    await P.mouse.wheel(0, 0);
    await P.waitForFunction(() => document.querySelector('[data-spot="0"] .spot-state')?.textContent === "Missed", null, { timeout: 8000 });
    await P.waitForTimeout(800); // a check that nothing happens: a second question gets time to (wrongly) come
    assert.equal(await sitesCount(), asked, "no second question over the page while reading");
    ok("an unanswered question lets the page through after 60 s; its spotlight says Missed and the question waits for the next Connect or script");

    // The late answer still counts: Block now on the waiting page, the reading line's page comes back over
    // it, and the spotlight's line says Blocked.
    const newShows = await shows(`${third}/new`);
    await waiting().bringToFront();
    await card.locator('[data-a="block"]').click();
    await card.waitFor({ state: "hidden", timeout: 5000 });
    await P.bringToFront();
    await P.waitForFunction(([u, n]) => window.__asks.filter((m) => m.type === "show" && m.url === u).length > n, [`${third}/new`, newShows], { timeout: 5000 });
    await P.waitForFunction(() => document.querySelector('[data-spot="0"] .spot-state')?.textContent === "Blocked", null, { timeout: 8000 });
    ok("an answer after the 60 s brings the page back and still updates the spotlight's line");

    // While OBS records a take, a newly opened script's sites are not asked about.
    const obs = await startObsStandin({ port: OBS_PORT });
    try {
      // OBS's switch sits in the OBS popover, opened from the dot beside the record light (TOOLS-499).
      await P.locator(".obs-dot").click();
      await P.locator("#obs-pop .obs").click();
      await P.waitForFunction(() => document.querySelector("#obs-pop .obs").dataset.state === "on", null, { timeout: 8000 });
      await P.evaluate(() => { document.querySelectorAll(".pop:popover-open").forEach((pop) => pop.hidePopover()); document.activeElement?.blur(); });
      // A question already up when the take starts makes way at once for the reading line's page, and
      // leaves the waiting page (the next Connect or script asks again).
      const fifth = `http://127.0.0.5:${port}`;
      await paste(`### **1 · UP · 00:00**\n\n- Up: ${fifth}/up\n\nFirst line here.\n\n[Spotlight: up words]\n\nUp words here.\nAnd more.\n`);
      await card.waitFor({ state: "visible", timeout: 5000 });
      assert.equal(await card.locator(".host").textContent(), "127.0.0.5", "the question is up");
      assert.equal(await shows(`${fifth}/up`), 0, "its page waits behind the question");
      await P.bringToFront();
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state === "recording", null, { timeout: 8000 });
      await P.waitForFunction((u) => window.__asks.some((m) => m.type === "show" && m.url === u), `${fifth}/up`, { timeout: 3000 });
      await card.waitFor({ state: "hidden", timeout: 3000 });
      await toLine("Up words here.");
      await P.mouse.wheel(0, 0);
      await P.waitForFunction(() => document.querySelector('[data-spot="0"] .spot-state')?.textContent === "Missed", null, { timeout: 8000 });
      ok("a question already up when a take starts makes way for the reading line's page and leaves the main screen");

      const fourth = `http://127.0.0.4:${port}`;
      await paste(`### **1 · TAKE · 00:00**\n\n- Take: ${fourth}/take\n\n[Spotlight: take words]\n\nDuring a take.\nNo question.\n`);
      await P.locator(".section").first().waitFor();
      await P.waitForTimeout(1200); // a check that nothing happens: the site question gets time to (wrongly) come
      assert.ok(!(await P.evaluate((s) => window.__asks.some((m) => m.type === "sites" && m.sites?.includes(s)), `${fourth.replace(/:\d+$/, "")}/*`)), "no site question during a take");
      assert.equal(await card.isVisible(), false, "the main screen shows no question");
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state !== "recording", null, { timeout: 8000 });
      ok("while OBS records a take, a newly opened script asks no site question");

      // A take that starts with the question up and no page due yet: the question leaves the main screen.
      const sixth = `http://127.0.0.6:${port}`;
      await paste(`### **1 · LATER · 00:00**\n\nFirst spoken line.\nSecond spoken line.\n\n- Later: ${sixth}/later\n\n[Spotlight: later words]\n\nLater words here.\n`);
      await card.waitFor({ state: "visible", timeout: 5000 });
      assert.equal(await card.locator(".host").textContent(), "127.0.0.6", "the question is up");
      assert.equal(await shows(`${sixth}/later`), 0, "no page is due yet");
      await P.bringToFront();
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state === "recording", null, { timeout: 8000 });
      await card.waitFor({ state: "hidden", timeout: 3000 });
      assert.equal(await shows(`${sixth}/later`), 0, "still no page before its line");
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state !== "recording", null, { timeout: 8000 });
      ok("a take that starts with the question up and no page due takes the question off the main screen");

      // The main screen closed by hand: a take still withdraws this tab's questions (a question kept by
      // the helper must never come up over a recording on the next main screen).
      for (const p of ctx.pages()) if (p !== P) await p.close();
      await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });
      const withdraws = () => P.evaluate(() => window.__asks.filter((m) => m.type === "sites" && m.withdraw === true).length);
      const before = await withdraws();
      await P.bringToFront();
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state === "recording", null, { timeout: 8000 });
      await P.waitForFunction((n) => window.__asks.filter((m) => m.type === "sites" && m.withdraw === true).length > n, before, { timeout: 3000 });
      await P.keyboard.press("r");
      await P.waitForFunction(() => document.querySelector(".rec-light").dataset.state !== "recording", null, { timeout: 8000 });
      ok("with the main screen closed by hand, a take still takes this tab's site questions off");
    } finally {
      await obs.stop();
    }
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await ctx.close();
    site.close();
  }
  await spotPageChecks({ browser, ok });
}

// helper/spot.js on a plain page (no helper needed): words deep inside one tall block still end up whole in
// view; turning off another spotlight's words leaves this one on; off puts the page's own root styles back;
// with reduced motion the zoom does not move.
async function spotPageChecks({ browser, ok }) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const lines = (n, w) => Array.from({ length: n }, (_, i) => `${w} ${i}<br>`).join("");
    const html = `<!doctype html><html style="color: rgb(1, 2, 3); transform-origin: 1px 2px;"><body style="margin:0"><div>${lines(40, "Filler line")}The deep words are here.<br>${lines(400, "More filler")}</div></body></html>`;
    await page.setContent(html);
    const own = await page.evaluate(() => document.documentElement.style.cssText);
    await page.addScriptTag({ path: join(HELPER_DIR, "spot.js") });
    await page.evaluate(() => window.scrollTo(0, 5000));
    assert.equal(await page.evaluate(() => techiesSpot.spot("the deep words", true)), true);
    await page.waitForTimeout(1200); // the zoom's 900 ms move ends before it is measured
    const room = await page.evaluate(() => {
      const r = document.querySelector("techies-spot").getBoundingClientRect();
      return { left: r.left, top: r.top, right: innerWidth - r.right, bottom: innerHeight - r.bottom };
    });
    assert.ok(Object.values(room).every((v) => v > 0), `words deep in one tall block: whole in view, with room: ${JSON.stringify(room)}`);
    ok("words deep inside one tall block of the page still end up whole in view, with room on every side");

    await page.evaluate(() => techiesSpot.spot("other words", false));
    await page.waitForTimeout(1000); // a check that nothing happens: the wrong off gets longer than the 900 ms move
    assert.match(await page.evaluate(() => document.documentElement.style.transform), /scale\((?!1\))/, "a late off for other words leaves this spotlight on");
    await page.evaluate(() => techiesSpot.spot("the deep words", false));
    await page.waitForFunction(() => !document.querySelector("techies-spot"), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => document.documentElement.style.cssText), own, "the page's own root styles are back");
    ok("an off for other words leaves the spotlight on; its own off puts the page's root styles back as they were");

    // Two spotlights in a row with the same words: the first one's off, come late, leaves the second on.
    await page.evaluate(() => {
      techiesSpot.spot("the deep words", true, null, 1);
      techiesSpot.spot("the deep words", true, null, 2);
      techiesSpot.spot("the deep words", false, null, 1);
    });
    await page.waitForTimeout(1000); // as above: longer than the 900 ms move
    assert.match(await page.evaluate(() => document.documentElement.style.transform), /scale\((?!1\))/, "a late off of an earlier spotlight with the same words leaves the later one on");
    await page.evaluate(() => techiesSpot.spot("the deep words", false, null, 2));
    await page.waitForFunction(() => !document.querySelector("techies-spot"), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => document.documentElement.style.cssText), own);
    ok("two spotlights with the same words: the first one's late off leaves the second on; its own off turns it off");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => techiesSpot.spot("the deep words", true));
    const still = await page.evaluate(() => ({ transition: document.documentElement.style.transition, transform: document.documentElement.style.transform }));
    assert.equal(still.transition, "none", "no moving zoom with reduced motion");
    assert.match(still.transform, /scale\((?!1\))/, "zoomed at once");
    ok("with reduced motion the zoom is there at once, without moving");

    // Parts the page pins to the screen (a header at the top, a cookie bar at the bottom, one already moved with
    // `translate`) stay where they were on the screen while the zoom is on, zoomed with the rest like a camera,
    // instead of jumping to the top of the page and out of sight; off puts their own styles back.
    const pinned = await ctx.newPage();
    pinned.on("pageerror", (e) => errors.push(e.message));
    await pinned.emulateMedia({ reducedMotion: "reduce" });
    await pinned.setContent(`<!doctype html><html><body style="margin:0">
      <header id="top" style="position:fixed;top:0;left:0;right:0;height:60px;background:#ccc">Site header</header>
      <div id="bar" style="position:fixed;bottom:0;left:0;width:50%;height:40px;background:#eee;translate:10px -5px">We use cookies</div>
      <div>${lines(60, "Filler line")}The pinned words are here.<br>${lines(200, "More filler")}</div></body></html>`);
    await pinned.addScriptTag({ path: join(HELPER_DIR, "spot.js") });
    await pinned.evaluate(() => window.scrollTo(0, 800));
    const pins = () => pinned.evaluate(() => ["top", "bar"].map((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, x: r.left, y: r.top, w: r.width, h: r.height, style: document.getElementById(id).style.cssText };
    }));
    const before = await pins();
    assert.equal(await pinned.evaluate(() => techiesSpot.spot("the pinned words", true)), true);
    const zoom = await pinned.evaluate(() => document.documentElement.style.transform);
    const [, tx, ty, z] = zoom.match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([\d.e]+)\)/).map(Number);
    const during = await pins();
    for (const [i, b] of before.entries()) {
      const d = during[i];
      const want = { x: tx + z * b.x, y: ty + z * b.y, w: z * b.w, h: z * b.h };
      assert.ok(["x", "y", "w", "h"].every((k) => Math.abs(d[k] - want[k]) < 1), `${b.id} stays where it was on the screen, zoomed: ${JSON.stringify({ before: b, during: d, want })}`);
    }
    await pinned.evaluate(() => techiesSpot.spot("the pinned words", false));
    await pinned.waitForFunction(() => !document.querySelector("techies-spot"), null, { timeout: 3000 });
    assert.deepEqual((await pins()).map((p) => p.style), before.map((p) => p.style), "the pinned parts' own styles are back");
    await pinned.close();
    ok("parts the page pins to the screen stay in place under the zoom, zoomed with the page, and get their own styles back");

    // The same with parts the site animates (`transition` on `translate`, as Tailwind's `transition` class does) and
    // one whose own `translate` is a calc(): moving on to other words while the spotlight is on never moves them
    // twice, they never slide in or out, and off puts them back where they were.
    const moving = await ctx.newPage();
    moving.on("pageerror", (e) => errors.push(e.message));
    await moving.emulateMedia({ reducedMotion: "reduce" });
    await moving.setContent(`<!doctype html><html><body style="margin:0">
      <header id="top" style="position:fixed;top:0;left:0;right:0;height:60px;background:#ccc;transition:translate 300ms linear">Site header</header>
      <div id="chat" style="position:fixed;bottom:20px;left:50%;width:120px;height:40px;background:#eee;translate:calc(-50% + 8px) 0px;transition:all 300ms linear">Chat</div>
      <div>${lines(60, "Filler line")}The first words are here.<br>${lines(40, "More filler")}The second words are here.<br>${lines(200, "Last filler")}</div></body></html>`);
    await moving.addScriptTag({ path: join(HELPER_DIR, "spot.js") });
    await moving.evaluate(() => window.scrollTo(0, 800));
    const parts = () => moving.evaluate(() => ["top", "chat"].map((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, x: r.left, y: r.top, w: r.width, h: r.height, style: document.getElementById(id).style.cssText };
    }));
    const first = await parts();
    const zoomed = async (what) => {
      const [, tx, ty, z] = (await moving.evaluate(() => document.documentElement.style.transform))
        .match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([\d.e]+)\)/).map(Number);
      const check = async (when) => {
        for (const [i, b] of first.entries()) {
          const d = (await parts())[i];
          const want = { x: tx + z * b.x, y: ty + z * b.y, w: z * b.w, h: z * b.h };
          assert.ok(["x", "y", "w", "h"].every((k) => Math.abs(d[k] - want[k]) < 1), `${b.id} stays where it was on the screen, zoomed, ${what} ${when}: ${JSON.stringify({ before: b, during: d, want })}`);
        }
      };
      await check("at once");
      await moving.waitForTimeout(400); // fixed on purpose: proves nothing slid over the site's 300ms transition, so there is no change to wait for
      await check("after the site's transition");
    };
    assert.equal(await moving.evaluate(() => techiesSpot.spot("the first words", true)), true);
    await zoomed("on the first words");
    assert.equal(await moving.evaluate(() => techiesSpot.spot("the second words", true)), true);
    await zoomed("after moving on to the second words");
    // The page grows while the zoom is on (an image or a list loading below): the chat bubble, held by its
    // bottom, stays where it was, and so does the header.
    await moving.evaluate(() => new Promise((done) => {
      document.body.insertAdjacentHTML("beforeend", '<div style="height:500px"></div>');
      requestAnimationFrame(() => requestAnimationFrame(done));
    }));
    await zoomed("after the page grew");
    await moving.evaluate(() => techiesSpot.spot("the second words", false));
    await moving.waitForFunction(() => !document.querySelector("techies-spot"), null, { timeout: 3000 });
    for (const when of ["at once", "after the site's transition"]) {
      const back = await parts();
      for (const [i, b] of first.entries()) {
        assert.ok(["x", "y", "w", "h"].every((k) => Math.abs(back[i][k] - b[k]) < 1), `${b.id} is back where it was ${when}: ${JSON.stringify({ before: b, after: back[i] })}`);
        assert.equal(back[i].style, b.style, `${b.id} has its own style back`);
      }
      await moving.waitForTimeout(400); // fixed on purpose: proves nothing slid back over the site's 300ms transition, so there is no change to wait for
    }
    await moving.close();
    ok("pinned parts the site animates, or moves with a calc(), are moved once, never slide, and come back to their place");

    // A fresh page with `body`, the spotlight turned on `W`: true when it was shown, and whether its box sits on #real.
    const W = "Our pricing starts at nine dollars";
    const sr = "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0";
    const spotOn = async (body) => {
      const p = await ctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.setContent(`<!doctype html><html><body style="margin:0">${body}</body></html>`);
      await p.addScriptTag({ path: join(HELPER_DIR, "spot.js") });
      const shown = await p.evaluate((w) => techiesSpot.spot(w, true), W);
      const at = await p.evaluate(() => {
        const b = document.querySelector("techies-spot")?.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(document.getElementById("real").firstChild);
        const r = range.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        return { inside: !!b && x > b.left && x < b.right && y > b.top && y < b.bottom, box: b && [b.left, b.top, b.width, b.height], real: [r.left, r.top, r.width, r.height] };
      });
      await p.close();
      return { shown, ...at };
    };

    // Copies of the words a reader never sees come first: screen-reader only, hidden, see-through and inside a
    // box of no height. The spotlight goes to the one copy on screen.
    let got = await spotOn(`<span style="${sr}">${W}</span><p style="visibility:hidden">${W}</p><p style="opacity:0">${W}</p><div style="height:0;overflow:hidden"><p>${W}</p></div>${lines(20, "Filler line")}<p id="real" style="margin-left:400px">${W}</p>${lines(40, "More filler")}`);
    assert.ok(got.shown && got.inside, `the spotlight is on the copy on screen: ${JSON.stringify(got)}`);
    ok("copies of the words a reader never sees (screen-reader only, hidden, see-through, no height) are skipped");

    // Words a reader does see are still found: the only copy fades in when scrolled to (see-through until then),
    // the only copy on screen is aria-hidden (a screen-reader copy sits next to it), and the page behind an open
    // dialog is inert.
    got = await spotOn(`${lines(120, "Filler line")}<p id="real" style="opacity:0">${W}</p>${lines(40, "More filler")}`);
    assert.ok(got.shown && got.inside, `the only copy, see-through until scrolled to, is found: ${JSON.stringify(got)}`);
    got = await spotOn(`<span style="${sr}">${W}</span><p id="real" aria-hidden="true" style="margin-left:400px">${W}</p>`);
    assert.ok(got.shown && got.inside, `the aria-hidden copy on screen is found: ${JSON.stringify(got)}`);
    got = await spotOn(`<main inert><p id="real">${W}</p></main><dialog open>We use cookies</dialog>`);
    assert.ok(got.shown && got.inside, `words behind an open dialog are found: ${JSON.stringify(got)}`);
    ok("words a reader does see are still found: the only copy is see-through until scrolled to, aria-hidden, or behind a dialog");

    // A closed slide-out menu (aria-hidden, pushed off screen) comes first in the page: the copy on screen wins.
    got = await spotOn(`<nav aria-hidden="true" style="position:fixed;top:0;left:0;transform:translateX(-110%)"><p>${W}</p></nav><p id="real">${W}</p>`);
    assert.ok(got.shown && got.inside, `the copy on screen wins over a closed menu: ${JSON.stringify(got)}`);
    ok("a closed slide-out menu that holds the same words does not win over the copy on screen");
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await ctx.close();
  }
}
