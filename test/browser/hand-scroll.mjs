// TOOLS-466 (Lex, 2026-11-27: "Follow where I am reading now"): after a scroll by hand (the wheel, the
// keys, a clicker or the scrollbar) Follow my voice never pulls the page back. It goes on from the line at
// the reading line, and that line is the one marked as being read (pure white): the reading line itself is
// the marker, with no arrow.
// Two ways the page was pulled back, each tried here:
// - A hand scroll that ended while the voice's own move was still under way (keys, scrollbar) was taken for
//   the voice's move and ignored, so the next words read at the old place moved the page back there.
// - The phrase being heard when the reader scrolled (the speech service sends all of it again with every
//   new word) was followed again from the new place, and its old words jumped back to where they were said.
import assert from "node:assert/strict";
import { dock, openPasted, recorder, spokenAtLine, waitForScrollStop } from "../suite-kit.mjs";
import { SPEECH_STUB } from "./page.mjs";

// Four short sections of five lines, every line with words of its own, so each heard phrase names one place.
const SCRIPT = `### **INTRO · 00:00**

Alpha rivers cross the valley.
Bravo mountains stand alone.
Charlie forests hide small birds.
Delta lakes reflect bright clouds.
Echo canyons repeat every shout.

### **1 · MIDDLE · 01:00**

Foxtrot meadows bloom each spring.
Golf islands drift far away.
Hotel bridges join both banks.
India deserts burn at noon.
Juliet glaciers carve deep grooves.

### **2 · LATER · 02:00**

Kilo volcanoes sleep for ages.
Lima harbours shelter fishing boats.
Mike orchards drop ripe apples.
November storms shake old windows.
Oscar lanterns glow through fog.

### **3 · END · 03:00**

Papa gardens grow sweet herbs.
Quebec towers watch the square.
Romeo trains rush past fields.
Sierra rivers widen near towns.
Tango dancers spin in circles.
`;
const LINES = SCRIPT.split("\n").filter((l) => /^[A-Z][a-z]+ /.test(l));
// One long line that wraps over several rows.
const LONG = "Amber beacons guide weary sailors past jagged reefs while copper gulls circle above silent harbours, "
  + "violet sunsets paint distant cliffs, crimson kites dance over sandy dunes, emerald waves crash against ancient piers, "
  + "golden lanterns flicker beside quiet taverns and patient fishermen mend tangled nets before dawn arrives.";
const LONG_WORDS = LONG.replace(/[^A-Za-z ]/g, "").split(" ");
const LONG_SCRIPT = `### **INTRO · 00:00**\n\nAlpha rivers cross the valley.\n\n${LONG}\n\nOmega bells ring softly tonight.\n`;
const spoken = (k) => LINES[k].toLowerCase().replace(/[^a-z ]/g, "");

// The suite runs as three parts that `kit specs` can run side by side (all of it, in order, without `part`).
export const parts = ["early", "letting-go", "late"];

export async function run({ browser, base, out, part }) {
  const on = (name) => !part || part === name;
  const { checks, screenshots, ok, shot } = recorder(out, "hand-scroll");

  // A fresh tab with the script open and Follow my voice on, the mouse resting over the script.
  const start = async ({ reducedMotion = "no-preference", script = SCRIPT, sections = 4 } = {}) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion });
    await context.addInitScript(() => localStorage.setItem("prompter-voice-ok", "yes"));
    await context.addInitScript(SPEECH_STUB);
    const page = await context.newPage();
    await openPasted(page, base, script);
    await page.locator(".section").nth(sections - 1).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.locator("#voice-btn").click();
    assert.equal(await page.locator("#voice-btn").getAttribute("data-state"), "on");
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(683, 500);
    return { context, page };
  };
  const say = (page, text, interim = false) => page.evaluate(([t, i]) => window.__speech.say(t, i), [text, interim]);
  const cur = (page) => page.evaluate(() => document.querySelector(".cur")?.textContent ?? null);
  // Read the lines up to `k` aloud, one final result each: the voice marks line k + 1 and brings it to the line.
  const readTo = async (page, k) => {
    for (let i = 0; i <= k; i++) await say(page, spoken(i));
    await page.waitForFunction((t) => document.querySelector(".cur")?.textContent === t, LINES[k + 1]);
  };
  const index = (text) => LINES.indexOf(text);
  // Until line `text` is the one marked as being read (3 s at most).
  const marked = async (page, text, why) => {
    try { await page.waitForFunction((t) => document.querySelector(".cur")?.textContent === t, text, { timeout: 3000 }); }
    catch { assert.equal(await cur(page), text, why); }
  };
  // Where word `w` of the line being read sits from the reading line.
  const wordFromLine = (page, w) => page.evaluate((word) => {
    const t = document.querySelector(".cur").firstChild;
    const i = t.textContent.indexOf(word);
    const r = document.createRange();
    r.setStart(t, i);
    r.setEnd(t, i + word.length);
    const box = r.getBoundingClientRect();
    const y = document.querySelector(".reading-line").getBoundingClientRect().top;
    return { top: box.top - y, bottom: box.bottom - y };
  }, w);
  const layout = (page, value) => page.evaluate((v) => {
    const r = document.querySelector(`input[name="layout"][value="${v}"]`);
    r.checked = true;
    r.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  const show = (page, value) => page.evaluate((v) => {
    const input = document.querySelector(`input[name="show"][value="${v}"]`);
    input.checked = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  // After the hand scroll: the page stays where the reader put it, the line there is the one marked, and
  // reading that line moves on to the next one.
  const goesOnFromHere = async (page, here, kind) => {
    assert.equal(await spokenAtLine(page), here, `${kind}: the page stays where the reader scrolled to`);
    assert.equal(await cur(page), here, `${kind}: the line at the reading line is the one being read (the marker)`);
    await say(page, spoken(index(here)));
    await marked(page, LINES[index(here) + 1], `${kind}: reading the line at the reading line marks the next one`);
    await waitForScrollStop(page);
    assert.equal(await spokenAtLine(page), LINES[index(here) + 1], `${kind}: reading on from there moves to the next line`);
  };

  // The wheel, scrolling back up while a phrase is still being heard.
  if (on("early")) {
  {
    const { context, page } = await start();
    try {
      await readTo(page, 2); // the voice is on line 3, Delta
      await say(page, "delta lakes reflect", true);
      await waitForScrollStop(page);
      // Snap to the line: each wheel click goes one line, so two clicks go back two lines.
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(300);
      await page.mouse.wheel(0, -240);
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) >= 0 && index(here) < 2, `the wheel went back up to an earlier line (${here})`);
      await marked(page, here, "after the hand scroll, the line at the reading line is the one being read");
      // The same phrase goes on with one more word: its words were said at Delta, before the scroll.
      await say(page, "delta lakes reflect bright", true);
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), here, "the wheel: the phrase heard before the scroll does not pull the page back");
      await say(page, "delta lakes reflect bright");
      await waitForScrollStop(page);
      await goesOnFromHere(page, here, "the wheel");
      await shot(page, "after-wheel");
      ok("Follow my voice: after scrolling back with the wheel mid-phrase, the page is not pulled back; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // The keys (arrow up, pressed while the voice's own move is still under way).
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await say(page, spoken(5)); // the voice moves on to Golf, smoothly...
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp"); // ...and the reader goes back up at once
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the keys went back up to an earlier line (${here})`);
      await marked(page, here, "after the hand scroll, the line at the reading line is the one being read");
      // The start of the line after Golf: from Golf it is the next line, so the old place took it.
      await say(page, "hotel bridges");
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), here, "the keys: words of the old place do not pull the page back");
      await goesOnFromHere(page, here, "the keys");
      ok("Follow my voice: after scrolling with the arrow keys during the voice's own move, the page is not pulled back; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // Words heard while the keys still scroll (the browser's key scroll is smooth: a key press, then the
  // scroll): the voice marks its line but never moves the page under the reader.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await page.evaluate((t) => {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        window.scrollBy({ top: -3 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight), behavior: "smooth" });
        window.__speech.say(t); // Foxtrot, read at the old place, while the keys scroll up
      }, spoken(5));
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the keys went back up to an earlier line (${here})`);
      await marked(page, here, "words heard while the keys scrolled: the line at the reading line is the one being read");
      await goesOnFromHere(page, here, "words heard while the keys scroll");
      ok("Follow my voice: words heard while the keys still scroll do not move the page; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // The scrollbar (to the page, a scroll with no wheel, key or touch), dragged during the voice's own move.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate((t) => {
        window.__speech.say(t); // the voice moves on to Golf, smoothly...
        const root = document.documentElement;
        const down = { bubbles: true, clientX: root.clientWidth + 4, clientY: 300, button: 0 };
        root.dispatchEvent(new PointerEvent("pointerdown", down));
        root.dispatchEvent(new MouseEvent("mousedown", down));
        window.scrollBy(0, 4 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight)); // ...the thumb dragged further down
      }, spoken(5));
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) > 7, `the scrollbar went further down (${here})`);
      // The thumb is still held (a browser may end the scroll before it is let go), well over half a second
      // on: the place is not taken yet, so reading the line there does not move the page on to the next one.
      const heldAt = await page.evaluate(() => { window.dispatchEvent(new Event("scrollend")); return scrollY; });
      await page.waitForTimeout(800);
      await say(page, spoken(index(here)));
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), heldAt, "the scrollbar, still held: words heard do not move the page");
      await page.evaluate(() => {
        const root = document.documentElement;
        const up = { bubbles: true, clientX: root.clientWidth + 4, clientY: 300, button: 0 };
        root.dispatchEvent(new PointerEvent("pointerup", up));
        root.dispatchEvent(new MouseEvent("mouseup", up));
      });
      await marked(page, here, "the scrollbar let go: the line at the reading line is the one being read");
      await say(page, "hotel bridges");
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), here, "the scrollbar: words of the old place do not pull the page back");
      await goesOnFromHere(page, here, "the scrollbar");
      ok("Follow my voice: after a scrollbar drag during the voice's own move, the page is not pulled back; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // A scrollbar the page hears no press on (overlay scrollbars, Firefox): a scroll away from where the
  // voice's own move is going is the reader's.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate(async ([t, next]) => {
        window.__speech.say(t); // the voice moves on to Golf, smoothly...
        window.scrollBy({ top: -3 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight), behavior: "smooth" }); // ...the thumb dragged up
        await new Promise((r) => setTimeout(r, 60));
        window.__speech.say(next); // Golf read at the old place while the drag still moves
      }, [spoken(5), spoken(6)]);
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the unheard scrollbar went back up to an earlier line, words heard during it did not pull it back (${here})`);
      await marked(page, here, "a scrollbar with no press: the line at the reading line is the one being read");
      await goesOnFromHere(page, here, "a scrollbar with no press");
      ok("Follow my voice: after a scrollbar drag the page hears no press for, the page is not pulled back; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // The same unheard scrollbar dragged the way the voice's own move is going, stopping short of it, with a
  // line read meanwhile: the voice waits for its move to end instead of moving the page under the drag.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate(async ([t, next]) => {
        window.__speech.say(t); // two lines read at once: the voice moves on two lines, smoothly...
        window.scrollBy({ top: 0.5 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight), behavior: "smooth" }); // ...the thumb dragged half a line down
        await new Promise((r) => setTimeout(r, 60));
        window.__speech.say(next); // the next line read while the drag still moves
      }, [`${spoken(5)} ${spoken(6)}`, spoken(7)]);
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 7, `the drag that stopped short is where the page stays, words heard during it did not move the page on (${here})`);
      await marked(page, here, "a drag the voice's way: the line at the reading line is the one being read");
      await goesOnFromHere(page, here, "a drag the voice's way");
      ok("Follow my voice: a scrollbar dragged the way the voice is going, with no press heard, is not overtaken by words heard during it");
    } finally { await context.close(); }
  }

  // Lines read quickly, the next while the voice's own move is still going: it waits for that move to end
  // where it was going, then the page catches up with it.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate(async ([t, next]) => {
        window.__speech.say(t);
        await new Promise((r) => setTimeout(r, 60));
        window.__speech.say(next);
      }, [spoken(5), spoken(6)]);
      await marked(page, LINES[7], "the line after the two read is the one being read");
      await waitForScrollStop(page);
      await page.waitForTimeout(300);
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), LINES[7], "the page caught up with the line read during the voice's own move");
      ok("Follow my voice: a line read while its own move is still going is brought to the reading line once that move ends");
    } finally { await context.close(); }
  }

  // A scrollbar the page hears no press on, held still for a while (the browser says the scroll has ended
  // only once it is let go): words heard meanwhile never move the page.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await page.evaluate(() => {
        window.__holdEnd = true; // the thumb is still held: no scrollend yet
        document.addEventListener("scrollend", (e) => { if (window.__holdEnd) e.stopImmediatePropagation(); }, true);
        window.scrollBy(0, -3 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight));
      });
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the scrollbar went back up to an earlier line (${here})`);
      const heldAt = await page.evaluate(() => scrollY);
      await page.waitForTimeout(900); // held still for well over half a second
      await say(page, spoken(index(here)));
      await say(page, spoken(index(here) + 1));
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), heldAt, "the scrollbar held still with no press heard: words heard do not move the page");
      await page.evaluate(() => { window.__holdEnd = false; window.dispatchEvent(new Event("scrollend")); }); // let go
      await goesOnFromHere(page, here, "the scrollbar held still with no press heard");
      ok("Follow my voice: a scrollbar the page hears no press on, held still for a while, is not moved by words heard meanwhile; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // A scrollbar the page hears neither a press nor a release for, and whose scrollend never reaches the page:
  // the mouse moving with no button down ends the scroll by hand, and with no mouse at all, 10 s after the
  // last scroll does. (A thumb held still that long cannot be told from one let go: the page goes on.)
  for (const mouse of [true, false]) {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await page.evaluate(() => {
        document.addEventListener("scrollend", (e) => e.stopImmediatePropagation(), true); // never reaches the page
        window.scrollBy(0, -3 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight));
      });
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the scrollbar went back up to an earlier line (${here})`);
      if (mouse) {
        await page.waitForTimeout(700);
        await page.mouse.move(700, 520); // let go, and the mouse moves on
      } else await page.waitForTimeout(10500); // let go, the hand off the mouse
      await goesOnFromHere(page, here, `a scrollbar let go with no scrollend (${mouse ? "the mouse moves" : "no mouse"})`);
      ok(`Follow my voice: a scrollbar let go with no release and no scrollend heard goes on from the line at the reading line (${mouse ? "the mouse moves" : "no mouse, after 10 s"})`);
    } finally { await context.close(); }
  }

  }
  if (on("letting-go")) {
  // A scrollbar the page hears no press on, dragged the same way as the voice's own move and held short of
  // where that move was going: the move is over there, and a line read meanwhile does not move the page
  // under the held thumb once the move's 2 s are up; the page waits for the thumb to be let go.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      const heldAt = await page.evaluate(async (t) => {
        window.__holdEnd = true; // the thumb is still held: no scrollend yet
        document.addEventListener("scrollend", (e) => { if (window.__holdEnd) e.stopImmediatePropagation(); }, true);
        const from = scrollY;
        window.__speech.say(t); // Foxtrot read: the voice's own move to Golf begins
        for (let n = 0; scrollY === from && n < 60; n++) await new Promise((r) => requestAnimationFrame(r));
        window.scrollTo({ top: scrollY + 1, behavior: "instant" }); // the thumb takes over, the same way, and stops
        return scrollY;
      }, spoken(5));
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), heldAt, "the thumb stopped the voice's move short of where it was going");
      const here = await spokenAtLine(page);
      await say(page, spoken(6)); // Golf read while the thumb is held
      await page.waitForTimeout(2300); // past the voice's move's 2 s
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), heldAt, "a drag the voice's way held short: the line read meanwhile does not move the page under the thumb");
      await page.evaluate(() => { window.__holdEnd = false; window.dispatchEvent(new Event("scrollend")); }); // let go
      await goesOnFromHere(page, here, "a drag the voice's way held short");
      ok("Follow my voice: a scrollbar the page hears no press on, dragged the voice's way and held short of where its move was going, is not moved by a line read meanwhile; it goes on from the line at the reading line");
    } finally { await context.close(); }
  }

  // Paragraphs: the next line read is on the same row, so the voice's move asks for no scroll at all. The
  // line after it, on the next row, is brought at once, never only once 2 s are up.
  {
    const { context, page } = await start();
    try {
      await layout(page, "paragraphs");
      const k = await page.evaluate((lines) => {
        const top = (i) => [...document.querySelectorAll(".script [data-k]")].find((el) => el.textContent === lines[i]).getBoundingClientRect().top;
        for (let i = 1; i + 2 < lines.length; i++) if (top(i) === top(i + 1) && top(i + 2) > top(i + 1)) return i;
        return -1;
      }, LINES);
      assert.ok(k > 0, "in Paragraphs two lines share a row and the next starts a new one");
      await readTo(page, k - 1); // the voice marks line k and brings its row to the reading line
      await waitForScrollStop(page);
      const before = await page.evaluate(() => scrollY);
      await say(page, spoken(k)); // line k + 1, on the same row: nothing to scroll
      await page.waitForTimeout(80);
      await say(page, spoken(k + 1)); // line k + 2, on the next row
      await marked(page, LINES[k + 2], "the line on the next row is the one being read");
      await page.waitForTimeout(1200);
      const early = await page.evaluate(() => scrollY);
      await waitForScrollStop(page);
      assert.ok(early > before, "the next row is on its way to the reading line well before 2 s");
      assert.equal(early, await page.evaluate(() => scrollY), "the next row reached the reading line well before 2 s");
      ok("Follow my voice: in Paragraphs, a line read on the same row asks for no scroll and the next row comes at once");
    } finally { await context.close(); }
  }

  // A wheel turned up at the top scrolls nothing, then the mouse moves at once: the scroll by hand still
  // lasts half a second after that wheel turn, so a line read in that moment does not move the page.
  {
    const { context, page } = await start();
    try {
      const top = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, -240);
      await page.mouse.move(700, 520);
      await say(page, spoken(0)); // the voice marks line 1, which would move the page
      await page.waitForTimeout(250);
      assert.equal(await page.evaluate(() => scrollY), top, "a mouse move right after the wheel turn does not end the scroll by hand");
      await waitForScrollStop(page);
      ok("Follow my voice: a mouse move right after a wheel turn at the top does not end the scroll by hand early");
    } finally { await context.close(); }
  }

  // Reduced motion: the voice's own move is a jump, at the place before its scroll event comes. That jump is
  // never taken for a scroll by hand, so the rest of the phrase still moves the page on.
  {
    const { context, page } = await start({ reducedMotion: "reduce" });
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await page.evaluate(async ([one, two]) => {
        window.__holdEnd = true; // the jump's scrollend comes late
        document.addEventListener("scrollend", (e) => { if (window.__holdEnd) e.stopImmediatePropagation(); }, true);
        const from = scrollY;
        window.__speech.say(one, true); // Foxtrot heard, not finished: the page jumps to Golf
        for (let n = 0; scrollY === from && n < 60; n++) await new Promise((r) => requestAnimationFrame(r));
        for (let n = 0; n < 3; n++) await new Promise((r) => requestAnimationFrame(r)); // its scroll event has come
        window.__speech.say(two, true); // the same phrase goes on through Golf before the jump's scrollend
        window.__holdEnd = false;
        window.dispatchEvent(new Event("scrollend"));
      }, [spoken(5), `${spoken(5)} ${spoken(6)}`]);
      await marked(page, LINES[7], "the rest of the phrase marks the line after Golf");
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), LINES[7], "with reduced motion the voice's jump is not a scroll by hand: the page goes on");
      ok("Follow my voice: with reduced motion its own jump is never taken for a scroll by hand");
    } finally { await context.close(); }
  }

  // Home or End on a Reading look slider changes that setting, never scrolls the page: pressed during the voice's
  // own move, the line being read still comes to the reading line.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await page.evaluate(() => { document.querySelector("#look-pop").showPopover(); document.querySelector("#line-height").focus(); });
      await page.evaluate(async (t) => {
        const from = scrollY;
        window.__speech.say(t); // Foxtrot read: the voice's own move to Golf begins
        for (let n = 0; scrollY === from && n < 60; n++) await new Promise((r) => requestAnimationFrame(r));
      }, spoken(5));
      await page.keyboard.press("End"); // before that move ends
      assert.equal(await page.locator("#line-height").inputValue(), "200", "End moved the slider to its end");
      await waitForScrollStop(page);
      await page.waitForTimeout(700);
      await waitForScrollStop(page);
      assert.deepEqual([await spokenAtLine(page), await cur(page)], [LINES[6], LINES[6]], "End on a slider during the voice's move: the line being read comes to the reading line");
      ok("Follow my voice: Home or End on a Reading look slider during the voice's own move changes the setting and still brings the line being read to the reading line");
    } finally { await context.close(); }
  }

  // A wheel turn up at the very top scrolls nothing, so no scroll end comes: half a second on, the page
  // follows the voice again.
  {
    const { context, page } = await start();
    try {
      assert.equal(await page.evaluate(() => scrollY), 0, "the script opens at the top");
      await page.mouse.wheel(0, -300);
      await page.waitForTimeout(800);
      assert.equal(await page.evaluate(() => scrollY), 0, "a wheel up at the top scrolls nothing");
      await say(page, spoken(0));
      await say(page, spoken(1));
      await marked(page, LINES[2], "reading the first lines marks the third");
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), LINES[2], "a wheel turn that scrolled nothing does not stop the page following the voice");
      ok("Follow my voice: a wheel turn that scrolls nothing (at the top) does not stop the page following the voice");
    } finally { await context.close(); }
  }

  // A word heard in the same moment the scrollbar is let go (before the next frame): it already follows on
  // from the line at the reading line, never from the place the phrase began.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 4); // the voice is on line 5, Foxtrot
      await waitForScrollStop(page);
      await say(page, "foxtrot meadows bloom", true); // a phrase begun at the old place
      await page.evaluate(() => {
        const root = document.documentElement;
        const down = { bubbles: true, clientX: root.clientWidth + 4, clientY: 300, button: 0 };
        root.dispatchEvent(new PointerEvent("pointerdown", down));
        window.scrollBy(0, -3 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight));
      });
      await waitForScrollStop(page);
      const here = await spokenAtLine(page);
      assert.ok(index(here) < 5, `the scrollbar went back up to an earlier line (${here})`);
      await page.evaluate((t) => {
        const root = document.documentElement;
        root.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: root.clientWidth + 4, clientY: 300, button: 0 }));
        window.__speech.say(t, true); // the phrase goes on in the same moment
      }, "foxtrot meadows bloom golf islands"); // from the old place, the next line
      await waitForScrollStop(page);
      // Snap to the line: let go, the nearest line settles onto the reading line (this one or the next).
      const landed = await spokenAtLine(page);
      assert.ok(index(landed) < 5 && Math.abs(index(landed) - index(here)) <= 1, `a word heard as the scrollbar is let go does not pull the page back (${landed})`);
      await say(page, "foxtrot meadows bloom golf islands"); // the phrase ends
      await waitForScrollStop(page);
      await goesOnFromHere(page, landed, "words heard as the scrollbar is let go");
      ok("Follow my voice: a word heard in the same moment the scrollbar is let go follows on from the line at the reading line");
    } finally { await context.close(); }
  }

  // A scrollbar press whose release the page never hears: a press on the script, a mouse move with no
  // button down, the window losing focus or a wheel turn (also over Reading look) lets go of it, and Follow my voice moves the
  // page again.
  const overLook = "a wheel turn over the open Reading look";
  const letGo = {
    // A press on the script (already read, no link there), with no release or move heard either.
    "a press on the script": (page) => page.evaluate(() => document.querySelector(".script").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 683, clientY: 200, button: 0, buttons: 1 }))),
    "a mouse move with no button down": (page) => page.mouse.move(700, 500),
    "the window losing focus": (page) => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
    "a wheel turn with no button down": async (page) => { await page.mouse.wheel(0, 40); await waitForScrollStop(page); await page.waitForTimeout(700); }, // fixed wait on purpose: past the half second a scroll by hand waits for its end
    // Reading look scrolls itself, so the turn never scrolls the script, yet it still says no button is held.
    [overLook]: (page) => page.evaluate(() => {
      const pop = document.querySelector("#look-pop");
      pop.showPopover();
      pop.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 40, buttons: 0 }));
      pop.hidePopover();
    }),
  };
  for (const [how, release] of Object.entries(letGo)) {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate(target => {
        const root = document.documentElement;
        root.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: root.clientWidth + 4, clientY: 300, button: 0 }));
        if (target) {
          // Land on a whole row. A partial row can still snap into place after the wheel lets go.
          const row = [...document.querySelectorAll(".script [data-k]")].find(el => el.textContent === target);
          window.scrollBy(0, row.getBoundingClientRect().top - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
        } else window.scrollBy(0, 2 * parseFloat(getComputedStyle(document.querySelector("[data-k]")).lineHeight));
      }, how === overLook ? LINES[7] : null);
      await waitForScrollStop(page);
      const held = how === overLook ? await spokenAtLine(page) : null;
      await page.waitForTimeout(700); // held well past the half second a scroll by hand waits for its end
      if (how === overLook) {
        assert.equal(held, LINES[7], "the drag reached the intended line");
        assert.equal(await spokenAtLine(page), held, "the line stayed put before the wheel turn");
      }
      await release(page);
      await page.waitForTimeout(200);
      const here = held ?? await spokenAtLine(page);
      await marked(page, here, `a press never let go, then ${how}: the line at the reading line is the one being read`);
      await goesOnFromHere(page, here, `a press never let go, then ${how}`);
    } finally { await context.close(); }
  }
  ok("Follow my voice: a scrollbar press whose release never comes does not stop the page following the voice (a press elsewhere, a mouse move, the window losing focus or a wheel turn, also over Reading look, lets it go)");

  }
  if (on("late")) {
  // A clicker (Page Up: the section before) while a phrase is still being heard.
  {
    const { context, page } = await start();
    try {
      await readTo(page, 9); // the voice is on line 10, Kilo, the first of section 2
      await say(page, "kilo volcanoes sleep", true);
      await waitForScrollStop(page);
      await page.keyboard.press("PageUp");
      await waitForScrollStop(page);
      const reached = await page.evaluate(() => {
        const y = document.querySelector(".reading-line").getBoundingClientRect().top;
        const sec = document.querySelector(".section.active");
        return [sec.dataset.i, Math.abs(sec.getBoundingClientRect().top - y) <= 4];
      });
      assert.deepEqual(reached, ["1", true], "Page Up brought section 1 to the reading line");
      const before = await page.evaluate(() => scrollY);
      await say(page, "kilo volcanoes sleep for", true);
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), before, "the clicker: the phrase heard before Page Up does not pull the page back");
      await say(page, "kilo volcanoes sleep for");
      await say(page, spoken(5)); // reading on from the top of section 1: Foxtrot
      await marked(page, LINES[6], "the clicker: reading Foxtrot marks the line after it");
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), LINES[6], "the clicker: reading on from the section reached moves to its next line");
      ok("Follow my voice: after Page Up on a clicker mid-phrase, the page is not pulled back; it goes on from the section reached");
    } finally { await context.close(); }
  }

  // The voice's own move at the end of the script (the page may not scroll as far as asked): still the
  // voice's, so the line it marked stays marked.
  {
    const { context, page } = await start();
    try {
      // No room under the script, so the page cannot scroll as far as the voice's move asks.
      await page.evaluate(() => { document.querySelector(".script").style.paddingBottom = "0px"; });
      await readTo(page, 18); // the voice is on the last line, Tango
      await waitForScrollStop(page);
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1), "the page went as far down as it can");
      assert.equal(await cur(page), LINES[19], "the end of the script: the voice's own move keeps the line it marked");
      ok("Follow my voice: at the end of the script its own move is never taken for a scroll by hand");
    } finally { await context.close(); }
  }

  // TOOLS-493 (Lex, 2026-11-27: "It trails behind, and doesn't flag the exact word I have already told"):
  // Follow my voice follows word by word. The words heard in the line being read are marked (muted, through
  // the CSS highlight "said"), and a long line that wraps moves up a row at a time as it is read, so the
  // next word to say stays at the reading line instead of the line's first row.
  {
    const { context, page } = await start({ script: LONG_SCRIPT, sections: 1 });
    try {
      // What the "said" highlight covers, and where word `w` of the line being read sits from the reading line.
      const said = () => page.evaluate(() => [...(CSS.highlights.get("said") ?? [])].map((r) => r.toString()).join("|"));
      await say(page, "alpha rivers cross the valley");
      await marked(page, LONG, "the long line is the one being read");
      await waitForScrollStop(page);
      const rows = await page.evaluate(() => document.querySelector(".cur").getClientRects().length);
      assert.ok(rows >= 4, `the long line wraps over several rows (${rows})`);
      assert.equal(await said(), "", "nothing of the long line is marked heard yet");

      await say(page, LONG_WORDS.slice(0, 5).join(" ").toLowerCase(), true);
      await page.waitForFunction(() => CSS.highlights.get("said")?.size > 0);
      assert.equal(await said(), LONG_WORDS.slice(0, 5).join(" "), "the words heard so far (interim too) are marked, exactly up to the last one");

      // Text only draws the script again: the words marked heard come back, on the same line, both ways.
      await show(page, "text");
      assert.equal(await page.evaluate(() => document.documentElement.dataset.textOnly), "on");
      assert.deepEqual([await said(), await cur(page)], [LONG_WORDS.slice(0, 5).join(" "), LONG], "Text only on: the same words marked heard, the same line being read");
      await show(page, "all");
      assert.equal(await page.evaluate(() => document.documentElement.dataset.textOnly), undefined);
      assert.deepEqual([await said(), await cur(page)], [LONG_WORDS.slice(0, 5).join(" "), LONG], "Text only off: the same words marked heard, the same line being read");

      const before = await page.evaluate(() => scrollY);
      const n = LONG_WORDS.length - 4; // the next word to say is on one of the line's last rows
      // A setting changed in the same moment the voice's own move starts: the move still ends at the row of the next word.
      await page.evaluate((text) => {
        window.__speech.say(text);
        const range = document.querySelector("#line-height");
        range.value = "190";
        range.dispatchEvent(new Event("input", { bubbles: true }));
      }, LONG_WORDS.slice(0, n).join(" ").toLowerCase());
      await page.waitForFunction((w) => [...(CSS.highlights.get("said") ?? [])].map((r) => r.toString()).join("").endsWith(w), LONG_WORDS[n - 1], { timeout: 3000 })
        .catch(() => {}); // the assertion below says what was marked instead
      await waitForScrollStop(page);
      assert.match(await said(), new RegExp(`^${LONG_WORDS[0]}[\\s\\S]*${LONG_WORDS[n - 1]}$`), "the heard words are marked up to the last word said");
      assert.ok((await page.evaluate(() => scrollY)) > before, "reading on inside the long line moved the page");
      const next = await wordFromLine(page, LONG_WORDS[n]);
      assert.ok(next.top <= 4 && next.bottom > -2, `the row of the next word to say is at the reading line (${JSON.stringify(next)})`);
      assert.equal(await cur(page), LONG, "still the same line being read");
      await shot(page, "word-by-word");

      // Within a line the page never goes back: the speech service guesses three words (the next word to say
      // is then on the last row, so the page moves on), and its final result keeps only the first of them.
      const row = await page.evaluate(() => scrollY);
      await say(page, LONG_WORDS.slice(n, n + 3).join(" ").toLowerCase(), true);
      await waitForScrollStop(page);
      const there = await page.evaluate(() => scrollY);
      assert.ok(there > row, "the guess moved the page on to the row of the next word");
      assert.ok((await wordFromLine(page, LONG_WORDS[n + 1])).bottom < 0, "the word after the final result is on a row above the reading line now");
      await say(page, LONG_WORDS[n].toLowerCase());
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), there, "the final result with fewer words never pulls the page back");
      assert.match(await said(), new RegExp(`${LONG_WORDS[n]}$`), "the words heard are marked up to the last word of the final result");
      assert.equal(await cur(page), LONG, "still the same line being read");

      // Turning Follow my voice off clears the marks (the control bar has hidden itself while reading).
      await page.evaluate(() => document.querySelector("#voice-btn").click());
      assert.equal(await page.locator("#voice-btn").getAttribute("data-state"), "off");
      assert.equal(await said(), "", "with Follow my voice off, no word is marked heard");
      ok("Follow my voice: the words heard are marked exactly (also after Text only draws the script again), and a long line moves up a row at a time as it is read, never back");
    } finally { await context.close(); }
  }

  // Within a line the page never goes back, also when settings change twice in the voice's own move after the
  // speech service's final result kept fewer words than the guess the move was going to.
  {
    const { context, page } = await start({ script: LONG_SCRIPT, sections: 1 });
    try {
      await say(page, "alpha rivers cross the valley");
      await marked(page, LONG, "the long line is the one being read");
      const n = LONG_WORDS.length - 4;
      await say(page, LONG_WORDS.slice(0, n).join(" ").toLowerCase());
      await waitForScrollStop(page);
      // The guess (three words: the next word to say then on the last row) starts the move; its final result keeps
      // only the first word; two settings changes come before the move ends.
      const moving = await page.evaluate(([guess, final]) => {
        window.__speech.say(guess, true);
        window.__speech.say(final);
        const range = document.querySelector("#line-height");
        for (const v of ["180", "170"]) {
          range.value = v;
          range.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return scrollY;
      }, [LONG_WORDS.slice(n, n + 3).join(" ").toLowerCase(), LONG_WORDS[n].toLowerCase()]);
      await waitForScrollStop(page);
      assert.ok((await page.evaluate(() => scrollY)) >= moving, "the page did not go back");
      const end = await wordFromLine(page, LONG_WORDS[n + 3]);
      assert.ok(end.top <= 4 && end.bottom > -2, `the move still ended at the row it was going to (${JSON.stringify(end)})`);
      assert.ok((await wordFromLine(page, LONG_WORDS[n + 1])).bottom < 0, "the row of the word after the final result stays above the reading line");
      assert.equal(await cur(page), LONG, "still the same line being read");
      ok("Follow my voice: two settings changes in the voice's own move after a shorter final result never take the page back a row");
    } finally { await context.close(); }
  }

  // The words heard are marked from the start of their paragraph: the lines of a paragraph follow each other.
  {
    const script = "### **INTRO · 00:00**\n\nAlpha rivers cross the valley.\nBravo winds carry the seeds.\n\nCharlie stones hold the bridge.\n";
    const { context, page } = await start({ script, sections: 1 });
    try {
      const said = () => page.evaluate(() => [...(CSS.highlights.get("said") ?? [])].map((r) => r.toString()).join("|").trim());
      await say(page, "alpha rivers cross the valley");
      await marked(page, "Bravo winds carry the seeds.", "the paragraph's second line is the one being read");
      assert.equal(await said(), "Alpha rivers cross the valley.", "the first line of the paragraph, read whole, is marked heard");
      await say(page, "bravo winds carry the seeds");
      await marked(page, "Charlie stones hold the bridge.", "the next paragraph's line is the one being read");
      assert.equal(await said(), "", "a new paragraph starts with nothing marked heard");
      ok("Follow my voice: the words heard are marked from the start of their paragraph, and a new paragraph starts clean");
    } finally { await context.close(); }
  }

  // A layout change that wraps the line being read differently (Paragraphs to Lines: the long line then starts a
  // row of its own) keeps the row of the next word to say at the reading line, wherever that word now wraps.
  {
    const script = `### **INTRO · 00:00**\n\nShort opener here.\n${LONG}\n\nOmega bells ring softly tonight.\n`;
    const { context, page } = await start({ script, sections: 1 });
    try {
      // Where word `i` of the line being read sits: its row among the line's rows, and its box from the reading line.
      const wordAt = (i) => page.evaluate(([list, index]) => {
        const t = document.querySelector(".cur").firstChild;
        let from = 0;
        for (let w = 0; w < index; w++) from = t.textContent.indexOf(list[w], from) + list[w].length;
        const start = t.textContent.indexOf(list[index], from);
        const r = document.createRange();
        r.setStart(t, start);
        r.setEnd(t, start + list[index].length);
        const box = r.getBoundingClientRect();
        const tops = [...new Set([...document.querySelector(".cur").getClientRects()].map((x) => Math.round(x.top)))].sort((a, b) => a - b);
        const y = document.querySelector(".reading-line").getBoundingClientRect().top;
        return { row: tops.findLastIndex((top) => top <= box.top + 1), top: box.top - y, bottom: box.bottom - y };
      }, [LONG_WORDS, i]);
      await layout(page, "paragraphs");
      await say(page, "short opener here");
      await marked(page, LONG, "the long line is the one being read");
      assert.ok(await page.evaluate(() => {
        const opener = [...document.querySelectorAll(".script [data-k]")].find((el) => el.textContent === "Short opener here.");
        return Math.round(opener.getBoundingClientRect().top) === Math.round(document.querySelector(".cur").getClientRects()[0].top);
      }), "in Paragraphs the long line starts on the opener's row");
      // Read on until the next word to say is on the long line's third row.
      let n = 1;
      while (n < LONG_WORDS.length - 1 && (await wordAt(n)).row < 2) n++;
      n++; // into that row, not its first word
      await say(page, LONG_WORDS.slice(0, n).join(" ").toLowerCase());
      await waitForScrollStop(page);
      const there = await wordAt(n);
      assert.equal(there.row, 2, "the next word to say is on the long line's third row");
      assert.ok(there.top <= 4 && there.bottom > -2, `in Paragraphs the row of the next word is at the reading line (${JSON.stringify(there)})`);
      await layout(page, "lines");
      await waitForScrollStop(page);
      assert.ok(await page.evaluate(() => {
        const opener = [...document.querySelectorAll(".script [data-k]")].find((el) => el.textContent === "Short opener here.");
        return document.querySelector(".cur").getClientRects()[0].top > opener.getBoundingClientRect().bottom;
      }), "in Lines the long line starts a row of its own");
      const after = await wordAt(n);
      assert.notEqual(after.row, there.row, "the change wraps the next word onto another row of the line");
      assert.ok(after.top <= 4 && after.bottom > -2, `in Lines the row of the next word is at the reading line (${JSON.stringify(after)})`);
      assert.equal(await cur(page), LONG, "still the same line being read");
      ok("Follow my voice: a layout change that wraps the line being read differently keeps the row of the next word to say at the reading line");
    } finally { await context.close(); }
  }

  // Leave more than four lines on each side so one step measures only part of the script.
  for (const mode of ["all", "text"]) {
    const { context, page } = await start({ script: SCRIPT.replace(LINES[8], `[Look up]\n${LONG}`) });
    try {
      if (mode === "text") await show(page, mode);
      assert.equal(await page.locator(".script").getByText("Look up", { exact: false }).count(), mode === "text" ? 0 : 1);
      await readTo(page, 6);
      await waitForScrollStop(page);
      await page.mouse.wheel(0, 100);
      await waitForScrollStop(page);
      assert.equal(await spokenAtLine(page), LONG, "one click skips the reminder and reaches the wrapped line");
      const tops = await page.evaluate(() => [...document.querySelector(".cur").getClientRects()].map(r => r.top + scrollY));
      assert.ok(tops.length >= 4, "the line wraps over at least four rows");
      const startY = await page.evaluate(() => scrollY);
      let row = 0;
      for (const direction of [1, 1, 1, -1, -1, -1]) {
        await page.mouse.wheel(0, 100 * direction);
        await waitForScrollStop(page);
        row += direction;
        const moved = await page.evaluate(() => scrollY) - startY;
        assert.ok(Math.abs(moved - (tops[row] - tops[0])) <= 2, `one wheel click lands on row ${row + 1} (moved ${moved} px)`);
      }
      ok(`wheel clicks follow each wrapped row down and back up (Show: ${mode})`);
    } finally { await context.close(); }
  }

  // TOOLS-491 step 5 (Lex, 2026-12-03: "make that the default"): snap to the line. A wheel click or an arrow
  // press glides one line onto the reading line, a flick several, and each line lands in the same place.
  // Sideways (Shift) wheel turns and a wheel over Reading look keep the browser's own scroll.
  {
    const { context, page } = await start();
    try {
      // How far the line at the reading line sits from it (px): the same for every line a glide lands on.
      const gap = () => page.evaluate(() => {
        const y = document.querySelector(".reading-line").getBoundingClientRect().top;
        return [...document.querySelectorAll(".script [data-k]")].findLast((el) => el.getBoundingClientRect().top <= y + 4).getBoundingClientRect().top - y;
      });
      const step = async (how, lines, why) => {
        const from = index(await spokenAtLine(page));
        const g = await gap();
        await how();
        await waitForScrollStop(page);
        assert.equal(index(await spokenAtLine(page)), from + lines, `${why}: ${lines} line(s) on`);
        const now = await gap();
        assert.ok(Math.abs(now - g) <= 2, `${why}: lands on the line as the one before did (${g.toFixed(1)} → ${now.toFixed(1)} px)`);
      };
      await page.keyboard.press("ArrowDown");
      await waitForScrollStop(page);
      await page.keyboard.press("ArrowDown");
      await waitForScrollStop(page);
      await step(() => page.mouse.wheel(0, 100), 1, "one wheel click");
      await step(() => page.keyboard.press("ArrowDown"), 1, "Arrow Down");
      await step(() => page.keyboard.press("ArrowUp"), -1, "Arrow Up");
      await step(() => page.mouse.wheel(0, -100), -1, "one wheel click up");
      await step(async () => { await page.mouse.wheel(0, 100); await page.waitForTimeout(130); await page.mouse.wheel(0, 100); }, 2, "two calm wheel clicks");
      // A flick: many quick small signs move several lines and still land on one.
      const flickFrom = index(await spokenAtLine(page));
      const flickGap = await gap();
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 60); await page.waitForTimeout(16); }
      await waitForScrollStop(page);
      assert.ok(index(await spokenAtLine(page)) - flickFrom >= 3, `a flick moves several lines (${flickFrom} → ${index(await spokenAtLine(page))})`);
      assert.ok(Math.abs(await gap() - flickGap) <= 2, "a flick still lands on a line");
      // Shift turns the wheel sideways: nothing scrolls up or down.
      const y = await page.evaluate(() => scrollY);
      await page.keyboard.down("Shift");
      await page.mouse.wheel(0, 100);
      await page.keyboard.up("Shift");
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => scrollY), y, "a Shift wheel turn leaves the script where it is");
      // Ctrl and the wheel (a pinch on a trackpad) is the browser's zoom: snap leaves it alone.
      const pinch = await page.evaluate(() => {
        const e = new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true, clientX: 683, clientY: 400 });
        document.querySelector(".script").dispatchEvent(e);
        return e.defaultPrevented;
      });
      await page.waitForTimeout(500);
      assert.equal(pinch, false, "a Ctrl wheel turn keeps the browser's own zoom");
      assert.equal(await page.evaluate(() => scrollY), y, "a Ctrl wheel turn glides no line");
      // Over Reading look the wheel scrolls Reading look, never the script.
      await page.mouse.move(683, 880); // the bar tucked away while scrolling: the mouse at the bottom brings it back
      await page.locator("#look-btn").click();
      await page.locator("#look-pop:popover-open").waitFor();
      const box = await page.locator("#look-pop").boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => scrollY), y, "a wheel turn over Reading look leaves the script where it is");
      ok("Snap to the line: a wheel click or an arrow press moves one line, two calm clicks two, a flick several; each lands on the line the same way; Shift, Ctrl and a wheel over Reading look leave the script alone");
    } finally { await context.close(); }
  }

  // A line heard in the same moment as a layout change: the browser reports the page's jump to its new place
  // after the voice has started its move. That late report is not the reader stopping the move, so the line
  // stays marked, also when the script is drawn again (Text only) before the move ends.
  for (const redraw of [false, true]) {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      const from = await page.evaluate(() => scrollY);
      const jumped = await page.evaluate((words) => {
        document.querySelector('#look-pop input[name="layout"][value="paragraphs"]').click();
        window.__speech.say(words);
        return scrollY;
      }, "kilo volcanoes sleep for ages");
      assert.notEqual(jumped, from, "the layout change moved the page at once");
      const seen = await page.evaluate(async (again) => {
        const marks = [];
        const frame = () => new Promise((ok) => requestAnimationFrame(ok));
        for (let n = 0; n < 6; n++) { await frame(); marks.push(document.querySelector(".cur")?.textContent); }
        if (again) document.querySelector('#look-pop input[name="show"][value="text"]').click();
        for (let n = 0; n < 6; n++) { await frame(); marks.push(document.querySelector(".cur")?.textContent); }
        return [...new Set(marks)];
      }, redraw);
      assert.deepEqual(seen, ["Lima harbours shelter fishing boats."], "the line being read stays marked through the voice's move");
      await waitForScrollStop(page);
      assert.equal(await cur(page), "Lima harbours shelter fishing boats.", "and after it");
      const at = await page.evaluate(() => document.querySelector(".cur").getBoundingClientRect().top - document.querySelector(".reading-line").getBoundingClientRect().top);
      assert.ok(Math.abs(at) <= 6, `the move brought it to the reading line (${at}px off)`);
      // The reader still takes over from there.
      await page.mouse.wheel(0, -240);
      await waitForScrollStop(page);
      assert.equal(await cur(page), await spokenAtLine(page), "a scroll by hand afterwards is still the reader's");
    } finally { await context.close(); }
  }
  // The same, while the voice is still bringing an earlier line: the change cuts that move off, and the browser still
  // reports its last step. That is not the reader either, and the page does not stay where that step left it.
  for (const pause of [30, 80, 150]) {
    const { context, page } = await start();
    try {
      await readTo(page, 4);
      await waitForScrollStop(page);
      await page.evaluate(async (ms) => {
        window.__speech.say("foxtrot meadows bloom each spring");
        await new Promise((ok) => setTimeout(ok, ms));
        document.querySelector('#look-pop input[name="layout"][value="paragraphs"]').click();
        window.__speech.say("kilo volcanoes sleep for ages");
      }, pause);
      const seen = await page.evaluate(async () => {
        const marks = [];
        for (let n = 0; n < 12; n++) { await new Promise((ok) => requestAnimationFrame(ok)); marks.push(document.querySelector(".cur")?.textContent); }
        return [...new Set(marks)];
      });
      assert.deepEqual(seen, ["Lima harbours shelter fishing boats."], `${pause} ms into a move: the line being read stays marked`);
      await waitForScrollStop(page);
      assert.equal(await cur(page), "Lima harbours shelter fishing boats.", "and after it");
      const at = await page.evaluate(() => document.querySelector(".cur").getBoundingClientRect().top - document.querySelector(".reading-line").getBoundingClientRect().top);
      assert.ok(Math.abs(at) <= 6, `${pause} ms into a move: the page brought it to the reading line (${at}px off)`);
    } finally { await context.close(); }
  }
  ok("Follow my voice: a line heard in the same moment as a layout change stays marked and is brought to the reading line, also when Text only draws the script again on the way");

  // Snap to the line with reduced motion: the same one line, as an instant jump; Follow my voice goes on from there.
  {
    const { context, page } = await start({ reducedMotion: "reduce" });
    try {
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await waitForScrollStop(page);
      const from = index(await spokenAtLine(page));
      const y0 = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 100);
      const y1 = await page.evaluate(() => scrollY);
      assert.notEqual(y1, y0, "the wheel click jumps at once");
      await waitForScrollStop(page);
      assert.equal(await page.evaluate(() => scrollY), y1, "nothing glides after the jump");
      assert.equal(index(await spokenAtLine(page)), from + 1, "the jump is one line");
      await goesOnFromHere(page, LINES[from + 1], "reduced motion, a wheel click");
      ok("Snap to the line with reduced motion: a wheel click jumps one line at once, and Follow my voice goes on from that line");
    } finally { await context.close(); }
  }

  // TOOLS-493 (Lex, 2026-11-27: "It also sometimes jumps to different sections"): two sections share a phrase.
  // Three words of it are not enough to jump into the other section while reading; four in a row are.
  {
    const script = "### **INTRO · 00:00**\n\nLogin security keeps sites safe.\n\nTurn it on today.\n\nPricing comes next after this.\n\n"
      + "### **PART TWO · 01:00**\n\nPlans start small.\n\nLogin security keeps costs low.\n";
    const { context, page } = await start({ script, sections: 2 });
    try {
      await say(page, "login security keeps sites safe");
      await say(page, "turn it on today");
      await marked(page, "Pricing comes next after this.", "reading the first lines marks the last one of the section");
      await say(page, "login security keeps");
      await page.waitForTimeout(300);
      assert.equal(await cur(page), "Pricing comes next after this.", "three words the next section shares do not pull the line there");
      await say(page, "costs");
      await marked(page, "Login security keeps costs low.", "the fourth word in a row does");
      ok("Follow my voice: a phrase two sections share takes four words in a row to jump into the other section");
    } finally { await context.close(); }
  }

  // The screen stays on while a script is read (src/stay-awake.mjs): one lock, given back with the script closed.
  {
    // A tab with a stand-in for the browser's wake lock; with `refuse` it says no, as a device that saves battery does.
    const awakeTab = async (refuse) => {
      const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
      await context.addInitScript((no) => {
        window.__locks = [];
        window.__asked = 0;
        Object.defineProperty(navigator, "wakeLock", { value: { request: async (type) => {
          window.__asked++;
          if (no) throw new DOMException("low battery", "NotAllowedError");
          const lock = new EventTarget();
          lock.type = type;
          lock.on = true;
          lock.release = async () => { lock.on = false; lock.dispatchEvent(new Event("release")); };
          window.__locks.push(lock);
          return lock;
        } } });
      }, refuse);
      return { context, page: await context.newPage() };
    };
    const locks = (page) => page.evaluate(() => window.__locks.map((l) => `${l.type} ${l.on ? "on" : "off"}`));

    const pasted = await awakeTab(false);
    try {
      const { page } = pasted;
      await page.goto(base);
      await page.locator('.empty [data-action="paste"]').click();
      assert.deepEqual(await locks(page), [], "the start screen leaves the screen alone");
      await page.locator("#paste-text").fill(SCRIPT);
      await page.locator('[data-action="open-paste"]').click();
      await page.locator(".section").nth(3).waitFor();
      await page.waitForFunction(() => window.__locks.length > 0);
      await page.mouse.move(683, 500);
      await page.mouse.wheel(0, 400);
      await waitForScrollStop(page);
      assert.deepEqual(await locks(page), ["screen on"], "one lock, however much the reader scrolls");
      await (await dock(page, ".open-btn")).click();
      await page.locator('#open-menu [data-action="start"]').click();
      await page.locator('.empty [data-action="paste"]').waitFor();
      await page.waitForFunction(() => !window.__locks[0].on);
      assert.deepEqual(await locks(page), ["screen off"]);
      ok("the screen stays on while a script is open, and may switch off again once it is closed");
    } finally { await pasted.context.close(); }

    const linked = await awakeTab(false);
    try {
      await linked.page.goto(`${base}#demo`);
      await linked.page.waitForFunction(() => window.__locks.length > 0);
      assert.deepEqual(await locks(linked.page), ["screen on"]);
      ok("a script that opens from its link keeps the screen on without a touch");
    } finally { await linked.context.close(); }

    // Twenty minutes and more, on a clock the check moves itself.
    const timed = await awakeTab(false);
    try {
      const { page } = timed;
      const show = (state) => page.evaluate((v) => {
        Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
      const held = () => page.evaluate(() => window.__locks.filter((l) => l.on).length);
      await page.clock.install();
      await page.goto(`${base}#demo`);
      await page.waitForFunction(() => window.__locks.length > 0);
      await page.clock.runFor(19 * 60_000);
      assert.equal(await held(), 1, "still on after 19 minutes");
      await page.clock.runFor(2 * 60_000);
      assert.equal(await held(), 0, "a script nobody touches lets the screen switch off after 20 minutes");
      await show("hidden");
      await page.clock.runFor(30 * 60_000);
      assert.equal(await held(), 0, "a hidden tab never keeps the screen on");
      await show("visible");
      await page.clock.runFor(1000);
      assert.equal(await held(), 1, "coming back to the script counts as reading, without a touch");
      ok("the screen may switch off after 20 minutes, and stays on again when the reader comes back to the tab");
    } finally { await timed.context.close(); }

    const rolling = await awakeTab(false);
    try {
      const { page } = rolling;
      await page.clock.install();
      await openPasted(page, base, SCRIPT);
      await page.evaluate(() => document.fonts.ready);
      await page.locator(".dock-btn.auto").click();
      await page.waitForFunction(() => scrollY > 0);
      await page.clock.fastForward(19 * 60_000);
      await page.waitForFunction(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
      await page.clock.runFor(1000); // let the last scroll event reach the listener
      await page.clock.fastForward(19 * 60_000);
      assert.deepEqual(await locks(page), ["screen on"], "the last movement restarted the idle timer");
      await page.clock.fastForward(2 * 60_000);
      await page.clock.runFor(1000);
      assert.equal(await page.locator(".dock-btn.auto").getAttribute("aria-pressed"), "true");
      assert.deepEqual(await locks(page), ["screen off"]);
      ok("with Play still on at the bottom, the screen may switch off after 20 idle minutes");
    } finally { await rolling.context.close(); }

    const refused = await awakeTab(true);
    try {
      const { page } = refused;
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}#demo`);
      await page.waitForFunction(() => window.__asked > 0);
      await page.mouse.move(683, 500);
      await page.mouse.wheel(0, 400);
      await waitForScrollStop(page);
      assert.ok(await page.evaluate(() => scrollY) > 0, "the script still scrolls");
      assert.equal(await page.evaluate(() => window.__asked), 1, "it is not asked again with every scroll");
      assert.equal(await page.locator(".note-row.alert").isVisible(), false, "no message");
      assert.deepEqual(errors, []);
      ok("a device that refuses to keep the screen on: the script works as before, with no message");
    } finally { await refused.context.close(); }
  }

  }
  return { checks, screenshots };
}
