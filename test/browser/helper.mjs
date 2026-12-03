// TOOLS-491 step 3 (Lex, 2026-11-27: "install a small helper in the recording browser once"): with the
// browser helper (helper/, a Chrome or Edge extension) in the browser, the main screen is the helper's
// window, and each page gets a real tab there. Connect main screen pre-opens every page once and they
// stay open; at its line the Prompter brings the right tab to the front, so a page never loads again (the
// Playground keeps its state), and scrolling back brings the earlier tab back. When a switch fails, the words keep scrolling, nothing pops up, the screen stays
// where it was, and Text only's strip says Missed with its Open button. Without the helper the page
// suite (page.mjs) checks that everything works as before.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { makeLink } from "../../src/core.mjs";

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
    args: [`--disable-extensions-except=${HELPER_DIR}`, `--load-extension=${HELPER_DIR}`],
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
    await P.waitForFunction(() => document.querySelector(".screen").title.includes("browser helper"), null, { timeout: 5000 });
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
    const opening = () => P.evaluate(() => window.__said.filter((s) => /^Opening pages|^All pages opened/.test(s)));
    const connectNow = async () => {
      await (await dock(".settings-btn")).click();
      await P.locator("#settings .screen").click();
      await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "true", null, { timeout: 15000 });
      await P.keyboard.press("Escape");
    };
    const preopened = () => P.waitForFunction(() => window.__said.includes("All pages opened."), null, { timeout: 20000 });

    // Connect main screen pre-opens (TOOLS-491 step 5): the helper's main screen (its waiting page), then
    // each page in a tab of its own, by itself. Only Connect opens the window: the run's steps ask with
    // click false (a window closed meanwhile stays closed).
    await P.evaluate(() => {
      const real = window.postMessage;
      window.__runClicks = [];
      window.postMessage = (m, target) => { if (m?.type === "show") window.__runClicks.push(m.click); real(m, target); };
    });
    await connectNow();
    await preopened();
    const runClicks = await P.evaluate(() => window.__runClicks);
    assert.ok(runClicks.length >= 3 && runClicks.every((c) => c === false), `the run's pages never open a window: ${runClicks}`);
    assert.deepEqual(await opening(), ["Opening pages · 1 of 3: Plain", "Opening pages · 2 of 3: Play", "Opening pages · 3 of 3: Extra", "All pages opened."]);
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
    assert.equal(await waiting.locator("p:not([hidden])").last().textContent(), "Main screen. Pages open here, each in a tab of its own.");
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
    await P.evaluate(() => { window.__said.length = 0; });
    await connectNow();
    await P.waitForTimeout(600);
    assert.deepEqual(await opening(), [], "shown again, it is ready: Reconnect opens nothing again");
    ok("a switch that fails: the screen stays (also when the late ask arrives), nothing pops up, the strip says Missed and its Open button shows the page");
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
    // The page that missed its switch counts as not open: Reconnect while connected pre-opens it once
    // more (its tab is still there, so it comes to the front without loading again), then the page at
    // the reading line goes back.
    await P.evaluate(() => { window.__said.length = 0; });
    await connectNow();
    await preopened();
    const again = await opening();
    assert.ok(again.length === 2 && /^Opening pages · 1 of 1: Plain/.test(again[0]), `Reconnect tries the page that didn’t open once more: ${again}`);
    await shows("/play", "after the run, the page at the reading line");
    assert.deepEqual(loads, { "/plain": 1, "/play": 1, "/extra": 1 }, "still no page loaded again");
    ok("a page that missed its switch: Reconnect pre-opens it once more, then the page at the reading line comes back");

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
    await connectNow();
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
    assert.equal((await opening())[0], "Opening pages · 1 of 3: Plain", "its tabs closed with it: connected again, every page pre-opens again");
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

    // Closed by hand again, for the next check.
    await Promise.all(screenTabs().map((p) => p.close()));
    await P.waitForFunction(() => document.querySelector(".screen").dataset.on === "false", null, { timeout: 5000 });

    // A Connect the helper does not answer: the button still says Connect, nothing pops up, no window.
    await P.evaluate(() => {
      const real = window.postMessage;
      window.__dropped = 0;
      window.postMessage = (m, target) => { if (m?.type === "open-screen") window.__dropped++; else real(m, target); };
    });
    await (await dock(".settings-btn")).click();
    await P.locator("#settings .screen").click();
    await P.waitForTimeout(6000);
    assert.equal(await P.evaluate(() => window.__dropped), 1, "the click asked the helper to open its window");
    assert.equal(await P.locator("#settings .screen").getAttribute("data-on"), "false", "still Connect main screen");
    assert.equal(await P.locator(".alert:not([hidden])").count(), 0, "nothing pops up");
    assert.equal(screenTabs().length, 0, "no window");
    ok("a Connect the helper does not answer leaves the button at Connect, with nothing popping up");
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await ctx.close();
    site.close();
  }
  return { checks, screenshots };
}
