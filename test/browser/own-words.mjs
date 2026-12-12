// A [Your words: …] reminder (TOOLS-577, Lex 2026-12-12): Follow my voice and auto-scroll stop at it and it
// fills the screen while the reader talks freely. The first three words of the next line go on, and so do
// Space, arrow down, Play and a tap. Nothing said in between moves the script.
import assert from "node:assert/strict";
import { join } from "node:path";
import { SPEECH_STUB } from "./page.mjs";

const SCRIPT = `### **INTRO · 00:00**

Alpha rivers cross the valley.
Bravo mountains stand alone.

[Your words: why I switched tools]

Charlie forests hide small birds.
Delta lakes reflect bright clouds.
Echo canyons repeat every shout.

### **1 · MIDDLE · 01:00**

Foxtrot meadows bloom each spring.

[Your words: what broke]
[Your words: how I fixed it]

Golf islands drift far away.
[Your words: one more story] Hotel bridges join both banks.
India deserts burn at noon.

### **2 · END · 02:00**

Papa gardens grow sweet herbs.
[Check the light]
Quebec towers watch the square.
[Your words: say goodbye]
`;

export async function run({ browser, base, out }) {
  const checks = [];
  const screenshots = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };
  const shot = async (page, name) => {
    const file = join(out, `own-words-${name}.png`);
    await page.screenshot({ path: file });
    screenshots.push(file);
  };

  const start = async ({ width = 1366, height = 900, voice = true, reducedMotion = "reduce", script = SCRIPT, hasTouch = false } = {}) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion, hasTouch });
    await context.addInitScript(() => localStorage.setItem("prompter-voice-ok", "yes"));
    await context.addInitScript(SPEECH_STUB);
    const page = await context.newPage();
    page.on("pageerror", (e) => { throw e; });
    await page.goto(base);
    await page.locator('.empty [data-action="paste"]').click();
    await page.locator("#paste-text").fill(script);
    await page.locator('[data-action="open-paste"]').click();
    await page.locator(".section").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (voice) await page.locator("#voice-btn").click();
    await page.evaluate(() => document.activeElement?.blur());
    return page;
  };
  const say = (page, text, interim = false) => page.evaluate(([t, i]) => window.__speech.say(t, i), [text, interim]);
  const state = (page) => page.evaluate(() => {
    const line = document.querySelector(".reading-line").getBoundingClientRect().top;
    const own = document.querySelector(".own-words");
    return {
      up: document.documentElement.hasAttribute("data-own-words") && getComputedStyle(own).display === "block",
      cue: [...document.querySelectorAll(".own-cue p")].map((p) => p.textContent),
      next: [...document.querySelectorAll(".own-next p")].map((p) => p.textContent),
      heard: document.querySelectorAll(".own-next b[data-heard]").length,
      openers: [...document.querySelectorAll(".own-next b")].map((b) => b.textContent).join(" "),
      cur: document.querySelector(".cur")?.textContent ?? "",
      // The spoken line (or reminder) whose top is nearest the reading line.
      at: [...document.querySelectorAll("[data-k], [data-own]")].map((el) => [Math.abs(el.getClientRects()[0].top - line), el.textContent]).sort((a, b) => a[0] - b[0])[0][1],
      y: scrollY,
      inert: document.querySelector("main").inert,
    };
  });
  const until = async (page, want, what) => {
    let now;
    for (let i = 0; i < 60; i++) {
      now = await state(page);
      if (Object.entries(want).every(([k, v]) => JSON.stringify(now[k]) === JSON.stringify(v))) return now;
      await page.waitForTimeout(50);
    }
    assert.fail(`${what}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(now)}`);
  };
  const done = (page) => page.context().close();

  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    const page = await start(size);
    await say(page, "alpha rivers cross the valley");
    assert.equal((await state(page)).up, false);
    await say(page, "bravo mountains stand alone");
    await until(page, { up: true, cue: ["why I switched tools"], next: ["Charlie forests hide small birds."], openers: "Charlie forests hide", inert: true }, "the reminder fills the screen");
    const look = await page.evaluate(() => {
      const el = document.querySelector(".own-words").getBoundingClientRect();
      const size = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
      return { full: el.top <= 0 && el.left <= 0 && el.right >= document.documentElement.clientWidth && el.bottom >= innerHeight, cue: size(".own-cue"), text: size(".para"), row: size(".own"), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.ok(look.full && look.cue >= 40 && look.wide <= 0, JSON.stringify(look));
    assert.equal(look.row, look.text, "in the script it is as big as the spoken lines");
    await shot(page, `up-${name}`);

    // Free talk that uses words and whole lines from further on.
    const before = await state(page);
    for (const talk of ["so I was using the old one for years", "delta lakes reflect bright clouds", "foxtrot meadows bloom each spring", "and charlie said that forests are nice", "quebec towers watch the square"]) await say(page, talk);
    await page.waitForTimeout(400);
    const after = await state(page);
    assert.deepEqual([after.up, after.y, after.at], [true, before.y, before.at], "free talk moves nothing");

    await say(page, "charlie forests", true);
    await until(page, { up: true, heard: 2 }, "the words heard so far are dimmed");
    await shot(page, `two-heard-${name}`);
    await say(page, "charlie forests hide", true);
    await until(page, { up: false, inert: false, at: "Charlie forests hide small birds.", cur: "Charlie forests hide small birds." }, "the next line's first three words go on");
    await say(page, "charlie forests hide small birds delta lakes reflect bright");
    await until(page, { up: false, cur: "Delta lakes reflect bright clouds." }, "and voice follows from there");
    ok(`voice: it stops at the reminder, free talk moves nothing, three words go on (${name})`);

    await say(page, "clouds echo canyons repeat every shout");
    await say(page, "foxtrot meadows bloom each spring");
    await until(page, { up: true, cue: ["what broke", "how I fixed it"], next: ["Golf islands drift far away."] }, "two in a row show together");
    await shot(page, `two-in-a-row-${name}`);
    if (size.hasTouch) await page.touchscreen.tap(200, 300); else await page.locator(".own-words").click({ position: { x: 300, y: 200 } });
    await until(page, { up: false, at: "Golf islands drift far away.", cur: "Golf islands drift far away." }, "one tap passes both");
    ok(`two in a row are one stop, and a tap goes on (${name})`);

    await say(page, "golf islands drift far away");
    await until(page, { up: true, cue: ["one more story"], next: ["Hotel bridges join both banks."] }, "text after the bracket is the next line");
    await say(page, "hotel bridges join");
    await until(page, { up: false, cur: "Hotel bridges join both banks." }, "and its words go on");
    ok(`text after the bracket on the same line is the next spoken line (${name})`);

    await say(page, "both banks india deserts burn at noon papa gardens grow sweet herbs");
    assert.equal((await state(page)).up, false);
    await say(page, "quebec towers watch the square");
    await until(page, { up: true, cue: ["say goodbye"], next: [] }, "the script ends with a reminder");
    await shot(page, `last-${name}`);
    await say(page, "thanks for watching alpha rivers cross the valley");
    assert.equal((await state(page)).up, true, "no words go on from the last one");
    await page.keyboard.press("Space");
    await until(page, { up: false, at: "Your words: say goodbye" }, "Space closes it");
    await say(page, "bye everyone see you next week");
    await page.waitForTimeout(700);
    assert.equal((await state(page)).up, false, "and it stays closed");
    ok(`a reminder as the last line waits for a key or a tap, then stays closed (${name})`);
    await done(page);
  }

  // Keys and buttons with Follow my voice on.
  {
    const page = await start();
    const toFirst = async () => { await say(page, "alpha rivers cross the valley bravo mountains stand alone"); await until(page, { up: true }, "up"); };
    await toFirst();
    await page.keyboard.press("ArrowDown");
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "arrow down goes on");
    await page.keyboard.press("Home");
    await page.waitForTimeout(900);
    await toFirst();
    assert.equal(await page.locator(".auto").getAttribute("aria-label"), "Go on");
    await page.mouse.move(683, 890); // the control bar comes back
    await page.locator(".auto").click();
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "Play goes on");
    assert.equal(await page.locator(".auto").getAttribute("aria-label"), "Auto-scroll");
    assert.equal(await page.locator("#voice-btn").getAttribute("data-state"), "on");
    await page.keyboard.press("Home");
    await page.waitForTimeout(900);
    await toFirst();
    const { y } = await state(page);
    await page.mouse.move(683, 300);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    assert.equal((await state(page)).y, y, "the wheel does not scroll the script behind it");
    await page.keyboard.press("PageDown");
    await until(page, { up: false, at: "Foxtrot meadows bloom each spring." }, "a section jump leaves it");
    await say(page, "foxtrot meadows bloom each spring");
    await until(page, { up: true, cue: ["what broke", "how I fixed it"] }, "voice goes on in that section");
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(900);
    assert.equal((await state(page)).up, false, "arrow up goes back to the script");
    ok("arrow down and Play go on; a section jump and arrow up leave it; the wheel moves nothing");
    await done(page);
  }

  // Text only hides the other reminders, not this one; turned on while one is up, it stays up.
  {
    const page = await start();
    const show = (value) => page.evaluate((v) => document.querySelector(`input[name="show"][value="${v}"]`).click(), value);
    await show("text");
    await page.waitForTimeout(300);
    const on = await page.evaluate(() => document.documentElement.dataset.textOnly);
    assert.equal(on, "on", "Text only is on");
    assert.equal(await page.locator(".own").count(), 5);
    assert.equal(await page.locator(".note").count(), 0);
    await say(page, "alpha rivers cross the valley bravo mountains stand alone");
    await until(page, { up: true, cue: ["why I switched tools"] }, "Text only shows it");
    await shot(page, "text-only");
    await show("all");
    await page.waitForTimeout(300);
    assert.equal((await state(page)).up, true);
    await say(page, "charlie forests hide");
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "and the words still go on");
    ok("Text only shows it too");
    await done(page);
  }

  // Auto-scroll, without voice.
  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844 }]]) {
    const page = await start({ ...size, voice: false, reducedMotion: "no-preference" });
    for (let i = 0; i < 30; i++) await page.keyboard.press("]");
    await page.keyboard.press("Space");
    await until(page, { up: true, cue: ["why I switched tools"], at: "Your words: why I switched tools" }, "auto-scroll stops there");
    const { y } = await state(page);
    await page.waitForTimeout(600);
    assert.equal((await state(page)).y, y, "and waits");
    await page.keyboard.press("Space");
    await page.waitForTimeout(400);
    const on = await state(page);
    assert.ok(!on.up && on.y > y, "Space goes on, and it scrolls on by itself");
    assert.equal(await page.locator(".auto").getAttribute("aria-pressed"), "true");
    await until(page, { up: true, cue: ["what broke", "how I fixed it"] }, "to the next stop");
    await page.keyboard.press("ArrowDown");
    await until(page, { up: true, cue: ["one more story"] }, "and the one after a single line");
    await page.keyboard.press("ArrowDown");
    await until(page, { up: true, cue: ["say goodbye"] }, "and the last");
    await page.keyboard.press("Space");
    await page.waitForTimeout(600);
    assert.equal((await state(page)).up, false, "the last one stays closed");
    ok(`auto-scroll stops at every reminder and rolls on after a key (${name})`);
    await done(page);
  }

  // A reminder the script starts with, and a long one on a small screen.
  {
    const long = Array.from({ length: 40 }, () => "everything about it").join(" ");
    const page = await start({ width: 390, height: 844, script: `### **ONE · 00:00**\n\n[Your words: hello]\n\nAlpha rivers cross the valley.\n\n[Your words: ${long}]\n\nBravo mountains stand alone.\n` });
    await until(page, { up: true, cue: ["hello"] }, "the script starts with one");
    await say(page, "alpha rivers cross");
    await until(page, { up: false, cur: "Alpha rivers cross the valley." }, "on to the first line");
    await say(page, "alpha rivers cross the valley");
    await until(page, { up: true, cue: [long] }, "a long one");
    const fits = await page.evaluate(() => { const el = document.querySelector(".own-words"); el.scrollTop = 1e6; return [el.scrollTop > 0, document.querySelector(".own-next").getBoundingClientRect().bottom <= document.querySelector(".dock").getBoundingClientRect().top]; });
    assert.deepEqual(fits, [true, true], "it scrolls by itself, clear of the control bar");
    ok("a reminder as the first line, and one longer than the screen");
    await done(page);
  }

  return { checks, screenshots };
}
