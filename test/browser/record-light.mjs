// The record light (TOOLS-467): the Prompter starts and stops a take in OBS, named after the scene
// at the reading line, and shows it is recording. A stand-in OBS (test/obs-standin.mjs) answers on
// OBS's own port, 127.0.0.1:4455, with and without a password; never a real OBS. The password here
// is made up for the test.
import assert from "node:assert/strict";
import { join } from "node:path";
import { startObsStandin } from "../obs-standin.mjs";
import { OBS_PORT } from "../specs-ports.mjs";
import { transitionsDone } from "../waits.mjs";
import { SCREEN_STUB, SPEECH_STUB } from "./page.mjs";

const FILL = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of this part.`).join("\n");
const SCRIPT = `### **INTRO · 00:00**

${FILL}

### **1 · FIRST PART · 01:00**

${FILL}

### **2 · SECOND PART · 02:00**

${FILL}

### **3 · LAST PART · 03:00**

${FILL}
`;
const MADE_UP = "made-up-test-secret";
const DESKTOP = { viewport: { width: 1366, height: 900 } };
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SIDEWAYS = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }; // a phone held sideways
const LAPTOP = { viewport: { width: 1280, height: 800 } };

// The suite runs as two parts that `kit specs` can run side by side (all of it, in order, without `part`).
export const parts = ["main", "more"];

export async function run({ browser, base, mode, out, part }) {
  const on = (name) => !part || part === name;
  const checks = [];
  const screenshots = [];
  const errors = [];
  const ok = (name) => checks.push(name);
  const shot = async (page, name, clip) => {
    await transitionsDone(page);
    const file = join(out, `${name}.png`);
    await page.screenshot({ path: file, ...(clip ? { clip } : {}) });
    screenshots.push(file);
  };
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(`record-light pageerror: ${e.message}`));
    page.on("console", (m) => {
      // OBS closed or quit: the browser logs the refused connection, as expected while "not found"
      // (on OBS's own port or, for the address box, on another one on this computer). The same for CamFrame's
      // address where a test turns CamFrame on and no CamFrame runs.
      if (m.type() === "error" && !/ws:\/\/127\.0\.0\.1:\d+|127\.0\.0\.1:47833|\/api\//.test(m.text() + (m.location()?.url || ""))) errors.push(`record-light console: ${m.text()}`);
    });
  };
  const open = async (page, script = SCRIPT) => {
    await page.goto(base);
    await page.locator('.empty [data-action="paste"]').click();
    await page.locator("#paste-text").fill(script);
    await page.locator('[data-action="open-paste"]').click();
    await page.locator(".section").first().waitFor();
  };
  // OBS's switch, its address and password boxes sit in the OBS popover, opened from the dot beside the record light (TOOLS-499, TOOLS-541).
  const obsPop = async (page) => {
    if (!(await page.locator("#obs-pop:popover-open").count())) await page.locator(".obs-dot").click();
    await page.locator("#obs-pop:popover-open").waitFor();
  };
  const closePops = (page) => page.evaluate(() => { document.querySelectorAll(".pop:popover-open").forEach((pop) => pop.hidePopover()); document.activeElement?.blur(); });
  const toSection = (page, i) => page.evaluate((n) => {
    const el = document.querySelectorAll(".section")[n];
    window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
  }, i);
  const light = (page) => page.evaluate(() => {
    const l = document.querySelector(".rec-light");
    const star = document.querySelector(".rec-star");
    const shown = (el) => !!el && getComputedStyle(el).display !== "none" && !el.closest("[hidden]");
    return {
      shown: shown(l),
      state: l.dataset.state,
      tag: shown(l.querySelector(".rec-tag")) ? l.querySelector(".rec-tag").textContent : null,
      time: shown(l.querySelector(".rec-time")) ? l.querySelector(".rec-time").textContent : null,
      label: l.getAttribute("aria-label"),
      star: shown(star) ? star.textContent.trim() : null,
    };
  });
  // OBS's side (the stand-in, in this process) catches up a moment after the page's.
  const obsUntil = async (fn, what, timeout = 3000) => {
    for (const end = Date.now() + timeout; !fn();) {
      assert.ok(Date.now() < end, what);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout });
  const tagIs = (page, text, timeout) => until(page, (t) => document.querySelector(".rec-light .rec-tag").textContent === t, text, timeout);
  // The person's agent, linked to this tab as Wait for MCP does it (the copied message carries the
  // agent's token, as in the page suite). Returns how the agent calls the Prompter's /mcp.
  const linkAgent = async (page) => {
    await page.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; });
    const { width, height } = page.viewportSize();
    await page.mouse.move(width / 2, height - 30);
    await page.locator(".dock .open-btn").click();
    await page.locator("#open-menu .mcp-action").click();
    await until(page, () => window.__copied.length === 1);
    const token = (await page.evaluate(() => window.__copied[0])).match(/Bearer (tp1-[\w-]+)/)?.[1];
    assert.ok(token, "the copied message carries the agent's token");
    let id = 1;
    const agent = async (method, params) => {
      let res;
      // The suite's many agents share one address, so /mcp's rate limit may answer 429: wait as it says, as the page suite does.
      for (let tries = 0; ; tries++) {
        res = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) });
        if (res.status !== 429 || tries === 3) break;
        await new Promise((done) => setTimeout(done, (Number(res.headers.get("retry-after")) || 5) * 1000 + 200));
      }
      assert.equal(res.status, 200, `${method} is answered`);
      return (await res.json()).result;
    };
    await agent("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1" } });
    await until(page, () => document.querySelector(".open-btn").dataset.dot === "on");
    await page.evaluate(() => { document.querySelector("#open-menu").hidePopover(); document.activeElement?.blur(); });
    return agent;
  };
  const scrolls = async (page) => {
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => window.scrollY);
    // Back to where it was (a wheel click back would snap to the line before, in the section before).
    await page.waitForTimeout(300);
    await page.evaluate((y) => window.scrollTo(0, y), before);
    await page.waitForTimeout(100);
    return after > before;
  };

  let obs;
  if (on("main")) {
  obs = await startObsStandin({ port: OBS_PORT });
  const ctx = await browser.newContext(DESKTOP);
  const page = await ctx.newPage();
  watch(page);
  try {
    await open(page);
    assert.equal((await light(page)).shown, false, "off by default: no light");
    await page.waitForTimeout(400);
    assert.equal(obs.connections, 0, "off by default: the page does not even look for OBS");

    // Turned on in the OBS popover (from the dot by the light): its switch, and a password box under it.
    await obsPop(page);
    const obsBtn = page.locator("#obs-pop .obs");
    assert.equal(await obsBtn.getAttribute("aria-pressed"), "false");
    assert.equal(await page.locator("#obs-pop .obs-pass").isVisible(), false, "no password box while the link is off");
    assert.equal(await page.locator("#obs-pop .obs-addr").isVisible(), false, "no address box while the link is off");
    assert.equal(await page.locator("#obs-pop .camframe").count(), 0, "CamFrame is not in OBS's popover: it is in the folder settings (TOOLS-541)");
    assert.equal(await page.locator("#obs-pop").getAttribute("aria-label"), "OBS");
    await obsBtn.click();
    await until(page, () => document.querySelector("#obs-pop .obs").dataset.state === "on");
    assert.equal(await obsBtn.getAttribute("aria-label"), "OBS link: connected");
    assert.equal(await page.locator("#obs-pop .obs-pass").isVisible(), true);
    assert.equal(await page.locator("#obs-pop .obs-addr").isVisible(), true, "the address box shows with the link on");
    assert.equal(await page.locator("#obs-address").inputValue(), "", "empty: OBS on this computer, as before");
    assert.equal(await page.locator("#obs-address").getAttribute("placeholder"), "127.0.0.1:4455");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".obs-password"), "::placeholder").color), await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--muted)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }), "the password hint is the muted text colour (AA on its box)");
    await shot(page, "record-obs-pop-desktop", await page.locator("#obs-pop").boundingBox());
    await closePops(page);
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs")), "on", "remembered on this device");

    // Idle: a dim dot with the scene and take at the reading line.
    await toSection(page, 2);
    await tagIs(page, "S2 · T1");
    let l = await light(page);
    assert.deepEqual([l.shown, l.state, l.time, l.star, l.label], [true, "idle", null, null, "Record scene 2, take 1"]);
    const look = await page.evaluate(() => [".rec-light", ".rec-star"].map((sel) => {
      const cs = getComputedStyle(document.querySelector(sel));
      return [cs.borderTopWidth, cs.borderLeftWidth, cs.boxShadow];
    }));
    for (const [top, left, shadow] of look) assert.ok(top === "0px" && left === "0px" && !/inset/.test(shadow), "no border, ring or edge band on the light");
    const box = await page.locator(".rec").boundingBox();
    assert.ok(box.y < 40, "at the top of the window");
    await shot(page, "record-light-idle-desktop");
    ok("off by default (no light, OBS not even looked for); turned on in the OBS popover (the OBS switch says connected, the password box shows); idle the light shows the scene and take at the reading line (S2 · T1), with no border");

    // R starts a take: OBS records it under the scene's folder and the take's name.
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "OBS records");
    // TOOLS-499: a script with no title and no file name records under its first part's name, never `scenes`.
    assert.match(obs.record.path, /\\first-part\\02-second-part\\scene-02-second-part-take-01\.mkv$/, "under the script's first part, the scene's folder and the take's name");
    l = await light(page);
    assert.deepEqual([l.tag, l.star, l.label], [null, null, "Recording scene 2, take 1. Stop"], "the scene and take make way for the timer");
    await page.waitForTimeout(1200);
    l = await light(page);
    assert.match(l.time, /^00:0[1-2]$/, "the timer runs");
    const dot = await page.locator(".rec-dot").evaluate((el) => [getComputedStyle(el).boxShadow, getComputedStyle(el).animationName]);
    assert.ok(dot[0] !== "none" && dot[1] === "pulse", "the dot is lit, with a glow, and pulses");
    assert.equal(await page.locator("#obs-pop .obs").getAttribute("data-recording"), "true");
    await shot(page, "record-light-recording-desktop");
    // OBS's own file name goes back once the take has started.
    assert.equal(obs.record.format, "%CCYY-%MM-%DD %hh-%mm-%ss", "OBS's own file name is back");
    assert.equal(await scrolls(page), true, "scrolling works while recording");

    // R again stops it; the take is counted and carries the star.
    await page.keyboard.press("R");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    await obsUntil(() => !obs.record.active, "OBS stopped");
    l = await light(page);
    assert.deepEqual([l.tag, l.star, l.label], ["S2 · T1", "★", "Record scene 2, take 2"]);
    await shot(page, "record-light-after-take-desktop");
    ok("R starts a take: OBS records it as first-part/02-second-part/scene-02-second-part-take-01, OBS's own file name goes back once it started; the light's dot is lit and the timer runs; scrolling still works; R again stops it, and the take shows with its star (S2 · T1 ★)");

    // A click records take 2; the next scene (→) stops it first.
    await page.locator(".rec-light").click();
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "OBS records take 2");
    assert.match(obs.record.path, /scene-02-second-part-take-02\.mkv$/);
    assert.notEqual(await page.evaluate(() => document.activeElement?.className), "rec-light", "a click lets go of focus, so Space still means auto-scroll");
    await page.keyboard.press("ArrowRight");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    await obsUntil(() => !obs.record.active, "the next scene stops the take first");
    await tagIs(page, "S3 · T1");
    await page.keyboard.press("ArrowLeft");
    await tagIs(page, "S2 · T2");
    assert.equal((await light(page)).star, "★", "the newest take carries the star");

    // The rail: a thin grip at the left edge opens into the scenes and their takes.
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    const rail = await page.evaluate(() => [...document.querySelectorAll(".rail-scene")].map((s) => [s.querySelector(".rail-go").textContent, s.querySelectorAll(".rail-take").length, s.querySelector(".rail-go").getAttribute("aria-current")]));
    assert.deepEqual(rail, [["INTRO", 0, "false"], ["S1", 0, "false"], ["S2", 2, "true"], ["S3", 0, "false"]]);
    await shot(page, "record-rail-open-desktop", { x: 0, y: 300, width: 300, height: 300 });
    await page.locator('.rail-take[data-take="1"]').click();
    await tagIs(page, "S2 · T1");
    assert.equal((await light(page)).star, "☆", "take 1 is not the best now");
    await page.locator(".rec-light").hover(); // the star shows while the light is hovered
    await page.locator(".rec-star").click();
    assert.equal((await light(page)).star, "★", "the star makes take 1 the best");
    assert.equal(await page.locator('.rail-take[data-take="1"]').getAttribute("data-best"), "true");
    const book = JSON.parse(await page.evaluate(() => localStorage.getItem("prompter-takes")));
    const scenes = Object.values(book.videos)[0].scenes;
    const { chose, ...stored } = scenes["first-part/02-second-part"];
    assert.deepEqual(stored, { takes: [1, 2], best: 1 }, "the takes and the best one are kept on this device");
    assert.ok(chose > 0, "the time the star was picked is kept, so the folder's favourite on disk follows it");
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10); // closed once the pointer left it (a click lets go of focus)
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    // The open rail scrolls itself only while there is more of it to scroll. Here all its scenes fit, so a
    // wheel turn over it is the script's: snap to the line glides the next line onto the reading line, where
    // the browser would have passed the turn on to the page as plain pixels, between two lines.
    const railY = await page.evaluate(() => window.scrollY);
    assert.equal(await page.evaluate(() => { const r = document.querySelector(".rec-rail"); return r.scrollHeight > r.clientHeight; }), false, "all the scenes fit in the open rail");
    await page.mouse.move(30, 450);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(900);
    const railLanded = await page.evaluate(() => {
      const y = document.querySelector(".reading-line").getBoundingClientRect().top;
      return [window.scrollY, [...document.querySelectorAll(".script [data-k]")].some((el) => Math.abs(el.getBoundingClientRect().top - y) <= 2)];
    });
    assert.ok(railLanded[0] > railY, "a wheel turn over a rail with nothing to scroll moves the script on");
    assert.equal(railLanded[1], true, `a wheel turn over a rail with nothing to scroll lands a line on the reading line (moved ${railLanded[0] - railY} px)`);
    await page.locator(".rail-go", { hasText: "S1" }).click();
    await tagIs(page, "S1 · T1");
    ok("a click records take 2; → stops it before moving on; the newest take carries the star; the rail opens at the left edge with each scene and a dot per take, the current scene marked; a dot picks a take, the star makes it the best (kept on this device), a scene button goes there; a wheel turn over an open rail with nothing to scroll snaps the script to the next line");

    // OBS quits: the light says so in plain words, and the page keeps scrolling.
    await page.mouse.move(683, 450);
    await obs.stop();
    await tagIs(page, "OBS not found", 9000);
    l = await light(page);
    assert.deepEqual([l.state, l.star, l.label], ["trouble", null, "OBS not found. Try again"]);
    assert.match(await page.locator(".rec-light").getAttribute("title"), /Tools, WebSocket Server Settings/, "the hover title says how to turn on OBS's WebSocket server");
    assert.equal(await scrolls(page), true, "scrolling works with OBS gone");
    await page.keyboard.press(" ");
    const y0 = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(700);
    assert.ok(await page.evaluate((y) => window.scrollY > y, y0), "auto-scroll runs with OBS gone");
    await page.keyboard.press(" ");
    await shot(page, "record-light-not-found-desktop");
    // The best take can still be chosen while OBS is gone: the take book is on this device.
    await page.keyboard.press("ArrowRight");
    await tagIs(page, "OBS not found");
    await until(page, () => document.querySelector(".rec-star").textContent.trim() === "★" && !document.querySelector(".rec-star").hidden);
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.locator('.rail-take[data-take="2"]').click();
    await tagIs(page, "OBS not found");
    assert.equal((await light(page)).star, "☆");
    await page.locator(".rec-light").hover(); // the star shows while the light is hovered
    await page.locator(".rec-star").click();
    assert.equal((await light(page)).star, "★");
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem("prompter-takes")));
    const { takes: keptTakes, best: keptBest } = Object.values(kept.videos)[0].scenes["first-part/02-second-part"];
    assert.deepEqual({ takes: keptTakes, best: keptBest }, { takes: [1, 2], best: 2 }, "the star click is kept with OBS gone");
    await page.mouse.move(683, 450);
    await page.keyboard.press("ArrowLeft");
    ok("OBS gone: after a short Reconnecting the light says \"OBS not found\" (its title says how to turn on OBS's WebSocket server), and scrolling and auto-scroll go on; the star still shows and a click on it is kept, so the best take can be chosen");

    // OBS with a password: the light asks for it, a click opens the OBS popover at the box.
    obs = await startObsStandin({ port: OBS_PORT, password: MADE_UP });
    await page.locator(".rec-light").click(); // try again now
    await tagIs(page, "OBS password needed", 8000);
    await shot(page, "record-light-password-desktop");
    await page.locator(".rec-light").click();
    await page.locator("#obs-pop:popover-open").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.className), "obs-password", "the click opens the OBS popover at the password box");
    await page.locator(".obs-password").fill("made-up-wrong-value");
    await page.keyboard.press("Tab");
    await closePops(page);
    await tagIs(page, "OBS password wrong");
    assert.equal(await scrolls(page), true, "scrolling works with a wrong password");
    await shot(page, "record-light-wrong-password-desktop");
    await obsPop(page);
    await page.locator(".obs-password").fill(MADE_UP);
    await page.keyboard.press("Tab");
    await closePops(page);
    await until(page, () => document.querySelector("#obs-pop .obs").dataset.state === "on");
    await tagIs(page, "S1 · T1");
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs-password")), MADE_UP, "kept on this device only");
    // Typing an R in the password box is a letter of the password, never a take.
    await obsPop(page);
    const startsTyped = obs.requests("StartRecord").length;
    await page.locator(".obs-password").focus();
    await page.keyboard.type("r");
    await page.waitForTimeout(300);
    assert.equal(obs.requests("StartRecord").length, startsTyped, "an R typed in the password box starts no take");
    assert.equal(await page.evaluate(() => document.querySelector(".rec-light").dataset.state), "idle");
    await page.keyboard.press("Backspace");
    await closePops(page);
    ok("OBS with a password: the light says \"OBS password needed\", a click opens the OBS popover at the password box; a wrong one says \"OBS password wrong\" and scrolling goes on; the right one connects");

    // Dropped mid-take: the light reconnects by itself and finds OBS still recording.
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "OBS records before the drop");
    obs.drop();
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording" && document.querySelector("#obs-pop .obs").dataset.state === "on", null, 8000);
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    await obsUntil(() => !obs.record.active, "R stops it after the reconnect");
    ok("a dropped connection mid-take reconnects by itself, the light still shows the recording, and R stops it");

    // Space on the light reached by keyboard presses it (a take), never auto-scroll.
    await tagIs(page, "S1 · T1");
    await page.locator(".rec-light").focus();
    const ring = await page.evaluate(() => { const el = document.querySelector(".rec-light"); return [el.matches(":focus-visible"), getComputedStyle(el).outlineStyle]; });
    assert.deepEqual(ring, [true, "none"], "focus shows as a fill, never a ring");
    for (const sel of [".rec-star", ".rail-go", ".rail-take"]) {
      await page.locator(sel).first().focus();
      const r = await page.evaluate((q) => { const el = document.activeElement; return [el.matches(q), el.matches(":focus-visible"), getComputedStyle(el).outlineStyle]; }, sel);
      assert.deepEqual(r, [true, true, "none"], `${sel}: focus shows as a fill, never a ring`);
    }
    await page.locator(".rec-light").focus();
    const y1 = await page.evaluate(() => window.scrollY);
    await page.keyboard.press(" ");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "Space on the light records");
    assert.match(obs.record.path, /scene-01-first-part-take-02\.mkv$/);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.scrollY), y1, "auto-scroll did not start");
    await page.keyboard.press(" ");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    await obsUntil(() => !obs.record.active, "Space on the light stops it");
    ok("a click on the light lets go of focus (Space still means auto-scroll); Space on the light reached by keyboard starts and stops a take, and auto-scroll stays off");

    // → while OBS is still starting the take: it stops as soon as it has started, never left running.
    obs.answer = (type) => (type === "StartRecord" ? { delay: 400 } : null);
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === 3, "the start is on its way");
    await page.keyboard.press("ArrowRight");
    await tagIs(page, "S2 · T2"); // the take picked on the rail
    await obsUntil(() => obs.requests("StopRecord").length === 3, "OBS is told to stop once the take has started", 4000);
    await obsUntil(() => !obs.record.active, "nothing left recording");
    obs.answer = null;
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    await page.keyboard.press("ArrowLeft");
    await tagIs(page, "S1 · T3", 4000);
    ok("→ while OBS is still starting a take stops it as soon as it has started (nothing left recording), and that take is counted (S1 · T3)");

    // R twice in a row while OBS is slow to start: the take stops once started, and the last word read out is the stop.
    await page.evaluate(() => {
      window.said = [];
      const el = document.querySelector(".status");
      new MutationObserver(() => { if (el.textContent) window.said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    const starts = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await page.keyboard.press("r");
    await until(page, () => window.said.at(-1) === "Take called off.");
    assert.equal(obs.requests("StartRecord").length, starts, "called off before OBS was asked to record");
    obs.answer = (type) => (type === "StartRecord" ? { delay: 300 } : null);
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === starts + 1, "the start is on its way");
    await page.keyboard.press("r");
    assert.deepEqual(await page.evaluate(() => [document.querySelector(".rec-light").dataset.state, document.querySelector(".rec-tag").textContent]), ["stopping-early", "Stopping…"], "R says Stopping at once, with no timer, before OBS answers");
    await obsUntil(() => obs.requests("StopRecord").length === 4, "stopped once it started", 4000);
    await obsUntil(() => !obs.record.active, "nothing left recording");
    obs.answer = null;
    await until(page, () => window.said.at(-1) === "Stopped scene 1, take 4.");
    assert.ok(!(await page.evaluate(() => window.said.includes("Recording scene 1, take 4."))), "never \"Recording\" for a take stopped while it started");
    ok("R twice at once calls the take off before OBS records (read out as called off); R twice while OBS is slow to start: the take stops once started, and the stop is what is read out");

    // OBS slow to finish the file: the light shows the take until OBS says it stopped; R meanwhile records the next.
    obs.stopLag = 2500;
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss", "take 5 records");
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StopRecord").length === 5, "OBS was told to stop");
    await page.waitForTimeout(300);
    const stopLook = () => page.evaluate(() => {
      const l = document.querySelector(".rec-light");
      return { state: l.dataset.state, label: l.getAttribute("aria-label"), time: l.querySelector(".rec-time").textContent, dot: getComputedStyle(l.querySelector(".rec-dot")).animationName, said: window.said.at(-1) };
    });
    const stopping = await stopLook();
    assert.equal(stopping.state, "stopping", "the light shows the stop under way");
    assert.equal(stopping.dot, "none", "the dot no longer pulses");
    assert.equal(stopping.label, "Stopping scene 1, take 5. Record scene 1, take 6");
    assert.notEqual(stopping.said, "Stopped scene 1, take 5.", "not read out as stopped before OBS stopped");
    assert.ok(obs.record.active, "OBS is still finishing");
    await page.waitForTimeout(1100);
    assert.equal((await stopLook()).time, stopping.time, "the time stands still while OBS finishes the file");
    // Take 5 still stopping (stand-in waits longer): R asks for take 6, which waits; R again calls it off.
    obs.stopLag = 1200;
    await until(page, () => window.said.includes("Stopped scene 1, take 5."), null, 4000);
    await page.keyboard.press("r");
    await obsUntil(() => obs.record.active && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss", "take 6 records");
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StopRecord").length === 6, "OBS was told to stop take 6");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "stopping");
    let startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r"); // take 7, while take 6 is stopping
    await until(page, () => window.said.at(-1) === "Take 7 of scene 1 starts once the take before has stopped.");
    assert.equal((await stopLook()).label, "Stopping scene 1, take 6. Take 7 of scene 1 starts once it has stopped. Call it off");
    await page.keyboard.press("r"); // called off while it waits
    await until(page, () => window.said.at(-1) === "Take called off.");
    assert.equal(obs.requests("StartRecord").length, startsBefore, "take 7 was never asked of OBS");
    await until(page, () => window.said.at(-1) === "Stopped scene 1, take 6.", null, 4000);
    // And asked again while take 7 stops: take 8 records once OBS has stopped (7 is free again: never recorded).
    await page.keyboard.press("r");
    await obsUntil(() => obs.record.active && obs.record.format === "%CCYY-%MM-%DD %hh-%mm-%ss", "take 7 records");
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "stopping");
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await page.waitForTimeout(200);
    assert.equal(obs.requests("StartRecord").length, startsBefore, "the next take waits for the stop");
    await until(page, () => window.said.includes("Stopped scene 1, take 7."), null, 4000);
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1 && obs.record.active, "take 8 records after the stop", 4000);
    assert.match(obs.record.path, /scene-01-[a-z0-9-]+-take-08\.mkv$/);
    obs.stopLag = 20;
    await page.keyboard.press("r");
    await until(page, () => window.said.at(-1) === "Stopped scene 1, take 8.", null, 4000);
    ok("a stop shows as Stopping (dim dot, time stands still) until OBS has really stopped, read out only then; R meanwhile asks for the next take, which waits (its name says so) and can be called off");

    // OBS out of reach mid-take: R and the light still stop the take. The stop waits on the light
    // ("Stopping…" before the trouble) and goes to OBS once it is back.
    const OWN = "%CCYY-%MM-%DD %hh-%mm-%ss";
    const takeRecords = async (n) => {
      await page.keyboard.press("r");
      await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
      await obsUntil(() => obs.record.active && obs.record.format === OWN, `scene 3, take ${n} records`);
      return obs.record.startedAt;
    };
    // OBS comes back, still recording the take it was recording when it went away.
    const obsBack = async (since) => {
      obs = await startObsStandin({ port: OBS_PORT, password: MADE_UP });
      obs.record.active = true;
      obs.record.startedAt = since;
    };
    const labelOf = () => page.locator(".rec-light").getAttribute("aria-label");
    await toSection(page, 3);
    await tagIs(page, "S3 · T1");
    let since = await takeRecords(1);
    await obs.stop();
    await tagIs(page, "Reconnecting to OBS…");
    await page.keyboard.press("r");
    await tagIs(page, "Stopping… Reconnecting to OBS…");
    assert.equal(await labelOf(), "Stopping scene 3, take 1 once OBS is back. Reconnecting to OBS…");
    await tagIs(page, "Stopping… OBS not found", 9000);
    assert.equal(await labelOf(), "Stopping scene 3, take 1 once OBS is back. OBS not found. Try again");
    assert.match(await page.locator(".rec-light").getAttribute("title"), /Tools, WebSocket Server Settings/, "the hover title still says how to turn on OBS's WebSocket server");
    assert.equal((await light(page)).state, "trouble");
    assert.equal(await scrolls(page), true, "scrolling works while the stop waits for OBS");
    await shot(page, "record-light-stopping-not-found-desktop");
    await obsBack(since);
    await page.locator(".rec-light").click(); // try again now
    await obsUntil(() => obs.requests("StopRecord").length === 1 && !obs.record.active, "the stop reaches OBS once it is back", 8000);
    await until(page, () => window.said.includes("Stopped scene 3, take 1."));
    await tagIs(page, "S3 · T1");
    assert.equal((await light(page)).state, "idle");
    ok("R while the light says Reconnecting stops the take: the light says \"Stopping… Reconnecting to OBS…\", then \"Stopping… OBS not found\" (scrolling goes on), and OBS is told to stop once it is back; the stop is read out then");

    since = await takeRecords(2);
    await obs.stop();
    await tagIs(page, "OBS not found", 9000);
    await page.locator(".rec-light").click();
    await tagIs(page, "Stopping… OBS not found");
    assert.equal(await labelOf(), "Stopping scene 3, take 2 once OBS is back. OBS not found. Try again");
    await obsBack(since);
    await page.locator(".rec-light").click(); // try again now
    await obsUntil(() => obs.requests("StopRecord").length === 1 && !obs.record.active, "the stop reaches OBS once it is found again", 8000);
    await until(page, () => window.said.includes("Stopped scene 3, take 2."));
    ok("a click on the light while it says \"OBS not found\" stops the take too: \"Stopping… OBS not found\", and OBS is told once it is found again");

    // The connection drops while OBS is being told to stop: the stop is not lost.
    await takeRecords(3);
    const stopsBefore = obs.requests("StopRecord").length;
    let cut = false;
    obs.answer = (type) => {
      if (type !== "StopRecord" || cut) return null;
      cut = true;
      setTimeout(() => obs.drop(), 10);
      return { silent: true };
    };
    await page.keyboard.press("r");
    await tagIs(page, "Stopping… Reconnecting to OBS…");
    assert.ok(obs.record.active, "OBS never took the first stop");
    await obsUntil(() => obs.requests("StopRecord").length === stopsBefore + 2 && !obs.record.active, "OBS is told to stop again after the reconnect", 8000);
    obs.answer = null;
    await until(page, () => window.said.includes("Stopped scene 3, take 3."));
    await tagIs(page, "S3 · T3");
    assert.equal((await light(page)).state, "idle");
    ok("a connection that drops while OBS is told to stop does not lose the stop: the light says Stopping, OBS is told again after the reconnect, and the take stops");

    // OBS goes away before it answers a start: it may be recording the take, so R still stops it.
    startsBefore = obs.requests("StartRecord").length;
    obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record take 4");
    since = Date.now();
    await obs.stop();
    await tagIs(page, "Reconnecting to OBS…");
    await page.keyboard.press("r");
    await tagIs(page, "Stopping… Reconnecting to OBS…");
    assert.equal(await labelOf(), "Stopping scene 3, take 4 once OBS is back. Reconnecting to OBS…");
    await obsBack(since); // OBS did record it
    await obsUntil(() => obs.requests("StopRecord").length === 1 && !obs.record.active, "the stop reaches OBS once it is back", 14000);
    await until(page, () => window.said.includes("Stopped scene 3, take 4."));
    await tagIs(page, "S3 · T4");
    assert.equal((await light(page)).state, "idle");
    ok("OBS going away before it answers a start does not lose the stop: R says \"Stopping… Reconnecting to OBS…\", and the take OBS did record is stopped once OBS is back");

    // Esc closes the rail a keyboard opened, and focus goes to the record light.
    await page.mouse.move(683, 450);
    await page.locator(".rail-go").first().focus();
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.keyboard.press("Escape");
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10);
    assert.equal(await page.evaluate(() => document.activeElement?.className), "rec-light", "focus goes to the record light");
    await page.evaluate(() => document.activeElement.blur());
    // With the mouse resting over the open rail too: Esc closes it, until the mouse leaves and comes back.
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.locator(".rail-go").first().focus();
    await page.keyboard.press("Escape");
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10);
    assert.equal(await page.evaluate(() => document.activeElement?.className), "rec-light", "focus goes to the record light with the mouse over the rail");
    await page.evaluate(() => document.activeElement.blur());
    await page.mouse.move(683, 450);
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60); // the mouse opens it again
    // Opened by the mouse alone, with focus nowhere in it: Esc closes it too.
    assert.equal(await page.evaluate(() => document.querySelector(".rec-rail").contains(document.activeElement)), false, "focus is not in the rail");
    await page.keyboard.press("Escape");
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10);
    await page.mouse.move(683, 450);
    ok("Esc closes the scene rail a keyboard or the mouse alone opened, also with the mouse resting over it; focus goes to the record light when it was in the rail");

    // The Producer's cue box open (pushed by the person's agent, as in the page suite): the box keeps the
    // page's other keys waiting, but R still starts and stops a take.
    if (mode === "wrangler") {
      const agent = await linkAgent(page);
      await takeRecords(5);
      await agent("tools/call", { name: "push_suggestions", arguments: { items: [{ kind: "point", text: "Say where the files end up." }] } });
      await page.locator(".ask-pill").click();
      await page.locator(".ask-box").waitFor();
      await page.keyboard.press("r");
      await until(page, () => window.said.includes("Stopped scene 3, take 5."));
      await obsUntil(() => !obs.record.active, "R stopped the take while the cue box showed");
      assert.equal(await page.locator(".ask-box").isVisible(), true, "the cue box stays");
      await page.keyboard.press("r");
      await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
      await obsUntil(() => obs.record.active && /take-06\.mkv$/.test(obs.record.path), "R records the next take while the cue box shows");
      // The light stays above the box's veil, as the control bar does: a click on it stops the take and
      // the cue stays.
      const at = await page.locator(".rec-light").boundingBox();
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await until(page, () => window.said.includes("Stopped scene 3, take 6."));
      assert.equal(await page.locator(".ask-box").isVisible(), true, "a click on the light does not close the cue box");
      // The light reached by keyboard: Space presses it, as it does without the box.
      await page.locator(".rec-light").focus();
      await page.keyboard.press(" ");
      await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
      await obsUntil(() => obs.record.active && /take-07\.mkv$/.test(obs.record.path) && obs.record.format === OWN, "Space on the light records while the cue box shows");
      await page.keyboard.press(" ");
      await until(page, () => window.said.includes("Stopped scene 3, take 7."));
      assert.equal(await page.locator(".ask-box").isVisible(), true, "Space on the light does not close the cue box");
      // The scene rail sits under the veil: Tab never lands in it while the box shows (forwards or back).
      for (const key of ["Tab", "Shift+Tab"]) {
        await page.locator(".rec-light").focus();
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press(key);
          assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest(".rec-rail"))), false, `${key} never lands in the scene rail under the cue box's veil`);
        }
      }
      await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.press("Escape"); // Skip: the box goes
      await page.locator(".ask-box").waitFor({ state: "hidden" });
      assert.equal(await page.locator(".rec-rail").evaluate((r) => r.inert), false, "the rail takes focus again once the box has gone");
      await page.mouse.move(683, 450); // off the light it clicked: its hover must not tint the dot read below
      ok("while the Producer's cue box shows, R still stops a take and records the next, a click on the light (above the veil) stops a take too, and so does Space on the light reached by keyboard; Tab never lands in the scene rail under the veil; the box stays until Use or Skip");
    }

    // OBS does not answer a start on a connection still up: the take's name stays in OBS and the light
    // says what R does now; when OBS begins after all, the file is the take's.
    startsBefore = obs.requests("StartRecord").length;
    obs.answer = (type) => (type === "StartRecord" ? { silent: true } : null);
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    const waitingName = obs.record.format;
    assert.match(waitingName, /^first-part\/03-last-part\/scene-03-last-part-take-\d\d$/, "the take's name is in OBS");
    const waitingTake = Number(waitingName.slice(-2));
    await tagIs(page, "OBS didn’t start recording", 9000);
    assert.equal(await labelOf(), `OBS didn’t start recording yet. Call off take ${waitingTake} of scene 3`);
    const asksBefore = obs.requests("GetRecordStatus").length;
    await obsUntil(() => obs.requests("GetRecordStatus").length > asksBefore, "OBS is asked again whether it records", 9000);
    assert.equal(obs.record.format, waitingName, "the take's name stays in OBS while it may still begin");
    obs.answer = null;
    obs.press(true); // OBS begins after all
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.match(obs.record.path, new RegExp(`scene-03-last-part-take-0${waitingTake}\\.mkv$`), "the file has the take's name");
    assert.equal(await labelOf(), `Recording scene 3, take ${waitingTake}. Stop`);
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name goes back once OBS records");
    await page.keyboard.press("r");
    await until(page, (n) => window.said.includes(`Stopped scene 3, take ${n}.`), waitingTake);
    await obsUntil(() => !obs.record.active, "the take stopped");
    ok("a start OBS does not answer keeps the take's name in OBS: the light says \"OBS didn’t start recording\" and that R calls the take off, OBS is asked again, and when OBS begins after all the file is scene-03-last-part-take-NN and R stops it");

    // Dropped mid-take, and OBS stops while the connection is down (it quit and came back, say): once
    // back, the light never shows the recording again before OBS has said how things are, however long
    // its first answer takes. Watched from the moment the page knows the connection went.
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "OBS records before the drop");
    const backFrom = obs.connections;
    obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 1500 } : null);
    obs.drop();
    obs.press(false); // nobody hears it: the connection is down
    await until(page, () => document.querySelector("#obs-pop .obs").dataset.state !== "on");
    await page.evaluate(() => {
      window.__claimed = [];
      window.__look = setInterval(() => {
        const l = document.querySelector(".rec-light").dataset.state;
        const b = document.querySelector("#obs-pop .obs").dataset.recording;
        const s = document.querySelector(".obs-dot").getAttribute("aria-label");
        if (["recording", "stopping"].includes(l) || b === "true" || s.includes("OBS recording")) window.__claimed.push({ l, b, s });
      }, 20);
    });
    await obsUntil(() => obs.connections > backFrom, "the page connects again", 8000);
    await until(page, () => document.querySelector("#obs-pop .obs").dataset.state === "on" && document.querySelector(".rec-light").dataset.state === "idle", null, 8000);
    const claimed = await page.evaluate(() => { clearInterval(window.__look); return window.__claimed; });
    obs.answer = null;
    assert.deepEqual(claimed, [], "neither the light nor the OBS switch or dot says OBS records while its first answer is on its way");
    ok("OBS stops while the connection is down: back again, the light and the OBS switch never say it records before OBS has answered, then the light is ready for the next take");

    // OBS goes away mid-take until the light says not found, and comes back by itself still recording,
    // slow to say so: once it has, "connected" is read out once, so a screen reader hears it is back.
    since = await takeRecords("next");
    const saidFrom = await page.evaluate(() => window.said.length);
    await obs.stop();
    await tagIs(page, "OBS not found", 9000);
    await obsBack(since);
    obs.answer = (type) => (type === "GetRecordStatus" ? { delay: 1000 } : null);
    await obsUntil(() => obs.requests("GetRecordStatus").length > 0, "the page is back and asks OBS how things are", 16000);
    await tagIs(page, "Reconnecting to OBS…"); // while OBS's answer is on its way: never recording yet
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording", null, 4000);
    obs.answer = null;
    await page.waitForTimeout(300);
    const backSaid = await page.evaluate((n) => window.said.slice(n).filter((t) => t.startsWith("OBS link:")), saidFrom);
    assert.deepEqual(backSaid, ["OBS link: OBS not found.", "OBS link: connected."], "not found, then connected, each read out once");
    await page.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "R stops the take once OBS is back");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    ok("OBS back by itself after \"OBS not found\", still recording and slow to say so: \"connected\" is read out once it has");

    // The same, with the take stopped in OBS while it was away and R pressed meanwhile: OBS back and the
    // take's end come in one moment, and both are read out (neither hides the other).
    since = await takeRecords("next");
    const saidBack = await page.evaluate(() => window.said.length);
    await obs.stop();
    await tagIs(page, "OBS not found", 9000);
    await obsBack(since);
    obs.record.active = false; // OBS stopped it while the page could not reach it
    await page.keyboard.press("r"); // the stop waits, and the page looks for OBS again at once
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle", null, 8000);
    await page.waitForTimeout(300);
    const both = await page.evaluate((n) => window.said.slice(n), saidBack);
    assert.ok(both.some((t) => t.includes("OBS link: connected.")), `"connected" is read out (${JSON.stringify(both)})`);
    assert.ok(both.some((t) => /Stopped scene 3, take \d+\./.test(t)), `the take's end is read out (${JSON.stringify(both)})`);
    ok("OBS back after \"OBS not found\" with the take already stopped: \"connected\" and the take's end are both read out");

    // OBS takes a start and is slow to begin: the light waits, dim, and says Starting; the red dot, the
    // timer and "Recording" come only once OBS says it records.
    const dotLook = () => page.locator(".rec-dot").evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el).boxShadow, getComputedStyle(el).animationName]);
    const saidSince = (n, re) => page.evaluate(([from, src]) => window.said.slice(from).filter((t) => new RegExp(src).test(t)), [n, re.source]);
    obs.startLag = 900;
    let saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "starting" && document.querySelector(".rec-light").getAttribute("aria-label").startsWith("Starting scene 3"));
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    const slowTake = Number(obs.record.format.slice(-2));
    l = await light(page);
    assert.deepEqual([l.tag, l.time, l.star, l.label], ["Starting…", null, null, `Starting scene 3, take ${slowTake}: waiting for OBS to say it records. Stop`], "Starting, with no timer, until OBS says it records");
    assert.deepEqual(await dotLook(), ["0.4", "none", "none"], "the dot stays dim: no glow, no pulse");
    assert.equal(await page.locator("#obs-pop .obs").getAttribute("data-recording"), "false", "the OBS button is not red yet");
    assert.deepEqual(await saidSince(saidAt, /^Recording /), [], "\"Recording\" is not read out before OBS records");
    await shot(page, "record-light-starting-desktop");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.equal(obs.record.active, true, "red only once OBS records");
    assert.deepEqual(await saidSince(saidAt, /^Recording /), [`Recording scene 3, take ${slowTake}.`], "read out once OBS records");
    await page.keyboard.press("r");
    await until(page, (n) => window.said.includes(`Stopped scene 3, take ${n}.`), slowTake);
    await obsUntil(() => !obs.record.active, "the take stopped");
    ok("a take OBS is slow to begin shows Starting… with a dim dot and no timer; the red dot, the timer and \"Recording\" come only once OBS says it records");

    // OBS takes a start and never begins (it shows a warning instead, as for a folder it cannot write):
    // never red, no timer, no "Recording"; after the usual wait the light says OBS didn't start recording.
    obs.startLag = null;
    saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "starting");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    const neverTake = Number(obs.record.format.slice(-2));
    await page.waitForTimeout(1500);
    l = await light(page);
    assert.deepEqual([l.state, l.tag, l.time], ["starting", "Starting…", null], "still Starting a while later: no timer runs");
    assert.deepEqual(await dotLook(), ["0.4", "none", "none"], "the dot stays dim");
    await tagIs(page, "OBS didn’t start recording", 9000);
    assert.equal(await labelOf(), `OBS didn’t start recording yet. Call off take ${neverTake} of scene 3`);
    await until(page, (n) => window.said.includes(`OBS didn’t start recording scene 3, take ${n}, yet.`), neverTake);
    assert.equal(obs.record.active, false, "OBS records nothing");
    const stopsSoFar = obs.requests("StopRecord").length;
    await page.keyboard.press("r");
    await until(page, () => window.said.at(-1) === "Take called off.", null, 9000);
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    assert.equal(obs.requests("StopRecord").length, stopsSoFar, "no stop is sent for a take OBS never began");
    assert.deepEqual(await saidSince(saidAt, /^(Recording|Stopped) /), [], "never \"Recording\" or \"Stopped\" for a take OBS did not record");
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back once the take is called off", 9000);
    obs.startLag = 20;
    ok("a start OBS takes and never begins (a folder it cannot write): the light stays dim and says Starting…, then \"OBS didn’t start recording\" (read out), never red, no timer and no \"Recording\"; R calls the take off with no stop sent");

    // R while the light still says Starting, for a take OBS never begins: the light says Stopping with
    // no timer (no "00:00" for a take that never recorded), then the take is called off.
    obs.startLag = null;
    saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    await until(page, () => document.querySelector(".rec-light").getAttribute("aria-label").startsWith("Starting scene 3"));
    await page.keyboard.press("r");
    await tagIs(page, "Stopping…");
    l = await light(page);
    assert.deepEqual([l.state, l.time], ["stopping-early", null], "no timer for a take OBS has not begun, also while its stop waits");
    assert.deepEqual(await dotLook(), ["0.4", "none", "none"], "the dot stays dim");
    await until(page, (n) => window.said.slice(n).some((t) => /called off|OBS didn’t/.test(t)), saidAt, 9000);
    assert.deepEqual(await saidSince(saidAt, /^(Recording|Stopped|OBS didn’t|Take called off)/), ["Take called off."], "read out as called off only");
    ok("R while the light says Starting…, for a take OBS never begins: the light says Stopping… with no timer, then the take is called off");

    // Moving to another scene while a take is being started that OBS then never begins: called off, in those words.
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back", 9000);
    obs.answer = (type) => (type === "StartRecord" ? { delay: 1000 } : null); // the start is still on its way when the scene changes
    saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    assert.equal((await light(page)).state, "starting");
    await page.keyboard.press("ArrowLeft");
    await until(page, (n) => window.said.slice(n).some((t) => /called off|OBS didn’t/.test(t)), saidAt, 9000);
    assert.deepEqual(await saidSince(saidAt, /^(Recording|Stopped|OBS didn’t|Take called off)/), ["Take called off."], "read out as called off, not as OBS's failure");
    obs.answer = null;
    await toSection(page, 3);
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle" && document.querySelector(".rec-light .rec-tag").textContent.startsWith("S3"));
    ok("going to another scene while a take is starting that OBS never begins calls the take off (read out as called off)");

    // OBS takes a start, says it is starting and gives the take up (it cannot write the file): the
    // light says so at once, the take is over, and R records the next take.
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back", 9000);
    saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    const gaveUpTake = Number(obs.record.format.slice(-2));
    obs.giveUp();
    await tagIs(page, "OBS didn’t start recording");
    l = await light(page);
    assert.deepEqual([l.state, l.time, l.label], ["trouble", null, "OBS didn’t start recording. Try again"]);
    assert.deepEqual(await saidSince(saidAt, /^(Recording|Stopped|OBS didn’t) /), [`OBS didn’t start recording scene 3, take ${gaveUpTake}.`], "read out once, never as recording or stopped");
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back");
    obs.startLag = 20;
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.equal(await labelOf(), `Recording scene 3, take ${gaveUpTake + 1}. Stop`, "R records the next take");
    await page.keyboard.press("r");
    await until(page, (n) => window.said.includes(`Stopped scene 3, take ${n}.`), gaveUpTake + 1);
    await obsUntil(() => !obs.record.active, "the take stopped");
    ok("OBS takes a start and gives the take up: the light says \"OBS didn’t start recording\" at once (read out once), OBS's own file name goes back, and R records the next take");

    // OBS says it is starting and then that it stopped, both before its answer to the start comes: the
    // take is over, yet it counts (OBS may have made its file), so R records the take after it.
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back");
    obs.startLag = null;
    obs.answer = (type) => (type === "StartRecord" ? { delay: 600 } : null);
    saidAt = await page.evaluate(() => window.said.length);
    startsBefore = obs.requests("StartRecord").length;
    await page.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === startsBefore + 1, "OBS is asked to record the take");
    const lateTake = Number(obs.record.format.slice(-2));
    obs.giveUp();
    await tagIs(page, "OBS didn’t start recording");
    await page.waitForTimeout(900); // OBS's answer to the start comes after both words
    obs.answer = null;
    assert.deepEqual(await saidSince(saidAt, /^(Recording|Stopped|OBS didn’t) /), [`OBS didn’t start recording scene 3, take ${lateTake}.`], "read out once, never as recording or stopped");
    await obsUntil(() => obs.record.format === OWN, "OBS's own file name is back once its late answer came");
    obs.startLag = 20;
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.equal(await labelOf(), `Recording scene 3, take ${lateTake + 1}. Stop`, "the take OBS gave up counts: R records the one after it");
    await page.keyboard.press("r");
    await until(page, (n) => window.said.includes(`Stopped scene 3, take ${n}.`), lateTake + 1);
    await obsUntil(() => !obs.record.active, "the take stopped");
    ok("OBS says starting and stopped before it answers the start: the take still counts, and R records the next number");

    // A stop of OBS's own recording is still held (OBS has not answered it) when the link is turned off.
    obs.press(true);
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.equal(await labelOf(), "OBS is recording. Stop");
    obs.answer = (type) => (type === "StopRecord" ? { silent: true } : null);
    const saidBefore = await page.evaluate(() => window.said.length);
    await page.keyboard.press("r");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "stopping");

    // Turned off: no light, no rail, and OBS is left as it is (the page does not say OBS stopped).
    await obsPop(page);
    await page.locator("#obs-pop .obs").click();
    await closePops(page);
    await page.waitForTimeout(300);
    assert.equal(obs.record.active, true, "OBS still records");
    assert.deepEqual(await page.evaluate((n) => window.said.slice(n).filter((t) => /stopped/i.test(t)), saidBefore), [], "turning the link off does not say OBS stopped recording");
    ok("turning the OBS link off while a stop of OBS's own recording is still held leaves OBS recording and does not say it stopped");
    assert.equal((await light(page)).shown, false);
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs")), null);
  } finally {
    await ctx.close();
    await obs.stop();
  }

  }
  if (on("more")) {
  // Phone: the light fits and nothing scrolls sideways.
  obs = await startObsStandin({ port: OBS_PORT });
  const phone = await browser.newContext(MOBILE);
  await phone.addInitScript(() => {
    localStorage.setItem("prompter-obs", "on");
    // A browser that will not keep the take book: the takes still get their own numbers.
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === "prompter-takes") throw new Error("QuotaExceededError"); return set.call(this, k, v); };
  });
  const p = await phone.newPage();
  watch(p);
  try {
    await open(p);
    await toSection(p, 2);
    await tagIs(p, "S2 · T1");
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways");
    await shot(p, "record-light-idle-mobile");
    await p.evaluate(() => {
      window.said = [];
      const el = document.querySelector(".status");
      new MutationObserver(() => { if (el.textContent) window.said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    for (const n of [1, 2]) {
      await p.locator(".rec-light").tap();
      await until(p, () => document.querySelector(".rec-light").dataset.state === "recording");
      await obsUntil(() => obs.record.active, `take ${n} records`);
      assert.match(obs.record.path, new RegExp(`scene-02-second-part-take-0${n}\\.mkv$`), `take ${n} has its own name`);
      await p.locator(".rec-light").tap();
      await until(p, () => document.querySelector(".rec-light").dataset.state === "idle");
      await obsUntil(() => !obs.record.active, `take ${n} stopped`);
    }
    assert.equal(await p.evaluate(() => localStorage.getItem("prompter-takes")), null, "the book was not kept");
    assert.equal(await p.evaluate(() => window.said.filter((t) => /can’t be saved on this device/.test(t)).length), 1, "said once, read out");
    assert.ok(await p.evaluate(() => window.said.includes("Stopped scene 2, take 2.")), "a stop is read out");
    await tagIs(p, "S2 · T2");
    // The closed rail is a 44px strip to tap (only its thin grip shows); a tap opens it.
    assert.ok(await p.evaluate(() => document.querySelector(".rec-rail").getBoundingClientRect().width >= 44), "the closed rail is a 44px target");
    const strip = await p.evaluate(() => {
      const r = document.querySelector(".rec-rail").getBoundingClientRect();
      const x = Math.round(r.left + 22), y = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(x, y);
      return { x, y, rect: [r.left, r.top, r.width, r.height], hit: hit && (hit.className || hit.tagName), inRail: !!hit?.closest(".rec-rail") };
    });
    assert.ok(strip.inRail, `a tap on the strip reaches the rail: ${JSON.stringify(strip)}`);
    // Hover opens the rail only with a mouse: every hover rule of the rail sits inside that media query,
    // which a touch screen does not match, so the hover a tap leaves behind opens nothing.
    const railHover = await p.evaluate(() => {
      const found = [];
      const walk = (rules, media) => {
        for (const r of rules) {
          if (/\.rec-rail[^,{]*:hover/.test(r.selectorText || "")) found.push(media);
          if (r.cssRules) walk(r.cssRules, r.media ? r.media.mediaText : media);
        }
      };
      for (const sheet of document.styleSheets) walk(sheet.cssRules, "");
      return { found, mouse: matchMedia("(hover: hover) and (pointer: fine)").matches };
    });
    assert.ok(railHover.found.length > 0, "the rail has hover rules");
    assert.deepEqual([...new Set(railHover.found)], ["(hover: hover) and (pointer: fine)"], "the rail's hover rules apply only with a mouse");
    assert.equal(railHover.mouse, false, "a touch screen is not a mouse");
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".rail-scene")).pointerEvents), "none", "closed, the scenes take no taps");
    const sectionBefore = await p.evaluate(() => document.querySelector('.rail-go[aria-current="true"]').textContent);
    await p.touchscreen.tap(strip.x, strip.y);
    await until(p, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 160);
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.querySelector(".rec-rail").getBoundingClientRect().width), 160, "stays open after the tap");
    assert.equal(await p.evaluate(() => document.querySelector('.rail-go[aria-current="true"]').textContent), sectionBefore, "the tap that opens it goes nowhere");
    const small = await p.evaluate(() => {
      document.querySelector(".rail-go").focus(); // keeps the rail open
      return [".rec-light", ".rec-star", ".saves", ".rail-go", ".rail-take"].map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return [sel, Math.round(r.width), Math.round(r.height)];
      }).filter(([, w, h]) => w < 44 || h < 44);
    });
    assert.deepEqual(small, [], "44px targets on a phone");
    // The next tap picks a scene, and the rail closes back to its strip (the pointer still over it).
    await p.locator(".rail-go").nth(3).tap();
    await tagIs(p, "S3 · T1");
    await until(p, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 44);
    await p.waitForTimeout(350);
    assert.equal(await p.evaluate(() => document.querySelector(".rec-rail").getBoundingClientRect().width), 44, "the rail stays closed after a scene is picked");
    // The saves line opens the files popover; its best-take stars are 44px targets too.
    await p.locator(".saves").tap();
    await p.locator("#files-pop:popover-open .star").first().waitFor(); // the list draws once the popover has opened
    const stars = await p.evaluate(() => [...document.querySelectorAll("#files-pop .star")].map((el) => [el.offsetWidth, el.offsetHeight])); // layout size: the popover scales in while it opens
    assert.ok(stars.length > 0 && stars.every(([w, h]) => w >= 44 && h >= 44), `the files popover's stars are 44px targets on a phone: ${JSON.stringify(stars)}`);
    await p.evaluate(() => document.querySelector("#files-pop").hidePopover());
    // The closed 44px strip never lies over the script's words: they start to its right.
    const clear = await p.evaluate(() => {
      const rail = document.querySelector(".rec-rail").getBoundingClientRect();
      const script = document.querySelector(".script");
      const left = script.getBoundingClientRect().left + parseFloat(getComputedStyle(script).paddingLeft);
      const words = [...script.querySelectorAll(".line, p, li")].filter((el) => el.getBoundingClientRect().height > 0).slice(0, 20);
      const under = words.filter((el) => el.getBoundingClientRect().left < rail.right).length;
      return { rail: rail.right, left, under };
    });
    assert.ok(clear.left >= clear.rail && clear.under === 0, `the script's words start right of the rail's strip: ${JSON.stringify(clear)}`);
    // Width at 100% (TOOLS-512) beside the strip: 52px room on each side, still nothing sideways; Full sits at 73% there.
    await p.evaluate(() => document.querySelector("#look-pop").showPopover()); // the control bar hides while a phone reads
    await p.locator("#look-pop:popover-open").waitFor();
    assert.equal(await p.locator("#look-pop .width").inputValue(), "73", "Medium, the default, sits where it is drawn beside the strip");
    await p.locator("#look-pop .width").fill("100");
    await p.evaluate(() => document.querySelector("#look-pop").hidePopover());
    const edge = await p.evaluate(() => {
      const script = document.querySelector(".script");
      const r = script.getBoundingClientRect(), cs = getComputedStyle(script);
      return [Math.round(r.left + parseFloat(cs.paddingLeft)), Math.round(r.right - parseFloat(cs.paddingRight)), document.documentElement.scrollWidth <= document.documentElement.clientWidth];
    });
    assert.deepEqual(edge, [52, 338, true], "phone at 100% beside the rail's strip: 52px room each side, no sideways scroll");
    // The strip comes and goes with the look popover open (OBS switched from elsewhere): Medium's place on the slider follows at once.
    await p.evaluate(() => document.querySelector("#look-pop").showPopover());
    await p.locator('#look-pop [data-width-step="medium"]').click();
    const widthNow = () => p.evaluate(() => [document.querySelector("#look-pop .width").value, document.querySelector('[data-width-step="medium"]').getAttribute("aria-pressed")]);
    const flipObs = () => p.evaluate(() => document.querySelector("#obs-pop .obs").click()); // opening the OBS popover would close the look one
    await flipObs();
    await until(p, () => document.querySelector(".rec-rail").hidden && document.querySelector("#look-pop .width").value === "90");
    assert.deepEqual(await widthNow(), ["90", "true"], "OBS off, no strip: Medium sits at 90 on a phone (5 % room each side)");
    await flipObs();
    await until(p, () => !document.querySelector(".rec-rail").hidden && document.querySelector("#look-pop .width").value === "73");
    assert.deepEqual(await widthNow(), ["73", "true"], "OBS on again, the strip back: Medium sits at 73, still lit, with the look popover never closed");
    assert.equal(await p.locator("#look-pop:popover-open").count(), 1, "the look popover stayed open");
    await p.evaluate(() => document.querySelector("#look-pop").hidePopover());
  } finally {
    await phone.close();
    await obs.stop();
  }
  ok("phone: the light fits at the top, nothing scrolls sideways; with a browser that will not keep the take book, two takes still get their own names (take-01, take-02); the light, star, saves line, rail scenes and dots, and the files popover's stars are 44px targets; the rail opens by a tap, never by hover, and closes back to its strip once a scene is picked; the strip never lies over the script's words");

  // The reading line dragged to the very top (8%) on a phone held sideways: the record light never
  // covers it; the line sits just under the light while OBS is on, and goes back up once it is off.
  obs = await startObsStandin({ port: OBS_PORT });
  const low = await browser.newContext(SIDEWAYS);
  await low.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); localStorage.setItem("prompter-line", "0.08"); });
  const s = await low.newPage();
  watch(s);
  try {
    await open(s);
    await toSection(s, 1);
    await tagIs(s, "S1 · T1");
    const where = () => s.evaluate(() => ({ line: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--line")), light: document.querySelector(".rec-light").getBoundingClientRect().bottom, rec: !document.querySelector(".rec").hasAttribute("data-off") }));
    let at = await where();
    assert.ok(at.rec && at.line >= at.light + 8, `the reading line sits under the record light: ${JSON.stringify(at)}`);
    assert.equal(Number(await s.locator(".line-handle").getAttribute("aria-valuenow")), Math.round((at.line / 390) * 100), "the handle says where the line is drawn");
    // Wider than 760px too, the closed strip never lies over the script's words.
    const clear = await s.evaluate(() => {
      const rail = document.querySelector(".rec-rail").getBoundingClientRect();
      const script = document.querySelector(".script");
      return { rail: rail.right, left: script.getBoundingClientRect().left + parseFloat(getComputedStyle(script).paddingLeft) };
    });
    assert.ok(clear.left >= clear.rail, `sideways, the script's words start right of the rail's strip: ${JSON.stringify(clear)}`);
    // An up key on the handle while the light holds the line lower changes nothing: the line put at 8% stays
    // put, and comes back there once OBS is off (checked below).
    await s.locator(".line-handle").focus();
    await s.keyboard.press("ArrowUp");
    assert.equal((await where()).line, at.line, "an up key keeps the held line under the light");
    await obsPop(s);
    await s.locator("#obs-pop .obs").click(); // OBS off
    await until(s, () => document.querySelector(".rec").hasAttribute("data-off")); // only the OBS dot is left
    at = await where();
    // A touch screen shows Saves to under OBS's dot with OBS off, but it takes room only while CamFrame is on
    // (TOOLS-541), so the line goes back to where it was put.
    assert.equal(at.line, Math.round(390 * 0.08), `with OBS off the line goes back to where it was put: ${JSON.stringify(at)}`);
  } finally {
    await low.close();
    await obs.stop();
  }
  ok("a phone held sideways with the reading line dragged to the top: the record light never covers the line, which sits just under it while OBS is on and goes back up once OBS is off");

  // The same on an upright phone with a notch (a 59px safe area at the top): the light sits lower,
  // and the line still waits just below it.
  obs = await startObsStandin({ port: OBS_PORT });
  const notch = await browser.newContext(MOBILE);
  await notch.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); localStorage.setItem("prompter-line", "0.08"); });
  const n = await notch.newPage();
  watch(n);
  try {
    const cdp = await notch.newCDPSession(n);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, topMax: 59 } });
    await open(n);
    await toSection(n, 1);
    await tagIs(n, "S1 · T1");
    const at = await n.evaluate(() => ({ line: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--line")), light: document.querySelector(".rec-light").getBoundingClientRect().bottom }));
    assert.ok(at.light > 100, `the notch moves the light down: ${JSON.stringify(at)}`);
    assert.ok(at.line >= at.light + 8, `the reading line sits under the light below a notch: ${JSON.stringify(at)}`);
  } finally {
    await notch.close();
    await obs.stop();
  }
  ok("an upright phone with a notch (59px safe area) and the reading line dragged to the top: the line still sits just under the record light");

  // On a phone the record light's strip narrows the script, and long lines wrap again: turning the OBS
  // link on or off midway through keeps the same line, at the same height, at the reading line.
  obs = await startObsStandin({ port: OBS_PORT });
  const wrap = await browser.newContext(MOBILE);
  const w = await wrap.newPage();
  watch(w);
  try {
    const LONG = Array.from({ length: 24 }, (_, i) => `Sentence ${i + 1} runs on and on about the camera and the lights and the sound so that it wraps over rows on a phone.`).join("\n");
    await open(w, SCRIPT.replace(`### **1 · FIRST PART · 01:00**\n\n${FILL}`, `### **1 · FIRST PART · 01:00**\n\n${LONG}`));
    await w.evaluate(() => {
      const lines = [...document.querySelectorAll(".section")[1].querySelectorAll("[data-k]")];
      const el = lines[18];
      window.scrollTo(0, el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--line")) + 4);
    });
    await w.waitForTimeout(300);
    const here = () => w.evaluate(() => {
      const y = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--line"));
      const el = [...document.querySelectorAll(".script [data-k]")].find((e) => e.getBoundingClientRect().bottom > y);
      return { k: el?.dataset.k, top: Math.round(el.getBoundingClientRect().top - y) };
    });
    const before = await here();
    for (const turn of ["on", "off"]) {
      await obsPop(w);
      await w.locator("#obs-pop .obs").click();
      await closePops(w);
      await until(w, (on) => document.querySelector(".rec-rail").hidden === (on !== "on"), turn);
      await w.waitForTimeout(300);
      const after = await here();
      assert.equal(after.k, before.k, `OBS ${turn}: the same line stays at the reading line: ${JSON.stringify({ before, after })}`);
    }
  } finally {
    await wrap.close();
    await obs.stop();
  }
  ok("a phone midway through a script with long lines: turning the OBS link on or off keeps the same line at the reading line, though the light's strip makes the lines wrap again");

  // Text only's "what happens next" strip (TOOLS-491) and the record light never overlap: under 1240px wide
  // the strip is a card at the top, where the light is, so the card starts below the light while the light
  // shows (and goes back to the top when the OBS link is off); on a wide screen the strip stays beside the
  // text, clear of the light at the top centre. Checked idle, recording, and with OBS gone (the light's
  // longest words), and the link turned on with the card already showing.
  const STRIP_SCRIPT = SCRIPT
    .replace("### **1 · FIRST PART · 01:00**\n\n", "### **1 · FIRST PART · 01:00**\n\n- Docs: https://example.com/docs\n\nThe docs open now.\n[Face small]\nThe camera goes small.\n")
    .replace("### **2 · SECOND PART · 02:00**\n\n", "### **2 · SECOND PART · 02:00**\n\n[Face full]\nThe camera comes back.\n");
  {
    const apart = (page) => page.evaluate(() => {
      const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      const shown = (sel) => { const el = document.querySelector(sel); return !el.closest("[hidden]") && getComputedStyle(el).display !== "none"; };
      // The light's own room: its row, and the saves line where it always shows (no hover); on a pointer it only flies in on hover.
      const l = { bottom: Math.max(...[...document.querySelector(".rec").children].filter((el) => getComputedStyle(el).visibility === "visible" && getComputedStyle(el).display !== "none").map((el) => el.getBoundingClientRect().bottom)) };
      const c = box(".next-up");
      const light = box(".rec-light");
      return {
        light: shown(".rec-light"), strip: shown(".next-up"), lightBox: light, stripBox: c,
        overlap: light.top < c.bottom && light.bottom > c.top && light.left < c.right && light.right > c.left,
        stripTop: Math.round(c.top), lightBottom: Math.round(l.bottom), fits: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    for (const [where, options, name] of [["a phone (390×844)", MOBILE, "mobile"], ["a narrow laptop window (1024×768)", { viewport: { width: 1024, height: 768 } }, "narrow"], ["a wide screen (1366×900)", DESKTOP, "wide"]]) {
      obs = await startObsStandin({ port: OBS_PORT });
      const c = await browser.newContext(options);
      await c.addInitScript(() => { localStorage.setItem("prompter-text-only", "on"); });
      const q = await c.newPage();
      watch(q);
      try {
        await open(q, STRIP_SCRIPT);
        await toSection(q, 1);
        await q.locator(".next-up").waitFor();
        const before = await apart(q);
        assert.equal(before.light, false, `${where}: the OBS link is off, no light`);
        // The OBS link turned on while the strip already shows.
        await obsPop(q);
        await q.locator("#obs-pop .obs").click();
        await until(q, () => document.querySelector("#obs-pop .obs").dataset.state === "on");
        await closePops(q);
        await tagIs(q, "S1 · T1");
        const narrow = options.viewport.width < 1240;
        const check = async (state) => {
          await q.mouse.move(4, 300); // off the light: the saves line flies in only while the pointer is on it
          await q.waitForTimeout(350);
          const a = await apart(q);
          assert.ok(a.light && a.strip, `${where}, ${state}: the light and the strip both show: ${JSON.stringify(a)}`);
          assert.equal(a.overlap, false, `${where}, ${state}: the record light and the strip do not overlap: ${JSON.stringify(a)}`);
          assert.ok(a.fits, `${where}, ${state}: nothing scrolls sideways`);
          if (narrow) assert.ok(a.stripTop >= a.lightBottom, `${where}, ${state}: the card starts below the light: ${JSON.stringify(a)}`);
          return a;
        };
        await check("idle");
        await shot(q, `record-light-strip-${name}`);
        await q.locator(".rec-light").click();
        await until(q, () => document.querySelector(".rec-light").dataset.state === "recording");
        await obsUntil(() => obs.record.active, `${where}: the take records`);
        await check("recording");
        await q.locator(".rec-light").click();
        await until(q, () => document.querySelector(".rec-light").dataset.state === "idle");
        await obs.stop();
        await until(q, () => /OBS not found|Reconnecting/.test(document.querySelector(".rec-light").textContent), null, 20000);
        await check("OBS gone");
        // The link off: the light goes and the card is back at the top (no empty room above it).
        await obsPop(q);
        await q.locator("#obs-pop .obs").click();
        await closePops(q);
        await q.waitForTimeout(150);
        const off = await apart(q);
        assert.equal(off.light, false, `${where}: off, no light`);
        if (narrow) assert.equal(off.stripTop, before.stripTop, `${where}: off, the card is back where it was: ${JSON.stringify(off)}`);
      } finally {
        await c.close();
        await obs.stop();
      }
    }
    ok("Text only's strip and the record light never overlap: on a phone (390×844) and a narrow laptop window (1024×768) the card starts below the light while it shows (idle, recording, OBS gone, and the link turned on with the card already showing) and goes back to the top when the link is off; on a wide screen (1366×900) the strip stays beside the text, clear of the light");
  }

  // A phone held upright with the reading line dragged to the very top (near the camera): the Producer's
  // cue pill and the Reconnecting to speech note never sit under the record light, so a tap on the pill
  // opens the cue and never starts or stops a take, and the two texts never run into each other.
  if (mode === "wrangler") {
    obs = await startObsStandin({ port: OBS_PORT });
    const c = await browser.newContext(MOBILE);
    await c.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); localStorage.setItem("prompter-line", "0.08"); localStorage.setItem("prompter-text-only", "on"); localStorage.setItem("prompter-voice-ok", "yes"); });
    await c.addInitScript(SPEECH_STUB);
    const q = await c.newPage();
    watch(q);
    try {
      await open(q, STRIP_SCRIPT);
      const agent = await linkAgent(q);
      await toSection(q, 1);
      await tagIs(q, "S1 · T1");
      await q.locator(".next-up").waitFor();
      // One take recorded, so the star shows beside the light and makes it wider.
      let at = await q.locator(".rec-light").boundingBox();
      await q.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      await until(q, () => document.querySelector(".rec-light").dataset.state === "recording");
      at = await q.locator(".rec-light").boundingBox();
      await q.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      await until(q, () => document.querySelector(".rec-light").dataset.state === "idle" && !document.querySelector(".rec-star").hidden);
      await agent("tools/call", { name: "push_suggestions", arguments: { items: [{ kind: "point", text: "Say where the files end up." }, { kind: "steer", text: "Back to the costs." }] } });
      await q.locator(".ask-pill").waitFor();
      // Follow my voice on, and speech keeps failing: the page itself puts up the Reconnecting to speech note.
      await q.evaluate(() => document.querySelector("#voice-btn").click()); // the control bar hides while a phone reads
      await until(q, () => document.querySelector("#voice-btn").dataset.state === "on");
      await closePops(q);
      await q.waitForFunction(() => window.__speech.started >= 1);
      for (let i = 0; i < 10 && !(await q.evaluate(() => document.querySelector(".toast").dataset.show)); i++) {
        const n = await q.evaluate(() => { window.__speech.fail("network"); return window.__speech.started; });
        await q.waitForFunction((k) => window.__speech.started > k, n, { timeout: 5000 });
      }
      assert.equal(await q.evaluate(() => document.querySelector(".toast").dataset.show && document.querySelector(".toast-text").textContent), "Reconnecting to speech…");
      await q.waitForTimeout(500); // the note's fade in
      const clear = () => q.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const hits = (a, b) => a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;
        const next = document.querySelector(".next-up"), note = box(document.querySelector(".toast"));
        return { next: next.hidden ? null : box(next), low: next.hasAttribute("data-low"), note, noteLow: document.querySelector(".toast").hasAttribute("data-low"), over: !next.hidden && hits(note, box(next)) };
      });
      const meet = await q.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const hits = (a, b) => a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;
        const rec = box(document.querySelector(".rec")), pill = box(document.querySelector(".ask-pill")), note = box(document.querySelector(".toast"));
        const light = [...document.querySelectorAll(".rec > :not([hidden])")].map(box);
        const edge = document.elementFromPoint(pill.left + 8, (pill.top + pill.bottom) / 2);
        return {
          rec, pill, note, place: document.querySelector(".ask-pill").dataset.place,
          pillUnder: light.some((l) => hits(l, pill)), noteUnder: light.some((l) => hits(l, note)),
          edge: edge && (edge.className || edge.tagName), onPill: !!edge?.closest(".ask-pill"),
          inView: note.top >= 0 && note.bottom <= innerHeight && pill.top >= 0 && pill.bottom <= innerHeight,
        };
      });
      assert.equal(meet.pillUnder, false, `the cue pill is clear of the record light: ${JSON.stringify(meet)}`);
      assert.ok(meet.onPill, `a tap at the pill's left edge reaches the pill: ${JSON.stringify(meet)}`);
      assert.equal(meet.noteUnder, false, `the Reconnecting to speech note is clear of the record light: ${JSON.stringify(meet)}`);
      assert.ok(meet.inView, `both stay on the screen: ${JSON.stringify(meet)}`);
      // Text only's card goes low too: the note sits above it, never over what comes next.
      let card = await clear();
      assert.ok(card.next && card.low && card.noteLow, `Text only's card and the note both go low: ${JSON.stringify(card)}`);
      assert.equal(card.over, false, `the note is clear of Text only's card with the cue pill low: ${JSON.stringify(card)}`);
      await shot(q, "record-light-pill-high-line-mobile");
      await agent("tools/call", { name: "clear_suggestions", arguments: {} });
      await q.locator(".ask-pill").waitFor({ state: "hidden" });
      await q.waitForTimeout(300);
      card = await clear();
      assert.ok(card.next && card.low && card.noteLow, `with no cue waiting, both still sit low: ${JSON.stringify(card)}`);
      assert.equal(card.over, false, `the note is clear of Text only's card with no cue pill: ${JSON.stringify(card)}`);
      // Words heard: the note goes, and the card comes back down to just above the control bar.
      await q.evaluate(() => window.__speech.say("hi"));
      await until(q, () => !document.querySelector(".toast").dataset.show);
      const down = await q.evaluate(() => {
        const next = document.querySelector(".next-up");
        return { inline: next.style.insetBlockEnd, gap: Math.round(innerHeight - next.getBoundingClientRect().bottom), want: Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dock-h")) + 8) };
      });
      assert.deepEqual([down.inline, down.gap], ["", down.want], `the card is back above the control bar: ${JSON.stringify(down)}`);
      ok("a phone with the reading line at the very top: the Producer's cue pill and the Reconnecting to speech note go low, clear of the record light, so a tap on the pill opens the cue; the note sits above Text only's card there, with or without a cue waiting");
    } finally {
      await c.close();
      await obs.stop();
    }
  }

  // The longest cue the Producer may send (300 characters), on a phone held sideways and on a laptop:
  // its box never covers the record light, so the light still stops the take, and the cue stays open.
  if (mode === "wrangler") {
    const LONG = "Ask where the recorded files end up on the computer, and how a viewer finds the right take again a week later. ".repeat(3).slice(0, 300).trim();
    assert.ok(LONG.length > 290 && LONG.length <= 300, "the cue is as long as a cue may be");
    const SHORT = { ...SIDEWAYS, viewport: { width: 667, height: 320 } }; // so short that the words stop at their 26px floor
    for (const [where, options, name] of [["a phone held sideways (844×390)", SIDEWAYS, "sideways"], ["a short phone held sideways (667×320)", SHORT, "sideways-short"], ["a laptop (1280×800)", LAPTOP, "laptop"]]) {
      obs = await startObsStandin({ port: OBS_PORT });
      const c = await browser.newContext(options);
      await c.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
      const q = await c.newPage();
      watch(q);
      try {
        await open(q);
        const agent = await linkAgent(q);
        await toSection(q, 1);
        await tagIs(q, "S1 · T1");
        const press = async (x, y) => (options.hasTouch ? q.touchscreen.tap(x, y) : q.mouse.click(x, y));
        let at = await q.locator(".rec-light").boundingBox();
        await press(at.x + at.width / 2, at.y + at.height / 2);
        await until(q, () => document.querySelector(".rec-light").dataset.state === "recording");
        await obsUntil(() => obs.record.active && /scene-01-first-part-take-01\.mkv$/.test(obs.record.path), `${where}: the take records`);
        await agent("tools/call", { name: "push_suggestions", arguments: { items: [{ kind: "question", text: LONG }] } });
        at = await q.locator(".ask-pill").boundingBox();
        await press(at.x + at.width / 2, at.y + at.height / 2);
        await q.locator(".ask-box").waitFor();
        const meet = await q.evaluate(() => {
          const rect = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
          const l = rect(".rec-light"), b = rect(".ask-box"), use = rect(".ask-foot .btn:last-child"), dock = rect(".dock");
          const text = document.querySelector(".ask-text");
          const x = (l.left + l.right) / 2, y = (l.top + l.bottom) / 2;
          const hit = document.elementFromPoint(x, y);
          return {
            x, y, light: l, box: b,
            covered: b.top < l.bottom && b.bottom > l.top && b.left < l.right && b.right > l.left,
            hit: hit && (hit.className || hit.tagName), onLight: !!hit?.closest(".rec-light"),
            inView: b.top >= 0 && b.bottom <= innerHeight && use.bottom <= b.bottom,
            clearOfDock: b.bottom <= dock.top,
            lines: text.clientHeight / parseFloat(getComputedStyle(text).lineHeight),
            size: getComputedStyle(text).fontSize, scrolls: text.scrollHeight > text.clientHeight,
          };
        });
        assert.equal(meet.covered, false, `${where}: the cue's box does not cover the record light: ${JSON.stringify(meet)}`);
        assert.ok(meet.onLight, `${where}: the light is what a tap at its place reaches: ${JSON.stringify(meet)}`);
        assert.ok(meet.inView && meet.clearOfDock, `${where}: the box, with Skip and Use, stays on the screen and clear of the control bar: ${JSON.stringify(meet)}`);
        if (options === SHORT) assert.ok(meet.size === "26px" && meet.scrolls, `${where}: the words stop at 26px and the cue scrolls: ${JSON.stringify(meet)}`);
        else assert.ok(meet.lines >= 2, `${where}: at least two lines of the cue show at once: ${JSON.stringify(meet)}`);
        await shot(q, `record-light-long-cue-${name}`);
        await press(meet.x, meet.y);
        await until(q, () => document.querySelector(".rec-light").dataset.state === "idle");
        await obsUntil(() => !obs.record.active && obs.requests("StopRecord").length === 1, `${where}: the light stopped the take while the long cue showed`);
        assert.equal(await q.locator(".ask-box").isVisible(), true, `${where}: the cue stays open`);
      } finally {
        await c.close();
        await obs.stop();
      }
    }
    ok("the longest cue (300 characters) never covers the record light, on a phone held sideways (844×390 and, with the words at their 26px floor, 667×320) and on a laptop (1280×800): a tap or click on the light stops the take, the cue stays open, and Skip and Use stay in view above the control bar");

    // With OBS off, a phone shows Saves to under OBS's dot all the time (TOOLS-541), and it takes room while
    // CamFrame is on: the long cue's box starts below it then, so Saves to (and CamFrame's switch in it) is never under the box.
    const off = await browser.newContext(SIDEWAYS);
    await off.addInitScript(() => localStorage.setItem("prompter-camframe", "on"));
    const q = await off.newPage();
    watch(q);
    try {
      await open(q);
      const agent = await linkAgent(q);
      await toSection(q, 1);
      assert.equal(await q.locator(".rec").getAttribute("data-off"), "", "OBS is off");
      await agent("tools/call", { name: "push_suggestions", arguments: { items: [{ kind: "question", text: LONG }] } });
      const at = await q.locator(".ask-pill").boundingBox();
      await q.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      await q.locator(".ask-box").waitFor();
      const meet = await q.evaluate(() => {
        const r = (sel) => document.querySelector(sel).getBoundingClientRect();
        const saves = r("#saves-btn"), box = r(".ask-box"), use = r(".ask-foot .btn:last-child"), dock = r(".dock");
        const look = getComputedStyle(document.querySelector("#saves-btn"));
        const text = document.querySelector(".ask-text");
        return { saves: saves.bottom, savesShown: saves.height > 0 && look.visibility === "visible" && look.opacity === "1", box: box.top, inView: box.bottom <= innerHeight && use.bottom <= box.bottom, clearOfDock: box.bottom <= dock.top, lines: text.clientHeight / parseFloat(getComputedStyle(text).lineHeight) };
      });
      assert.ok(meet.savesShown && meet.box >= meet.saves, `OBS off, CamFrame on, phone sideways: the cue's box starts below Saves to: ${JSON.stringify(meet)}`);
      assert.ok(meet.lines >= 2, `OBS off, phone sideways: at least two whole lines of the cue show: ${JSON.stringify(meet)}`);
      assert.ok(meet.inView && meet.clearOfDock, `OBS off, phone sideways: the box, with Skip and Use, stays on the screen above the control bar: ${JSON.stringify(meet)}`);
      await shot(q, "record-light-long-cue-sideways-obs-off");
    } finally {
      await off.close();
    }
    ok("with OBS off and CamFrame on, on a phone held sideways, the longest cue's box starts below Saves to, which shows under OBS's dot, and Skip and Use stay in view above the control bar");
  }

  // A password typed again while OBS has taken a take's start and not begun it: the take is given up and read
  // out as called off (the person's own change), never as OBS's failure; the next take has a new number.
  obs = await startObsStandin({ port: OBS_PORT, password: MADE_UP });
  const retype = await browser.newContext(DESKTOP);
  await retype.addInitScript((pw) => { localStorage.setItem("prompter-obs", "on"); localStorage.setItem("prompter-obs-password", pw); }, MADE_UP);
  const rp = await retype.newPage();
  watch(rp);
  try {
    await open(rp);
    await toSection(rp, 2);
    await tagIs(rp, "S2 · T1");
    await rp.evaluate(() => {
      window.said = [];
      const el = document.querySelector(".status");
      new MutationObserver(() => { if (el.textContent) window.said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    obs.startLag = null; // OBS takes the start and does not begin it
    await rp.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === 1, "OBS takes the take's start");
    await until(rp, () => Boolean(localStorage.getItem("prompter-takes"))); // counted once OBS took the start: it has, and has not begun it
    obs.password = `${MADE_UP}-new`;
    await obsPop(rp);
    await rp.locator(".obs-password").fill(`${MADE_UP}-new`);
    await rp.keyboard.press("Tab");
    await closePops(rp);
    await until(rp, () => window.said.some((t) => t.endsWith("Take called off.")));
    await until(rp, () => document.querySelector("#obs-pop .obs").dataset.state === "on");
    assert.ok(!(await rp.evaluate(() => window.said.some((t) => t.includes("OBS didn’t")))), "never read out as OBS's failure");
    assert.equal(await rp.locator(".rec-light").getAttribute("aria-label"), "Record scene 2, take 2", "the next take has a new number: the take given up was counted");
  } finally {
    await retype.close();
    await obs.stop();
  }
  ok("a password typed again while OBS has taken a take's start and not begun it: the take is read out as called off, never as OBS's failure, and the next take is take 2");

  // Pages never pre-open on a screen that is being recorded: Connect during a take only connects, and a
  // take started while the pages open stops the run.
  {
  obs = await startObsStandin({ port: OBS_PORT });
  const prep = await browser.newContext(DESKTOP);
  await prep.addInitScript(() => localStorage.setItem("prompter-obs", "on"));
  await prep.addInitScript(SCREEN_STUB);
  const pp = await prep.newPage();
  watch(pp);
  try {
    const linked = SCRIPT.replace("### **1 · FIRST PART · 01:00**\n", "### **1 · FIRST PART · 01:00**\n\n- Page A: https://example.com/a\n").replace("### **3 · LAST PART · 03:00**\n", "### **3 · LAST PART · 03:00**\n\n- Page B: https://example.com/b\n");
    await open(pp, linked);
    await toSection(pp, 2);
    await tagIs(pp, "S2 · T1");
    // The bar tucked away while scrolling: the mouse at the bottom edge brings it back.
    const connectNow = async () => { await pp.mouse.move(DESKTOP.viewport.width / 2, DESKTOP.viewport.height - 20); await pp.locator("#screen-btn").click(); await pp.locator("#screen-pop .screen").click(); await closePops(pp); };
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state === "recording");
    // Every text the status line reads out: the main screen's own "On main screen: …" follows this one.
    await pp.evaluate(() => {
      const status = document.querySelector(".status");
      window.__said = [];
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    });
    await connectNow();
    await pp.waitForTimeout(3600);
    assert.ok(!(await pp.evaluate(() => window.__screen.visits.includes("https://example.com/b") || window.__screen.pages.length > 0)), "no page pre-opens while OBS records, on the main screen or in a window of its own");
    assert.ok((await pp.evaluate(() => window.__said)).includes("Pages not opened while recording."), "the status line says the pages were not opened");
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state !== "recording");
    await pp.reload();
    await open(pp, linked);
    await toSection(pp, 2);
    await until(pp, () => document.querySelector(".rec-light .rec-tag").textContent.startsWith("S2 · T"));
    await connectNow();
    // Every page opens at once in a window of its own (TOOLS-540): a take started while they are open
    // closes them at once, before the recording shows them.
    await until(pp, () => window.__screen.openPages.includes("https://example.com/a"));
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state === "recording");
    await until(pp, () => window.__screen.openPages.length === 0);
    await pp.waitForTimeout(3600);
    assert.ok(!(await pp.evaluate(() => window.__screen.visits.includes("https://example.com/b"))), "a take started while the pages open stops the run");
    assert.equal(await pp.evaluate(() => window.__screen.openPages.length), 0, "the pages' own windows closed when the take started");
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state !== "recording");
    // Back to the start screen (as another script does) while the pages' windows are open: they close at
    // once, well before the run's own wait (3 s) would close them, so the old script's pages never stay on
    // the main screen's area.
    await pp.reload();
    await open(pp, linked);
    await connectNow();
    await until(pp, () => window.__screen.openPages.length > 0);
    await pp.evaluate(() => document.querySelector('#open-menu [data-action="start"]').click());
    await until(pp, () => window.__screen.openPages.length === 0, undefined, 1500);
    await pp.locator('.empty [data-action="paste"]').waitFor();
    // Retry during a take opens nothing either, and says why: the pages failed before the take (their
    // windows refused), then a take started.
    await pp.reload();
    await open(pp, linked);
    await toSection(pp, 2);
    await until(pp, () => document.querySelector(".rec-light .rec-tag").textContent.startsWith("S2 · T"));
    await pp.evaluate(() => {
      const real = window.open;
      window.__refuse = true;
      window.open = (url, name, ...rest) => (window.__refuse && name?.startsWith("prompter-main-screen-page") ? null : real(url, name, ...rest));
    });
    await connectNow();
    await until(pp, () => document.querySelector("#screen-btn").dataset.state === "warn");
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state === "recording");
    await pp.evaluate(() => {
      window.__refuse = false;
      const status = document.querySelector(".status");
      window.__said = [];
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    });
    await pp.mouse.move(DESKTOP.viewport.width / 2, DESKTOP.viewport.height - 20);
    await pp.locator("#screen-btn").click();
    await pp.locator('#page-fails [data-action="retry-pages"]').click();
    await pp.waitForFunction(() => window.__said.includes("Pages not opened while recording."), null, { timeout: 3000 });
    assert.equal(await pp.evaluate(() => window.__screen.pages.length), 0, "Retry during a take opens no page window");
    await closePops(pp);
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state !== "recording");
    // OBS has taken a take's start and not begun it yet: Connect in that gap only connects too, as the
    // recording may begin any moment.
    await pp.reload();
    await open(pp, linked);
    await toSection(pp, 2);
    await until(pp, () => document.querySelector(".rec-light .rec-tag").textContent.startsWith("S2 · T"));
    obs.startLag = null;
    const starts = obs.requests("StartRecord").length;
    await pp.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length > starts, "the start is on its way");
    await pp.waitForTimeout(300); // the stand-in answers a start at once, so OBS's answer is in
    await pp.evaluate(() => {
      const status = document.querySelector(".status");
      window.__said = [];
      new MutationObserver(() => window.__said.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    });
    await connectNow();
    await pp.waitForTimeout(3600);
    const visits = await pp.evaluate(() => window.__screen.visits);
    // A is the reading line's page, which Connect shows by itself; a run would show it again after B.
    assert.ok(visits.filter((u) => u === "https://example.com/a").length <= 1 && !visits.includes("https://example.com/b"), `no page pre-opens while OBS has taken a take's start and not begun it (${visits.join(", ")})`);
    assert.ok((await pp.evaluate(() => window.__said)).includes("Pages not opened while recording."), "the status line says the pages were not opened");
  } finally {
    await prep.close();
    await obs.stop();
  }
  ok("pages never pre-open while OBS records: Connect during a take only connects (the status line says so), a take started while the pages open stops the run, Retry during a take opens nothing and says why, and none pre-open while OBS has taken a take's start and not begun it");
  }

  // Two tabs of this browser (one device, one take book) on the same scene both show take 1. The first
  // tab's start is answered late, so R in the second tab comes before take 1 is counted; that take waits
  // for its turn at OBS's name. OBS takes the first start and does not begin it; R in the first tab calls
  // it off. Take 1 was counted once OBS took its start, so the second tab records take 2.
  obs = await startObsStandin({ port: OBS_PORT });
  const tabs = await browser.newContext(DESKTOP);
  await tabs.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const one = await tabs.newPage();
  const two = await tabs.newPage();
  watch(one);
  watch(two);
  try {
    for (const p of [one, two]) {
      await open(p);
      await toSection(p, 2);
      await tagIs(p, "S2 · T1");
    }
    obs.startLag = null; // OBS takes the start and does not begin it
    obs.answer = (type) => (type === "StartRecord" ? { delay: 500 } : null);
    await one.keyboard.press("r");
    await obsUntil(() => obs.requests("StartRecord").length === 1, "OBS is asked to record the first tab's take");
    await two.keyboard.press("r");
    obs.answer = null;
    await two.waitForTimeout(900);
    assert.equal(obs.requests("StartRecord").length, 1, "the second tab's take waits while OBS may still begin the first");
    obs.startLag = 20;
    await one.keyboard.press("r"); // calls the first tab's take off
    await obsUntil(() => obs.record.active, "OBS records the second tab's take", 6000);
    assert.match(obs.record.path, /scene-02-second-part-take-02\.mkv$/, "the second tab records take 2: take 1 was counted when OBS took its start");
    await until(two, () => document.querySelector(".rec-light").dataset.state === "recording");
    assert.equal(await two.locator(".rec-light").getAttribute("aria-label"), "Recording scene 2, take 2. Stop", "its light says take 2");
    await two.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "R stops it");
  } finally {
    await tabs.close();
    await obs.stop();
  }
  ok("two tabs on the same scene: when the first tab's take 1 is called off after OBS took its start, the take the second tab asked for meanwhile records as take 2, never take 1 again");

  // TOOLS-499: a script with a `# Title` line records under that project's folder, and its take numbers
  // count apart from the same scene of a script with no title (named after its first part).
  // TOOLS-498: All scenes, at the top of the rail, opens the Scenes page: a row per scene with its takes
  // and the best one; a row goes to that scene, and Close or Esc closes the page.
  obs = await startObsStandin({ port: OBS_PORT });
  const project = await browser.newContext(DESKTOP);
  await project.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const pp = await project.newPage();
  watch(pp);
  try {
    const TITLED = `# Melapress Black Friday\n\n${SCRIPT}`;
    await open(pp, TITLED);
    await toSection(pp, 2);
    await tagIs(pp, "S2 · T1");
    const paths = [];
    for (const n of [1, 2]) {
      await pp.keyboard.press("r");
      await obsUntil(() => obs.record.active, `OBS records take ${n}`);
      paths.push(obs.record.path);
      await until(pp, () => document.querySelector(".rec-light").dataset.state === "recording");
      await pp.keyboard.press("r");
      await obsUntil(() => !obs.record.active, `take ${n} stops`);
      await until(pp, () => document.querySelector(".rec-light").dataset.state === "idle");
    }
    assert.deepEqual(paths, [1, 2].map((n) => `D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-0${n}.mkv`), "the takes record under the project's folder");
    const highest = JSON.parse(await pp.evaluate(() => localStorage.getItem("prompter-takes"))).highest;
    assert.deepEqual(highest, { "melapress-black-friday/02-second-part": 2 }, "the take book counts per project and scene");
    // Take 1 becomes the best: picked on the rail, then starred.
    await pp.mouse.move(4, 450);
    await until(pp, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await pp.locator('.rail-take[data-take="1"]').click();
    await pp.locator(".rec-light").hover();
    await pp.locator(".rec-star").click();
    await until(pp, () => document.querySelector('.rail-take[data-take="1"]').dataset.best === "true");
    ok("a script with a # title line records its takes under the project's folder (melapress-black-friday/02-second-part/…), counted per project and scene");

    // The Scenes page, from the rail's All scenes button.
    await pp.mouse.move(4, 450);
    await until(pp, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    assert.equal(await pp.locator(".rec-rail .rail-all").textContent(), "All scenes", "the rail's first button");
    assert.equal(await pp.evaluate(() => document.querySelector(".rec-rail").firstElementChild.className), "rail-all", "at the top of the rail");
    await pp.locator(".rail-all").click();
    await until(pp, () => document.querySelector(".scenes-page").open);
    const page = await pp.evaluate(() => {
      const d = document.querySelector(".scenes-page");
      const text = (el, sel) => el.querySelector(sel)?.textContent ?? null;
      return {
        title: text(d, "h2"),
        sum: text(d, ".scenes-sum"),
        rows: [...d.querySelectorAll(".scene-row")].map((r) => [text(r, ".scene-tag"), text(r, ".scene-name"), r.querySelectorAll(".scene-dot").length, text(r, ".scene-count"), text(r, ".scene-best"), text(r, ".scene-none"), r.getAttribute("aria-current")]),
        label: d.querySelectorAll(".scene-row")[2].getAttribute("aria-label"),
        none: d.querySelectorAll(".scene-row")[0].getAttribute("aria-label"),
        best: [...d.querySelectorAll(".scene-row")[2].querySelectorAll(".scene-dot")].map((dot) => dot.hasAttribute("data-best")),
        focus: document.activeElement?.dataset.i ?? null,
        modal: d.matches(":modal"),
      };
    });
    assert.deepEqual(page.rows, [
      ["INTRO", null, 0, null, null, "—", "false"],
      ["S1", "FIRST PART", 0, null, null, "—", "false"],
      ["S2", "SECOND PART", 2, "2 takes", "★ T1", null, "true"],
      ["S3", "LAST PART", 0, null, null, "—", "false"],
    ], "a row per scene: its tag, name, a dot per take, the count and the best take; a dash with no takes");
    assert.deepEqual([page.title, page.sum, page.modal], ["Scenes", "4 scenes · 2 takes", true]);
    assert.deepEqual(page.best, [true, false], "the best take's dot is gold");
    assert.equal(page.label, "Go to scene 2, SECOND PART: 2 takes, the best is take 1");
    assert.equal(page.none, "Go to INTRO: no takes yet");
    assert.equal(page.focus, "2", "the current scene's row has focus");
    assert.equal(await pp.evaluate(() => document.querySelector(".scenes-foot").innerText.trim()), "Esc also closes. ★ is the favourite take.", "with a mouse the foot says Esc closes");
    // No border, ring or edge band on the page, its rows or its buttons (focus shows as a fill).
    const lines = await pp.evaluate(() => [".scenes-page", ".scenes-head", ".scenes-foot", ".scene-row", ".scenes-close"].map((sel) => {
      const cs = getComputedStyle(document.querySelector(sel));
      return [sel, cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth, cs.outlineStyle];
    }));
    for (const [sel, ...w] of lines) assert.deepEqual(w, ["0px", "0px", "0px", "0px", "none"], `${sel} has no border or ring`);
    await pp.keyboard.press("ArrowDown"); // keyboard use: a row shows focus as a fill
    const closeIdle = await pp.evaluate(() => getComputedStyle(document.querySelector(".scenes-close")).backgroundColor);
    for (let i = 0; i < 5 && !(await pp.evaluate(() => document.activeElement?.matches(".scenes-close"))); i++) await pp.keyboard.press("Shift+Tab"); // each row is a tab stop: back up the list to Close
    const closeLook = await pp.evaluate(() => { const el = document.activeElement; const cs = getComputedStyle(el); return [el.className, cs.outlineStyle, cs.backgroundColor]; });
    assert.equal(closeLook[0], "btn scenes-close", "Shift+Tab from the list reaches Close");
    assert.equal(closeLook[1], "none", "no focus ring on Close");
    assert.notEqual(closeLook[2], closeIdle, "a focused Close is filled");
    await pp.keyboard.press("Tab");
    const focusLook = await pp.evaluate(() => { const el = document.activeElement; const cs = getComputedStyle(el); return [el.className, cs.outlineStyle, cs.backgroundColor]; });
    assert.equal(focusLook[0], "scene-row");
    assert.equal(focusLook[1], "none", "no focus ring on a row");
    assert.notEqual(focusLook[2], "rgba(0, 0, 0, 0)", "a focused row is filled");
    await shot(pp, "record-scenes-page-desktop");
    // A row goes to its scene and closes the page.
    await pp.locator('.scene-row[data-i="1"]').click();
    await until(pp, () => !document.querySelector(".scenes-page").open);
    await tagIs(pp, "S1 · T1");
    assert.equal(await pp.evaluate(() => document.querySelector('.rail-go[aria-current="true"]').textContent), "S1", "the script is at scene 1");
    await until(pp, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10 || document.querySelector(".rec-rail").matches(":hover"));
    // From the keyboard: Enter on All scenes opens it, R does nothing while it shows, Esc closes it and focus goes to the light.
    await pp.mouse.move(683, 450);
    await pp.locator(".rail-all").focus();
    await pp.keyboard.press("Enter");
    await until(pp, () => document.querySelector(".scenes-page").open);
    assert.equal(await pp.evaluate(() => document.activeElement?.dataset.i), "1", "the row of the scene now at the reading line has focus");
    await pp.keyboard.press("r");
    await pp.waitForTimeout(300);
    assert.equal(obs.requests("StartRecord").length, 2, "R records nothing while the Scenes page shows");
    await pp.keyboard.press("Escape");
    await until(pp, () => !document.querySelector(".scenes-page").open);
    await until(pp, () => document.activeElement === document.querySelector(".rec-light"));
    await until(pp, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 10);
    // Close closes it too.
    await pp.locator(".rail-all").focus();
    await pp.keyboard.press("Enter");
    await until(pp, () => document.querySelector(".scenes-page").open);
    await pp.locator(".scenes-close").click();
    await until(pp, () => !document.querySelector(".scenes-page").open);
    ok("All scenes at the top of the rail opens the Scenes page: a row per scene with its tag, name, take dots, take count and best take (★ T1), a dash with none, no borders; a row goes to that scene; Esc (focus back on the light) or Close closes it; R records nothing meanwhile");

    // During a take, Enter on the row the page opens on (the scene already at the reading line) keeps the take going.
    await pp.keyboard.press("r");
    await until(pp, () => document.querySelector(".rec-light").dataset.state === "recording");
    await obsUntil(() => obs.record.active, "OBS records");
    const stops = obs.requests("StopRecord").length;
    await pp.locator(".rail-all").focus();
    await pp.keyboard.press("Enter");
    await until(pp, () => document.querySelector(".scenes-page").open);
    await pp.keyboard.press("Enter");
    await until(pp, () => !document.querySelector(".scenes-page").open);
    await pp.waitForTimeout(300);
    assert.equal(obs.record.active, true, "the take goes on");
    assert.equal(obs.requests("StopRecord").length, stops, "no stop sent");
    await until(pp, () => document.activeElement === document.querySelector(".rec-light"));
    await pp.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "R stops it");
    await until(pp, () => document.querySelector(".rec-light").dataset.state === "idle");
    // Many takes: the takes wrap, the scene's name keeps its room.
    await pp.evaluate(() => {
      const book = JSON.parse(localStorage.getItem("prompter-takes"));
      for (const v of Object.values(book.videos)) for (const [key, scene] of Object.entries(v.scenes)) if (key.endsWith("02-second-part")) scene.takes = Array.from({ length: 30 }, (_, i) => i + 1);
      localStorage.setItem("prompter-takes", JSON.stringify(book));
    });
    await pp.locator(".rail-all").focus();
    await pp.keyboard.press("Enter");
    await until(pp, () => document.querySelector(".scenes-page").open);
    const many = await pp.evaluate(() => { const r = document.querySelector('.scene-row[data-i="2"]'); return [r.querySelectorAll(".scene-dot").length, r.querySelector(".scene-name").clientWidth]; });
    assert.equal(many[0], 30);
    assert.ok(many[1] > 40, `the name keeps its room beside 30 takes: ${many[1]}px`);
    await pp.keyboard.press("Escape");
    await until(pp, () => !document.querySelector(".scenes-page").open);
    ok("during a take, Enter on the Scenes page's own row keeps the take going; with 30 takes the scene's name keeps its room");

    // The same scenes in a script with no title (and no file name): named after its first part (TOOLS-499,
    // Lex: "It goes in scenes, but it doesn't get the title of the video"), numbered on its own.
    await open(pp);
    await toSection(pp, 2);
    await tagIs(pp, "S2 · T1");
    assert.equal(await pp.locator(".rec-light").getAttribute("aria-label"), "Record scene 2, take 1", "a project's takes are counted apart");
    await pp.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records");
    assert.equal(obs.record.path, "D:\\Stream\\first-part\\02-second-part\\scene-02-second-part-take-01.mkv", "no title: the folder of its first part, never `scenes`");
    await pp.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "it stops");
    ok("a script with no title and no file name records under its first part's name (first-part/), never `scenes`, with its own take numbers");

    // The demo records in a folder of its own, never beside a real video's.
    // The demo opens with a PREP part, so its scene 2 is its fourth section.
    await pp.goto(`${base}#demo`);
    await until(pp, () => /EYES ON THE LENS/.test(document.querySelectorAll(".section")[3]?.textContent || ""));
    await toSection(pp, 3);
    await tagIs(pp, "S2 · T1");
    await pp.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records the demo's take");
    assert.match(obs.record.path, /^D:\\Stream\\prompter-demo\\02-[\w-]+\\scene-02-[\w-]+-take-01\.mkv$/, "the demo's folder");
    await pp.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "it stops");
    ok("the demo records under prompter-demo/");

    // Lex's script files are all called prompter.md: that file name names no video, so the takes go under
    // the script's first part, never a `prompter/` folder every video would share.
    await pp.goto(base);
    await pp.locator(".file-input").setInputFiles({ name: "prompter.md", mimeType: "text/markdown", buffer: Buffer.from(SCRIPT) });
    await pp.locator(".section").first().waitFor();
    await toSection(pp, 2);
    await tagIs(pp, "S2 · T1"); // the same scenes as the untitled script above: its take 1 shows, R records take 2
    await pp.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records the file's take");
    assert.equal(obs.record.path, "D:\\Stream\\first-part\\02-second-part\\scene-02-second-part-take-02.mkv", "prompter.md: the first part's folder");
    await pp.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "it stops");
    // The files popover says where: the folder named after the first part.
    await until(pp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to D:\\Stream\\first-part\\.");
    ok("a script opened from a file called prompter.md records under its first part (first-part/), never prompter/, and the files popover says where");

    // TOOLS-499: the script the person's agent shows with the video's title records under that title, as
    // Lex's scripts (no # title line, every file named prompter.md) come to the Prompter.
    if (mode === "wrangler") {
      await open(pp);
      const agent = await linkAgent(pp);
      const shown = await agent("tools/call", { name: "show_script", arguments: { markdown: SCRIPT, title: "Black Friday hosting stack" } });
      assert.equal(shown.isError, undefined, "show_script opens it");
      await until(pp, () => /[#&]n=Black(%20|\+)Friday/.test(location.hash), "the address keeps the title, so a reload keeps the folder");
      await toSection(pp, 2);
      await tagIs(pp, "S2 · T1");
      await pp.keyboard.press("r");
      await obsUntil(() => obs.record.active, "OBS records the agent's script");
      assert.equal(obs.record.path, "D:\\Stream\\black-friday-hosting-stack\\02-second-part\\scene-02-second-part-take-01.mkv", "the video's title names the folder");
      await pp.keyboard.press("r");
      await obsUntil(() => !obs.record.active, "it stops");
      assert.equal(await pp.evaluate(() => document.querySelector(".obs-mark-folder").textContent), "Takes save to D:\\Stream\\black-friday-hosting-stack\\.", "named: no hint");
      ok("show_script with the video's title: its takes record under black-friday-hosting-stack/, and the address keeps the title (&n=)");

      // The same script opened later from Lex's prompter.md file keeps the title its agent gave.
      await pp.goto(base);
      await pp.locator(".file-input").setInputFiles({ name: "prompter.md", mimeType: "text/markdown", buffer: Buffer.from(SCRIPT) });
      await pp.locator(".section").first().waitFor();
      await toSection(pp, 2);
      await tagIs(pp, "S2 · T1");
      await pp.keyboard.press("r");
      await obsUntil(() => obs.record.active, "OBS records the file's take");
      assert.equal(obs.record.path, "D:\\Stream\\black-friday-hosting-stack\\02-second-part\\scene-02-second-part-take-02.mkv", "prompter.md never replaces the agent's title");
      await pp.keyboard.press("r");
      await obsUntil(() => !obs.record.active, "it stops");
      ok("the same script opened later from a file called prompter.md keeps the title its agent gave (black-friday-hosting-stack/, take 2)");
    }
  } finally {
    await project.close();
    await obs.stop();
  }

  // The Scenes page on a phone: it fits the screen (no sideways scroll) and its rows are 44px targets.
  obs = await startObsStandin({ port: OBS_PORT });
  const phonePage = await browser.newContext(MOBILE);
  await phonePage.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const ph = await phonePage.newPage();
  watch(ph);
  try {
    await open(ph, SCRIPT.replace("2 · SECOND PART", "2 · A SECOND PART WITH A VERY LONG NAME THAT NEVER ENDS").replace("INTRO", "BEHIND THE SCENES"));
    await toSection(ph, 2);
    await tagIs(ph, "S2 · T1");
    await ph.locator(".rec-rail").tap({ position: { x: 20, y: 422 } });
    await until(ph, () => document.querySelector(".rec-rail").getBoundingClientRect().width === 160);
    await ph.locator(".rail-all").tap();
    await until(ph, () => document.querySelector(".scenes-page").open);
    const fit = await ph.evaluate(() => {
      const d = document.querySelector(".scenes-page");
      const rows = [...d.querySelectorAll(".scene-row")];
      return {
        page: document.documentElement.scrollWidth <= innerWidth,
        dialog: d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth,
        rows: rows.every((r) => r.getBoundingClientRect().height >= 44 && r.scrollWidth <= r.clientWidth),
        close: document.querySelector(".scenes-close").getBoundingClientRect().height >= 44,
        allBtn: document.querySelector(".rail-all").getBoundingClientRect().height >= 44,
        whole: [rows[0].querySelector(".scene-tag").textContent, rows[0].querySelector(".scene-tag").scrollWidth <= rows[0].querySelector(".scene-tag").clientWidth],
        esc: getComputedStyle(d.querySelector(".scenes-esc")).display,
        foot: d.querySelector(".scenes-foot").innerText.trim(),
      };
    });
    assert.deepEqual(fit, { page: true, dialog: true, rows: true, close: true, allBtn: true, whole: ["BEHIND THE SCENES", true], esc: "none", foot: "★ is the favourite take." }, "fits a phone with 44px targets; a scene with no number shows its whole name; no Esc hint on a touch screen");
    await shot(ph, "record-scenes-page-mobile");
    await ph.locator('.scene-row[data-i="3"]').tap();
    await until(ph, () => !document.querySelector(".scenes-page").open);
    await tagIs(ph, "S3 · T1");
  } finally {
    await phonePage.close();
    await obs.stop();
  }
  ok("the Scenes page fits a phone (no sideways scroll, a long name cut, a scene with no number shown whole), its rows, Close and All scenes are 44px targets, and a tap on a row goes there");

  // OBS on another computer or port (TOOLS-541): the address typed by the OBS dot is kept on this device and
  // the link connects there afresh; an address that does not read is kept in the box, marked, and not used;
  // an address where nothing answers says so, with the address; the browser's refusal says so too.
  {
    const elsewhere = await startObsStandin({ port: 0 });
    const gone = await startObsStandin({ port: 0 });
    const free = gone.port;
    await gone.stop(); // nothing answers on this port any more
    const ctx = await browser.newContext(DESKTOP);
    await ctx.addInitScript(() => localStorage.setItem("prompter-obs", "on"));
    const page = await ctx.newPage();
    watch(page);
    const status = () => page.evaluate(() => document.querySelector("#obs-pop .obs").closest(".row").querySelector(".s").textContent);
    try {
      // With OBS on, the paste window's camera cue line leads to CamFrame's switch under Saves to.
      await page.goto(base);
      await page.locator('.empty [data-action="paste"]').click();
      await page.locator(".paste-dialog[open]").waitFor();
      assert.equal(await page.locator(".cue-off").textContent(), "Camera cues show here when CamFrame is connected: turn on CamFrame under Saves to, by the record light, and open CamFrame with its Prompter link on.", "OBS on: the way to CamFrame's switch starts at Saves to");
      await page.keyboard.press("Escape");
      await page.locator(".paste-dialog[open]").waitFor({ state: "detached" });
      await open(page);
      await page.locator(".rec-light").hover();
      await page.locator("#saves-btn").waitFor({ state: "visible" }); // the Saves to line it names shows by the record light
      await page.mouse.move(700, 300);
      await obsPop(page);
      assert.equal(await page.locator(".obs-addr").isHidden(), false, "the address box shows while OBS is on");
      await page.locator("#obs-address").fill(`127.0.0.1:${elsewhere.port}`);
      await page.keyboard.press("Tab");
      await until(page, () => document.querySelector("#obs-pop .obs").dataset.state === "on", undefined, 10_000);
      await obsUntil(() => elsewhere.clients() === 1, "the page reaches OBS at the address typed");
      assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs-address")), `127.0.0.1:${elsewhere.port}`, "the address is kept on this device");
      assert.equal(await status(), "Connected");

      // Focus has left the box by the time it is turned down, so the status line reads the reason out, once.
      await page.evaluate(() => {
        window.said = [];
        const el = document.querySelector(".status");
        new MutationObserver(() => { if (el.textContent) window.said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
      });
      await page.locator("#obs-address").fill("not an address:");
      await page.keyboard.press("Tab");
      await until(page, () => window.said.includes("OBS address not used: type an address like 192.168.1.20:4455."));
      await page.waitForTimeout(300); // fixed wait on purpose: a second read-out would show nothing to wait for, so give it time to come
      assert.equal(await page.evaluate(() => window.said.filter((t) => t.startsWith("OBS address not used")).length), 1, "read out once");
      assert.equal(await page.locator("#obs-address").getAttribute("aria-invalid"), "true", "an address that does not read is marked");
      assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs-address")), `127.0.0.1:${elsewhere.port}`, "and not used");
      assert.equal(await page.locator("#obs-pop .obs").getAttribute("data-state"), "on", "the link stays where it was");
      // Why, in words under the box (not only in a hint on hover), tied to the box for screen readers; marked by a
      // tinted fill, never a ring.
      const hint = page.locator("#obs-address-hint");
      assert.equal(await hint.isVisible(), true, "the reason shows under the box");
      assert.equal(await hint.textContent(), "Not used: type an address like 192.168.1.20:4455");
      assert.equal(await page.locator("#obs-address").getAttribute("aria-describedby"), "obs-address-hint", "the box points to it");
      const look = await page.locator("#obs-address").evaluate((el) => {
        const s = getComputedStyle(el);
        const plain = document.createElement("input");
        el.after(plain);
        const base = getComputedStyle(plain).backgroundColor;
        plain.remove();
        return { ring: s.boxShadow, fill: s.backgroundColor, base };
      });
      assert.equal(look.ring, "none", "no ring around a bad address");
      assert.notEqual(look.fill, look.base, "a tinted fill marks it instead");
      await shot(page, "record-obs-address-invalid");

      await page.locator("#obs-address").fill(`127.0.0.1:${free}`);
      await page.keyboard.press("Tab");
      assert.equal(await page.locator("#obs-address").getAttribute("aria-invalid"), null, "a good address clears the mark");
      assert.equal(await page.locator("#obs-address-hint").isVisible(), false, "and its reason");
      await obsUntil(() => elsewhere.clients() === 0, "the old connection is let go");
      await until(page, () => document.querySelector("#obs-pop .obs").dataset.state === "lost", undefined, 10_000);
      assert.equal(await status(), `Not found at 127.0.0.1:${free}`, "not found, with the address");
      assert.ok((await page.locator(".rec-light").getAttribute("title")).includes(`127.0.0.1:${free}`), "the light's hint names the address");
      await shot(page, "record-obs-address-not-found");

      await page.locator("#obs-address").fill("");
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => localStorage.getItem("prompter-obs-address")), null, "an empty box is this computer again");
      assert.equal(await page.locator("#obs-address").getAttribute("placeholder"), "127.0.0.1:4455");

      // CamFrame's switch is in the files popover now, under Saves to (Lex: OBS's popover is for recording).
      await closePops(page);
      assert.equal(await page.locator("#obs-pop .camframe").count(), 0, "CamFrame is not in OBS's popover");
      await page.locator(".saves").click();
      await page.locator("#files-pop:popover-open .camframe").waitFor();
      assert.equal(await page.locator("#files-pop .camframe").getAttribute("aria-pressed"), "false");
    } finally {
      await ctx.close();
      await elsewhere.stop();
    }

    // The browser refused this page's local network access: the link says so in place of "not found".
    const denied = await browser.newContext(DESKTOP);
    await denied.addInitScript((port) => {
      localStorage.setItem("prompter-obs", "on");
      localStorage.setItem("prompter-obs-address", `127.0.0.1:${port}`);
      navigator.permissions.query = async () => ({ state: "denied", onchange: null });
    }, free);
    const dp = await denied.newPage();
    watch(dp);
    try {
      await open(dp);
      await until(dp, () => document.querySelector("#obs-pop .obs").dataset.state === "lost", undefined, 10_000);
      await obsPop(dp);
      assert.equal(await dp.evaluate(() => document.querySelector("#obs-pop .obs").closest(".row").querySelector(".s").textContent), "Blocked by the browser");
      assert.equal(await dp.locator("#obs-address").inputValue(), `127.0.0.1:${free}`, "the kept address is shown in the box");
      await closePops(dp);
      assert.ok((await dp.locator(".rec-light").getAttribute("title")).startsWith("Browser blocked OBS"), "the light says the browser blocked it");
    } finally {
      await denied.close();
    }

    // The browser's answer changes while the page is open (asked, then said no): not found turns into blocked,
    // and that is read out once.
    const later = await browser.newContext(DESKTOP);
    await later.addInitScript((port) => {
      localStorage.setItem("prompter-obs", "on");
      localStorage.setItem("prompter-obs-address", `127.0.0.1:${port}`);
      window.access = [];
      navigator.permissions.query = async () => { const status = { state: "prompt", onchange: null }; window.access.push(status); return status; };
      window.said = [];
      addEventListener("DOMContentLoaded", () => {
        const el = document.querySelector(".status");
        new MutationObserver(() => { if (el.textContent) window.said.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
      });
    }, free);
    const lp = await later.newPage();
    watch(lp);
    try {
      await open(lp);
      await until(lp, () => document.querySelector("#obs-pop .obs").dataset.state === "lost", undefined, 10_000);
      await until(lp, () => window.said.includes("OBS link: OBS not found."));
      await lp.evaluate(() => { for (const status of window.access) { status.state = "denied"; status.onchange?.(); } });
      await until(lp, () => window.said.includes("OBS link: the browser blocked it."));
      await lp.waitForTimeout(300); // fixed wait on purpose: a second read-out would show nothing to wait for, so give it time to come
      assert.equal(await lp.evaluate(() => window.said.filter((t) => t === "OBS link: the browser blocked it.").length), 1, "read out once");
      await obsPop(lp);
      assert.equal(await lp.evaluate(() => document.querySelector("#obs-pop .obs").closest(".row").querySelector(".s").textContent), "Blocked by the browser");
    } finally {
      await later.close();
    }
  }
  ok("OBS on another address: the address typed by the OBS dot is kept on this device and the link connects there afresh; a bad address is marked and not used; nothing at the address says Not found at that address; an empty box is this computer again; a browser refusal says Blocked by the browser; CamFrame's switch is under Saves to");

  }

  assert.deepEqual(errors, [], errors.join("\n"));
  ok(part ? `no page or console errors (${part})` : "no page or console errors");
  return { checks, screenshots };
}
