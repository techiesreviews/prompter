// A [Your words: …] reminder (TOOLS-577, Lex 2026-12-12): Follow my voice and auto-scroll stop at it and it
// stays in the script while the reader talks freely. The first three words of the next line go on, and so do
// Space, arrow down, Play and a tap. Nothing said in between moves the script.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { startObsStandin } from "../obs-standin.mjs";
import { OBS_PORT } from "../specs-ports.mjs";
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

// The suite runs as two parts that `kit specs` can run side by side (all of it, in order, without `part`).
export const parts = ["first", "later"];

export async function run({ browser, base, out, part }) {
  const on = (name) => !part || part === name;
  const checks = [];
  const screenshots = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };
  const shot = async (page, name) => {
    const file = join(out, `own-words-${name}.png`);
    await page.screenshot({ path: file });
    screenshots.push(file);
  };

  const start = async ({ width = 1366, height = 900, voice = true, reducedMotion = "reduce", script = SCRIPT, hasTouch = false, keep = {}, ready = async () => {} } = {}) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion, hasTouch });
    await context.addInitScript(() => localStorage.setItem("prompter-voice-ok", "yes"));
    await context.addInitScript((items) => { for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v); }, keep);
    await context.addInitScript(SPEECH_STUB);
    const page = await context.newPage();
    page.on("pageerror", (e) => { throw e; });
    await ready(page);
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
  /** A page with auto-scroll ready and a stand-in relay: `push` sends the Producer's cues as the agent would. */
  const withAgent = async (options) => {
    let socket;
    const page = await start({ voice: false, ...options, reducedMotion: "no-preference", ready: (p) => p.routeWebSocket("**/api/relay", (ws) => { socket = ws; }) });
    return { page, push: (items) => socket.send(JSON.stringify({ type: "call", id: "1", tool: "push_suggestions", args: { items } })) };
  };
  const say = (page, text, interim = false) => page.evaluate(([t, i]) => window.__speech.say(t, i), [text, interim]);
  const state = (page) => page.evaluate(() => {
    const line = document.querySelector(".reading-line").getBoundingClientRect().top;
    const cues = [...document.querySelectorAll(".own[aria-current]")];
    const next = [...document.querySelectorAll("[data-k]")].find((el) => cues.at(-1)?.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      up: document.documentElement.hasAttribute("data-own-words"),
      cue: cues.map((p) => p.textContent),
      next: next ? [next.textContent] : [],
      heard: [...CSS.highlights.get("said")].map(String).join(" ").trim(),
      cur: document.querySelector(".cur")?.textContent ?? "",
      // The spoken line (or reminder) whose top is nearest the reading line.
      at: [...document.querySelectorAll("[data-k], [data-own]")].map((el) => [Math.abs(el.getClientRects()[0].top - line), el.textContent]).sort((a, b) => a[0] - b[0])[0][1],
      y: scrollY,
      inert: document.querySelector("main").inert,
    };
  });
  // A jump's scroll has ended: the page stood still for a quarter of a second.
  const atRest = (page) => page.evaluate(() => new Promise((done) => {
    let y = scrollY;
    let since = performance.now();
    const look = (now) => {
      if (scrollY !== y) { y = scrollY; since = now; }
      if (now - since > 250) done(); else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }));
  const until = async (page, want, what) => {
    let now;
    for (let i = 0; i < 60; i++) {
      now = await state(page);
      if (Object.entries(want).every(([k, v]) => JSON.stringify(now[k]) === JSON.stringify(v))) return now;
      await page.waitForTimeout(50); // fixed wait on purpose: this is the poll itself, between two looks at the state
    }
    assert.fail(`${what}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(now)}`);
  };
  const done = (page) => page.context().close();

  const silence = (page) => page.waitForTimeout(1100); // fixed wait on purpose: one second quiet before "again"
  const retakes = async (page) => {
    // Restoring the script can tuck the bar. Reveal it as a mouse user would.
    const { width, height } = page.viewportSize();
    await page.mouse.move(width / 2, height - 30);
    await page.locator('.dock[data-tucked="false"], .dock:not([data-tucked])').waitFor();
    await page.locator(".open-btn").click();
    const item = page.locator('[data-action="retakes"]');
    if (await item.getAttribute("title")) {
      assert.match(await item.innerText(), /only in this tab/i, "unsaved marks warn visibly on the download control");
    }
    const [download] = await Promise.all([page.waitForEvent("download"), item.click()]);
    return JSON.parse(await readFile(await download.path(), "utf8"));
  };
  const waiting = async (options) => {
    const page = await start(options);
    await say(page, "alpha rivers cross the valley bravo mountains stand alone");
    await until(page, { up: true }, "waiting for a tap");
    await atRest(page);
    return page;
  };
  const scrollPanel = async (page, panel, button) => {
    await page.locator("#voice-btn").evaluate((el) => el.click()); // no speech to bring the question back
    await page.locator(button).focus();
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
      // The rail gives the script the key at the end of its scroll range. Start with room either way.
      await page.locator(panel).evaluate((el) => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2; });
      const y = await page.locator(panel).evaluate((el) => el.scrollTop);
      await page.keyboard.press(key);
      assert.ok((await state(page)).up, key + " in " + panel + " keeps the question waiting");
      await page.waitForFunction(([selector, from]) => document.querySelector(selector).scrollTop !== from, [panel, y]);
    }
  };
  if (on("first")) {
  {
    const page = await start({ script: "### INTRO\nRead this sentence.\nA new sentence starts here.\nThen we keep reading onward." });
    await say(page, "read this sentence");
    await silence(page);
    await say(page, "a", true);
    await say(page, "again");
    await until(page, { cur: "Read this sentence." }, "a partial command does not change the sentence to retake");
    const marks = await retakes(page);
    assert.equal(marks[0].line, 2);
    assert.equal(marks[0].word, 1);
    await done(page);
    ok("a paused interim a then final again retakes the preceding sentence");
  }
  {
    const page = await start({ script: "### INTRO\nAlpha rivers cross the valley.\nBlue mountains meet the morning sky.\nCharlie forests hide small birds." });
    await say(page, "alpha rivers cross the valley");
    await say(page, "blue mountains meet", true);
    await until(page, { cur: "Blue mountains meet the morning sky." }, "interim words follow the second sentence");
    await page.evaluate(() => window.__speech.fail("network"));
    await page.waitForFunction(() => window.__speech.started >= 2);
    await say(page, "um");
    await silence(page);
    await say(page, "again");
    await until(page, { cur: "Blue mountains meet the morning sky." }, "a reconnect retakes the last matched interim words");
    const marks = await retakes(page);
    assert.equal(marks[0].line, 3);
    assert.equal(marks[0].word, 1);
    await done(page);
    ok("retake keeps the last matched interim word across a speech reconnect");
  }
  for (const [script, spoken, expected, line] of [
    ["### INTRO\nWelcome to the show\n\nToday we fix the camera.\nTomorrow we try it again.", "welcome to the show today we fix the camera", "Today we fix the camera.", 4],
    ["### INTRO\n[Your words: Why?] Now I can start speaking.\nTomorrow we try it again.", "now i can start speaking", "Now I can start speaking.", 2],
  ]) {
    const page = await start({ script });
    await say(page, spoken);
    await until(page, { cur: "Tomorrow we try it again." }, "read the sentence before retaking");
    await silence(page);
    await say(page, "again");
    await until(page, { cur: expected }, "retake stays after a paragraph or question boundary");
    const marks = await retakes(page);
    assert.equal(marks[0].line, line);
    assert.equal(marks[0].word, 1);
    await done(page);
    ok(`retake starts on source line ${line} after a paragraph or question boundary`);
  }
  for (const textOnly of [false, true]) {
    const page = await start({ script: "### INTRO\nEvery time I start again,\n[Face small]\nthose words trip me up.\nI can read this sentence.", keep: { "prompter-text-only": textOnly ? "on" : "off" } });
    await say(page, "every time i start again those words trip me up");
    await until(page, { cur: "I can read this sentence." }, "read across the camera cue");
    await silence(page);
    await say(page, "again");
    await until(page, { cur: "Every time I start again," }, "retake crosses the camera cue");
    const marks = await retakes(page);
    assert.equal(marks[0].word, 1);
    assert.equal(marks[0].line, 2);
    await done(page);
    ok(`retake crosses a camera cue (Text only ${textOnly ? "on" : "off"})`);
  }
  {
    const page = await start({ script: "### INTRO\nBreathe in.\nAgain.\nBreathe out." });
    await say(page, "breathe in");
    await silence(page);
    await say(page, "again");
    await until(page, { cur: "Breathe out." }, "a scripted Again after a pause is an ordinary word");
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-retakes")), null);
    await done(page);
    ok("no retake for a scripted Again, even after silence");
  }
  {
    const { page, push } = await withAgent({ voice: true, keep: { "prompter-agent": JSON.stringify({ token: "stand-in", createdAt: Date.now() }) } });
    await say(page, "alpha rivers cross");
    await push([{ kind: "point", text: "Mention the time." }]);
    await page.locator(".ask-pill").click();
    await page.locator(".ask-box").waitFor();
    await silence(page);
    await say(page, "again");
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-retakes")), null);
    assert.equal((await state(page)).heard, "Alpha rivers cross");
    await done(page);
    ok("the Producer's cue holds back retakes");
  }
  {
    const page = await start({ ready: (p) => p.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "prompter-retakes") throw new Error("storage full");
        return set.call(this, key, value);
      };
    }) });
    await say(page, "alpha rivers cross");
    await silence(page);
    await say(page, "again");
    await page.waitForFunction(() => document.querySelector(".status").textContent.includes("download"), null, { timeout: 2000 });
    await silence(page);
    await say(page, "again");
    assert.equal((await retakes(page)).length, 2);
    await done(page);
    ok("retakes download from this tab when storage is full");
  }

  // R starts a take in the stand-in OBS. Two calls for the same sentence must
  // both point at its first word, even if the speaker hasn't resumed yet.
  {
    const obs = await startObsStandin({ port: OBS_PORT });
    try {
      const page = await start({ keep: { "prompter-obs": "on" },
        script: "### **INTRO · 00:00**\n\nHere is the first sentence. Blue mountains meet the sky." });
      await page.locator('.rec-light[data-state="idle"]').waitFor();
      await page.keyboard.press("r");
      await page.locator('.rec-light[data-state="recording"]').waitFor();
      await say(page, "here is the first sentence blue mountains meet");
      for (let n = 0; n < 2; n++) {
        await silence(page);
        await say(page, "again");
        assert.equal((await state(page)).heard, "Here is the first sentence", "only the first sentence stays dim");
      }
      await page.keyboard.press("r");
      await page.locator('.rec-light[data-state="idle"]').waitFor();
      const marks = await page.evaluate(() => JSON.parse(localStorage.getItem("prompter-retakes")));
      assert.equal(marks.length, 2);
      assert.ok(marks[0].take && marks[0].take === marks[1].take);
      assert.ok(marks[0].recordingMs >= 1000 && marks[1].recordingMs > marks[0].recordingMs);
      assert.deepEqual(marks.map((m) => m.word), [6, 6]);
      await say(page, "blue mountains meet");
      assert.equal((await state(page)).heard, "Here is the first sentence. Blue mountains meet");
      await done(page);
      ok("two retakes at word six in one recording have the take name and elapsed milliseconds after Stop");
    } finally { await obs.stop(); }
  }
  // Follow my voice advances a whole line as soon as it hears its last word. "Again" belongs to the
  // sentence just read, even then. The pause here is part of the spoken command.
  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    const script = "### **INTRO · 00:00**\n\nI keep missing this line.\nEvery time I start again,\nthose words trip me up.\nI can read this sentence.\n[Your words: Why?]\nNow I can start speaking.";
    const page = await start({ ...size, script });
    await page.mouse.move(160, 240);
    await say(page, "i keep missing this line");
    await silence(page);
    await say(page, "every time i start again those words trip me up");
    await until(page, { cur: "I can read this sentence." }, "again inside a sentence is read normally");
    await silence(page);
    const dock = page.locator(".dock");
    assert.equal(await dock.getAttribute("data-tucked"), "true");
    await say(page, "again", true);
    assert.equal((await state(page)).cur, "I can read this sentence.", "wait for the final word");
    await say(page, "Again!");
    await until(page, { cur: "Every time I start again,", at: "Every time I start again," }, "back to the first word of the sentence just read");
    await atRest(page);
    assert.equal(await dock.getAttribute("data-tucked"), "true", "a retake keeps the bar tucked");
    await say(page, "every time i start again those words");
    await until(page, { cur: "those words trip me up." }, "follow the repeated words");
    await silence(page);
    await say(page, "again");
    await until(page, { cur: "Every time I start again," }, "repeat in mid-sentence");
    await say(page, "every time i start again those words trip me up i can read this sentence");
    await until(page, { up: true }, "stop for free talk");
    await silence(page);
    await say(page, "again");
    assert.ok((await state(page)).up, "free talk stays free");
    await page.reload();
    await page.locator(".section").first().waitFor();
    const marks = await retakes(page);
    assert.equal(marks.length, 2);
    for (const mark of marks) {
      assert.equal(mark.line, 4);
      assert.equal(mark.text, "Every time I start again,");
      assert.ok(Number.isFinite(Date.parse(mark.time)));
    }
    assert.ok(marks[1].time > marks[0].time);
    ok(`again returns to the spoken sentence, both retakes download after reload (${name})`);
    await done(page);
  }


  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    const page = await start(size);
    await say(page, "alpha rivers cross the valley");
    assert.equal((await state(page)).up, false);
    await say(page, "bravo mountains stand alone");
    await until(page, { up: true, cue: ["why I switched tools"], next: ["Charlie forests hide small birds."], inert: false }, "the question stays in the script");
    const look = await page.evaluate(() => {
      const cue = document.querySelector(".own");
      const next = cue.nextElementSibling;
      const style = getComputedStyle(cue);
      const box = cue.getBoundingClientRect();
      return {
        label: /Your words:/i.test(document.querySelector("main").textContent),
        overlay: !!document.querySelector(".own-words"),
        position: style.position, color: style.color, size: parseFloat(style.fontSize),
        text: parseFloat(getComputedStyle(next).fontSize), gap: next.getBoundingClientRect().top - box.bottom,
        before: cue.previousElementSibling.getBoundingClientRect().bottom, after: next.querySelector("[data-k]").getBoundingClientRect().bottom,
        bar: document.querySelector(".dock").getBoundingClientRect().top, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(!look.label && !look.overlay && look.position === "static" && look.wide <= 0, JSON.stringify(look));
    assert.ok(look.color === "oklch(0.88 0.11 80)" && look.size > look.text && look.gap >= look.text, JSON.stringify(look));
    assert.ok(look.before > 0 && look.after < look.bar, JSON.stringify(look));
    await shot(page, `up-${name}`);

    // Free talk that uses words and whole lines from further on.
    const before = await state(page);
    for (const talk of ["so I was using the old one for years", "delta lakes reflect bright clouds", "foxtrot meadows bloom each spring", "and charlie said that forests are nice", "quebec towers watch the square"]) await say(page, talk);
    await page.waitForTimeout(400); // fixed wait on purpose: proves free talk moves nothing, so there is no state to wait for
    const after = await state(page);
    assert.deepEqual([after.up, after.y, after.at], [true, before.y, before.at], "free talk moves nothing");

    await say(page, "charlie forests", true);
    await until(page, { up: true, heard: "Charlie forests" }, "the words heard so far are dimmed");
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
    const question = page.locator(".own[aria-current]").first();
    if (size.hasTouch) await question.tap(); else await question.click();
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
    await until(page, { up: false, at: "say goodbye" }, "Space closes it");
    await say(page, "bye everyone see you next week");
    await page.waitForTimeout(700); // fixed wait on purpose: proves it does not come back, so there is no state to wait for
    assert.equal((await state(page)).up, false, "and it stays closed");
    ok(`a reminder as the last line waits for a key or a tap, then stays closed (${name})`);
    await done(page);
  }

  {
    const page = await start({ voice: false, script: "### **INTRO · 00:00**\nOne sentence to set up.\nQL: Why did I switch?\nHere is what changed yesterday." });
    const section = page.locator(".section");
    assert.deepEqual(await section.locator("p").allTextContents(), ["One sentence to set up.", "Why did I switch?", "Here is what changed yesterday."]);
    assert.equal(await section.locator(".ql, .own").count(), 0, "an older question has no box or stop");
    await done(page);
  }

  // Light dismissal, selection and moving the line are not requests to leave a question.
  {
    const page = await waiting();
    const question = page.locator(".own[aria-current]");
    const { y } = await state(page);
    await page.mouse.move(683, 890);
    for (const [button, pop] of [["#look-btn", "#look-pop"], [".open-btn", "#open-menu"], ["#screen-btn", "#screen-pop"], ["#voice-btn", "#voice-pop"]]) {
      if (button === "#voice-btn") {
        await page.locator(button).click(); // switch off, then ask for the first-use notice
        await page.evaluate(() => localStorage.removeItem("prompter-voice-ok"));
      }
      await page.locator(button).click();
      await page.locator(pop + ":popover-open").waitFor();
      await question.click({ position: { x: 60, y: 38 } });
      assert.equal(await page.locator(pop).isVisible(), false, pop + " closed");
      await until(page, { up: true, y }, pop + " closes without skipping the question");
    }
    await question.click();
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "the next click goes on");
    await done(page);
    ok("closing Look, Open, Main screen or Follow my voice leaves the question in place");
  }
  {
    const page = await waiting();
    const handle = page.locator(".line-handle");
    const pct = await handle.getAttribute("aria-valuenow");
    await page.mouse.move(683, 890);
    await page.locator("#look-btn").click();
    await handle.click({ position: { x: 250, y: 10 } });
    assert.equal(await page.locator("#look-pop").isVisible(), false);
    assert.ok((await state(page)).up, "closing Look on the line keeps the question waiting");
    assert.ok(!await handle.evaluate((el) => el === document.activeElement), "the line did not take keyboard focus");
    await page.keyboard.press("ArrowDown");
    await until(page, { up: false }, "ArrowDown goes on after closing Look");
    assert.equal(await handle.getAttribute("aria-valuenow"), pct);
    await done(page);
    ok("closing Look on the line leaves ArrowDown to the question");
  }
  {
    const page = await waiting();
    const { x, y } = await page.locator(".own[aria-current]").boundingBox();
    await page.mouse.move(x + 50, y + 38);
    await page.mouse.down();
    await page.mouse.move(x + 440, y + 38, { steps: 8 });
    assert.match(await page.evaluate(() => getSelection().toString()), /swit/i);
    await page.mouse.up();
    assert.ok((await state(page)).up, "selecting words keeps the question waiting");
    await page.mouse.click(x + 570, y + 38);
    await until(page, { up: false }, "a fresh click goes on");
    await done(page);
    ok("selecting text leaves the question waiting");
  }
  {
    const page = await waiting({ width: 390, height: 844, hasTouch: true });
    const handle = page.locator(".line-handle");
    const before = (await handle.boundingBox()).y;
    await page.mouse.move(190, 840);
    await page.locator("#look-btn").tap();
    await page.locator("#look-pop:popover-open").waitFor();
    const touch = await page.context().newCDPSession(page);
    for (const [type, dy] of [["touchStart", 12], ["touchMove", -42], ["touchMove", -65], ["touchEnd", 0]]) {
      await touch.send("Input.dispatchTouchEvent", { type, touchPoints: dy ? [{ x: 18, y: before + dy }] : [] });
    }
    assert.equal(await page.locator("#look-pop").isVisible(), false);
    assert.ok((await handle.boundingBox()).y < before - 50, "the reading line moved");
    assert.ok((await state(page)).up, "dragging the line keeps the question waiting");
    await handle.tap();
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "a tap on the line goes on");
    await done(page);
    ok("a drag moves the reading line, a tap on it goes on");
  }
  }
  if (on("later")) {
  {
    const page = await waiting({ height: 380 });
    await page.mouse.move(683, 375);
    await page.locator("#look-btn").click();
    await scrollPanel(page, "#look-pop", "#look-pop [data-width-step=narrow]");
    await done(page);
    ok("arrow keys, Home and End scroll Look while a question waits");
  }
  {
    const page = await waiting({ hasTouch: true, keep: { "prompter-camframe": "on" } });
    await page.mouse.move(683, 890);
    await page.locator('#camframe-btn[data-state="warn"]').tap();
    await page.locator("#camframe-tip:popover-open").waitFor();
    await page.locator(".own[aria-current]").tap();
    assert.equal(await page.locator("#camframe-tip").isVisible(), false);
    assert.ok((await state(page)).up, "closing the CamFrame tip keeps the question waiting");
    await done(page);
    ok("a touch outside the CamFrame tip closes only the tip");
  }

  // Keys and buttons with Follow my voice on.
  {
    const page = await start();
    const toFirst = async () => { await say(page, "alpha rivers cross the valley bravo mountains stand alone"); await until(page, { up: true }, "up"); };
    await toFirst();
    await page.keyboard.press("ArrowDown");
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "arrow down goes on");
    await page.keyboard.press("Home");
    await atRest(page);
    await toFirst();
    assert.equal(await page.locator(".auto").getAttribute("aria-label"), "Go on");
    await page.mouse.move(683, 890); // the control bar comes back
    await page.locator(".auto").click();
    await until(page, { up: false, at: "Charlie forests hide small birds." }, "Play goes on");
    assert.equal(await page.locator(".auto").getAttribute("aria-label"), "Auto-scroll");
    assert.equal(await page.locator("#voice-btn").getAttribute("data-state"), "on");
    await page.keyboard.press("Home");
    await atRest(page);
    await toFirst();
    const { y } = await state(page);
    await page.mouse.move(683, 300);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400); // fixed wait on purpose: proves the wheel moves nothing, so there is no state to wait for
    assert.equal((await state(page)).y, y, "the wheel does not scroll the script behind it");
    await page.keyboard.press("PageDown");
    await until(page, { up: false, at: "Foxtrot meadows bloom each spring." }, "a section jump leaves it");
    await say(page, "foxtrot meadows bloom each spring");
    await until(page, { up: true, cue: ["what broke", "how I fixed it"] }, "voice goes on in that section");
    await page.keyboard.press("ArrowUp");
    await atRest(page);
    assert.equal((await state(page)).up, false, "arrow up goes back to the script");
    ok("arrow down and Play go on; a section jump and arrow up leave it; the wheel moves nothing");
    await done(page);
  }

  // Text only hides the other reminders, not this one; turned on while one is up, it stays up.
  {
    const page = await start();
    const show = (value) => page.evaluate((v) => document.querySelector(`input[name="show"][value="${v}"]`).click(), value);
    await show("text");
    await page.waitForFunction(() => document.documentElement.dataset.textOnly === "on");
    const on = await page.evaluate(() => document.documentElement.dataset.textOnly);
    assert.equal(on, "on", "Text only is on");
    assert.equal(await page.locator(".own").count(), 5);
    assert.equal(await page.locator(".note").count(), 0);
    await say(page, "alpha rivers cross the valley bravo mountains stand alone");
    await until(page, { up: true, cue: ["why I switched tools"] }, "Text only shows it");
    await shot(page, "text-only");
    await show("all");
    await page.waitForTimeout(300); // fixed wait on purpose: proves the reminder stays up, so there is no state to wait for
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
    await until(page, { up: true, cue: ["why I switched tools"], at: "why I switched tools" }, "auto-scroll stops there");
    const { y } = await state(page);
    await page.waitForTimeout(600); // fixed wait on purpose: proves auto-scroll waits, so there is no state to wait for
    assert.equal((await state(page)).y, y, "and waits");
    await page.keyboard.press("Space");
    await page.waitForFunction((from) => scrollY > from, y);
    const on = await state(page);
    assert.ok(!on.up && on.y > y, "Space goes on, and it scrolls on by itself");
    assert.equal(await page.locator(".auto").getAttribute("aria-pressed"), "true");
    await until(page, { up: true, cue: ["what broke", "how I fixed it"] }, "to the next stop");
    await page.keyboard.press("ArrowDown");
    await until(page, { up: true, cue: ["one more story"] }, "and the one after a single line");
    await page.keyboard.press("ArrowDown");
    await until(page, { up: true, cue: ["say goodbye"] }, "and the last");
    await page.keyboard.press("Space");
    await page.waitForTimeout(600); // fixed wait on purpose: proves it does not come back, so there is no state to wait for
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
    const before = await state(page);
    await page.mouse.wheel(0, 500);
    await atRest(page);
    assert.ok((await state(page)).up && (await state(page)).y > before.y, "a long question can scroll in place");
    const place = (await state(page)).y;
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    assert.equal((await state(page)).y, place, "a resize from the address bar leaves a long question where it was");
    await page.setViewportSize({ width: 390, height: 900 });
    await atRest(page);
    assert.equal((await state(page)).y, place, "extra room below does not restart the question");
    await page.keyboard.press("Space");
    await until(page, { up: false, at: "Bravo mountains stand alone." }, "go on after a long question");
    ok("a reminder as the first line, and one longer than the screen");
    await done(page);
  }

  // A section that ends with a reminder: a jump past it is past it, by voice and by auto-scroll.
  const ENDS = `### **ONE · 00:00**

Alpha rivers cross the valley.
[Your words: the old way]

### **TWO · 01:00**

[Your words: the new way]
Bravo mountains stand alone.
Charlie forests hide small birds.
[Your words: one last thing]

### **THREE · 02:00**

Delta lakes reflect bright clouds.
Echo canyons repeat every shout.
`;
  {
    const page = await start({ script: ENDS });
    await say(page, "alpha rivers cross the valley");
    await until(page, { up: true, cue: ["the old way", "the new way"], next: ["Bravo mountains stand alone."] }, "one stop over two sections");
    await page.keyboard.press("PageDown");
    await until(page, { up: true, cue: ["the new way"] }, "after a jump only the section's own reminder shows");
    await page.keyboard.press("PageDown");
    await atRest(page);
    assert.equal((await state(page)).up, false, "the reminder that ends section two is behind the reader");
    await say(page, "delta lakes reflect bright clouds");
    await until(page, { up: false, cur: "Echo canyons repeat every shout." }, "voice follows in section three");
    await page.keyboard.press("PageUp");
    await until(page, { up: true, cue: ["the new way"] }, "back up to section two");
    await page.locator("#voice-btn").evaluate((el) => el.click());
    await page.waitForTimeout(200); // fixed wait on purpose: proves it stays up, so there is no state to wait for
    assert.equal((await state(page)).up, true, "voice turned off leaves it up");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".edge, .reading-line")].some((el) => el.inert)), false, "the script controls stay available");
    await page.keyboard.press("Space");
    await until(page, { up: false, at: "Bravo mountains stand alone.", inert: false }, "and Space goes on");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".edge, .reading-line")].some((el) => el.inert)), false);
    await done(page);
  }
  {
    const page = await start({ script: ENDS, voice: false, reducedMotion: "no-preference" });
    await page.keyboard.press("PageDown");
    await atRest(page);
    await page.keyboard.press("PageDown");
    await atRest(page);
    const { y } = await state(page);
    for (let i = 0; i < 30; i++) await page.keyboard.press("]");
    await page.keyboard.press("Space");
    await page.waitForFunction((from) => scrollY > from, y);
    const now = await state(page);
    assert.ok(!now.up && now.y > y, "auto-scroll rolls on from the heading after it");
    await done(page);
  }
  ok("a section jump past a reminder that ends a section, by voice and auto-scroll");

  // A jump from the scene rail and from the Scenes page while a reminder is up.
  {
    const obs = await startObsStandin({ port: OBS_PORT });
    try {
      const extra = Array.from({ length: 40 }, (_, i) => `\n### Scene ${i + 3}\nMore words to read here.\n`).join("");
      const long = await waiting({ script: SCRIPT + extra, keep: { "prompter-obs": "on" } });
      await long.mouse.move(4, 450);
      await long.waitForFunction(() => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
      await scrollPanel(long, ".rec-rail", ".rail-all");
      await done(long);
      ok("arrow keys, Home and End scroll the scene rail while a question waits");

      const phone = await waiting({ width: 390, height: 844, hasTouch: true, keep: { "prompter-obs": "on" } });
      await phone.locator(".rec-rail").tap();
      await phone.locator(".rec-rail:focus-within").waitFor();
      const question = phone.locator(".own[aria-current]");
      await question.tap();
      assert.equal(await phone.locator(".rec-rail:focus-within").count(), 0);
      assert.ok((await state(phone)).up, "closing the rail keeps the question waiting");
      await phone.locator(".rec-rail").tap();
      await phone.locator(".rec-rail:focus-within").waitFor();
      await phone.locator(".line-handle").tap();
      assert.equal(await phone.locator(".rec-rail:focus-within").count(), 0);
      assert.ok((await state(phone)).up, "closing the rail on the line also waits");
      await phone.locator(".line-handle").tap();
      await until(phone, { up: false }, "the next tap on the line goes on");
      await done(phone);
      ok("a tap outside the scene rail closes only the rail");

      const page = await start({ keep: { "prompter-obs": "on" } });
      const rail = async () => {
        await page.mouse.move(4, 450);
        await page.waitForFunction(() => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
      };
      const toFirst = async () => { await say(page, "alpha rivers cross the valley bravo mountains stand alone"); await until(page, { up: true, cue: ["why I switched tools"] }, "up"); };
      await toFirst();
      await rail();
      await page.locator(".rail-go").nth(1).click();
      await until(page, { up: false, inert: false, at: "Foxtrot meadows bloom each spring." }, "the rail jumps and closes it");
      await page.keyboard.press("Home");
      await atRest(page);
      await toFirst();
      await rail();
      await page.locator(".rail-all").click();
      await page.locator('.scenes-page .scene-row[data-i="2"]').first().click();
      await until(page, { up: false, inert: false, at: "Papa gardens grow sweet herbs." }, "so does the Scenes page");
      await say(page, "papa gardens grow sweet");
      await until(page, { up: false, cur: "Papa gardens grow sweet herbs." }, "and voice follows there");
      ok("a scene picked on the rail or the Scenes page closes the reminder and jumps");
      await done(page);
    } finally { await obs.stop(); }
  }

  // The lowest reading line: the next line still clears the control bar.
  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    const page = await start({ ...size, keep: { "prompter-line": "0.75" } });
    await say(page, "alpha rivers cross the valley bravo mountains stand alone");
    await until(page, { up: true }, "up");
    await page.waitForTimeout(400); // fixed wait on purpose: its slide-in (260 ms) ends before it is measured
    const low = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return { line: box(".reading-line").top / innerHeight, next: box(".own[aria-current] + .para [data-k]").bottom, bar: box(".dock").top, cue: box(".own[aria-current]").top };
    });
    await shot(page, `low-line-${name}`);
    assert.ok(low.next <= low.bar && low.cue > 0 && Math.abs(low.cue - low.line * (size.height || 900)) < 5, JSON.stringify(low));
    await page.keyboard.press("Space");
    assert.ok(await page.evaluate(() => document.querySelector(".reading-line").getBoundingClientRect().top > innerHeight * 0.7), "the chosen reading line comes back");
    ok(`with the reading line at its lowest the next line is clear of the control bar (${name})`);
    await done(page);
  }

  {
    const page = await start({ height: 701, voice: false, keep: { "prompter-line": "0.5056" } });
    const handle = page.locator(".line-handle");
    await handle.press("ArrowDown");
    assert.equal(await handle.getAttribute("aria-valuenow"), "51", "a rounded position still moves down");
    await done(page);
  }

  // Text above a question can rewrap while the prompter waits. Keep the question and all
  // three opening words clear of the controls, even across a short landing line.
  for (const [width, height] of [[390, 844], [1366, 900]]) {
    for (const line of ["0.34", "0.75"]) {
      const script = SCRIPT.replace("Charlie forests hide small birds.", "Right.\nThat works well.");
      const page = await start({ width, height, script, keep: { "prompter-line": line } });
      await say(page, "alpha rivers cross the valley bravo mountains stand alone");
      await until(page, { up: true }, "at the question");
      const checkPlace = async () => {
        const [distance, room] = await page.evaluate(() => {
          const box = (s) => document.querySelector(s).getBoundingClientRect();
          return [Math.abs(box(".own[aria-current]").top - box(".reading-line").top), box(".dock").top - box('[data-k="3"]').bottom];
        });
        assert.ok(distance < 5 && room > 0, `question ${distance}px from line, room ${room}px, ${width} at ${line}`);
      };
      for (let i = 0; i < 3; i++) await page.keyboard.press("=");
      await checkPlace();
      await page.setViewportSize({ width: width === 390 ? 800 : 700, height: 720 });
      await atRest(page);
      await checkPlace();
      for (const [selector, value] of [[".width", 95], [".line-height", 140], [".para-space", 150], ['input[name="layout"][value="paragraphs"]', null]]) {
        await page.locator("#look-pop " + selector).evaluate((el, v) => {
          if (v === null) el.click();
          else { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }
        }, value);
        await checkPlace();
      }
      await page.locator(".line-handle").press("ArrowDown");
      await page.keyboard.press("Space");
      if (line === "0.75") assert.equal(await page.locator(".line-handle").getAttribute("aria-valuenow"), "75");
      await done(page);
    }
  }
  ok("the waiting question keeps its place through text and window size changes, even with a short landing line");

  // A swipe on a short question stays put. Enlarge it past the screen and it can scroll.
  {
    const page = await start({ width: 390, height: 844, hasTouch: true });
    await say(page, "alpha rivers cross the valley bravo mountains stand alone");
    await until(page, { up: true }, "at the question");
    const touch = await page.context().newCDPSession(page);
    const swipe = async () => {
      const before = await page.evaluate(() => scrollY);
      for (const [type, y] of [["touchStart", 640], ["touchMove", 540], ["touchMove", 440], ["touchEnd", 0]]) {
        await touch.send("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: 180, y }] : [] });
      }
      await atRest(page);
      return (await page.evaluate(() => scrollY)) - before;
    };
    assert.equal(await swipe(), 0, "a short question waits");
    for (let i = 0; i < 20; i++) await page.keyboard.press("=");
    assert.ok(await swipe() > 0, "the enlarged question scrolls");
    await done(page);
  }
  ok("a swipe only scrolls a question that needs the room");

  // The text width: both texts keep one left edge and room at both sides, however wide the column is.
  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    for (const width of ["narrow", "full", "100"]) {
      const script = (cue) => `### **ONE · 00:00**\n\n[Your words: ${cue}]\nAlpha rivers cross.\n`;
      for (const cue of ["hi", "why I moved every one of my projects over to the new tool, and what I would do differently today"]) {
        const page = await start({ ...size, script: script(cue), keep: { "prompter-width": width } });
        await until(page, { up: true, cue: [cue] }, "up");
        const [a, b] = await page.evaluate(() => [".own[aria-current]", ".own[aria-current] + .para"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(document.documentElement.clientWidth - r.right)]; }));
        assert.deepEqual(a, b, `one left edge (${name}, ${width})`);
        assert.ok(a[0] >= 12 && Math.abs(a[0] - a[1]) <= 1, `room at both sides (${name}, ${width}): ${a}`);
        await done(page);
      }
    }
  }
  ok("both texts share a left edge, with room at both sides, at Narrow, Full and the widest slider (desktop and phone)");

  // The Producer's cue over a reminder: the pill never covers its words, and the box takes its turn.
  for (const [name, size] of [["desktop", {}], ["phone", { width: 390, height: 844, hasTouch: true }]]) {
    for (const line of ["0.4", "0.75"]) {
      const context = { ...size, keep: { "prompter-line": line, "prompter-width": "full", "prompter-agent": JSON.stringify({ token: "stand-in", createdAt: Date.now() }) } };
      const { page, push } = await withAgent(context);
      for (let i = 0; i < 30; i++) await page.keyboard.press("]");
      await page.locator(".dock-btn.auto").evaluate((el) => { el.click(); el.blur(); });
      await until(page, { up: true, cue: ["why I switched tools"] }, "auto-scroll stops at it");
      await push([{ kind: "point", text: "Say where the files end up." }]);
      await page.locator(".ask-pill").waitFor();
      await page.waitForTimeout(400); // fixed wait on purpose: the pill's entrance ends before it is measured
      const covered = () => page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const pill = box(".ask-pill");
        const note = document.querySelector(".toast");
        note.dataset.show = "true";
        const hits = [".own[aria-current]", ".own[aria-current] + .para [data-k]"].flatMap((s) => [["pill", pill], ["note", note.getBoundingClientRect()]].filter(([, p]) => p.bottom > box(s).top && p.top < box(s).bottom).map(([n]) => `${n} on ${s}`));
        delete note.dataset.show;
        return hits;
      });
      await shot(page, `cue-pill-${name}-${line === "0.4" ? "mid" : "low"}`);
      assert.deepEqual(await covered(), [], `nothing covers its words (${name}, line at ${line})`);
      if (name === "phone" && line === "0.75") { // the control bar grows (a note over it): the reminder moves up, and the pill with it
        const cueTop = () => page.evaluate(() => document.querySelector(".own[aria-current]").getBoundingClientRect().top);
        const before = await cueTop();
        await page.evaluate(() => { const row = document.createElement("div"); row.id = "taller"; row.style.blockSize = "90px"; document.querySelector(".dock-wrap").prepend(row); });
        await page.waitForTimeout(500); // fixed wait on purpose: the moves end before they are measured
        assert.ok(await cueTop() < before - 40, "a taller control bar pushes the reminder up");
        assert.deepEqual(await covered(), [], "and the pill and the note move with it");
        await page.evaluate(() => document.querySelector("#taller").remove());
        await page.waitForTimeout(500); // fixed wait on purpose: the moves end before they are measured
        assert.deepEqual([await cueTop(), await covered()], [before, []], "and back");
      }
      const inert = () => page.evaluate(() => ["main", ".reading-line", ".own[aria-current]"].map((s) => !!document.querySelector(s).closest("[inert]")));
      const { y } = await state(page);
      await page.locator(".ask-pill").click();
      await page.locator(".ask-box").waitFor();
      assert.deepEqual(await inert(), [true, true, true], "the box covers the reminder too");
      await page.keyboard.press("Escape");
      await page.locator(".ask-box").waitFor({ state: "hidden" });
      await page.waitForTimeout(500); // fixed wait on purpose: proves auto-scroll still waits, so there is no state to wait for
      assert.deepEqual(await inert(), [false, false, false], "closed, the script is reachable again");
      const now = await state(page);
      assert.deepEqual([now.up, now.y], [true, y], "and auto-scroll still waits");
      await page.keyboard.press("Space");
      await until(page, { up: false, inert: false }, "Space goes on");
      await page.waitForFunction((from) => scrollY > from, y);
      assert.ok((await state(page)).y > y, "and auto-scroll rolls on");
      await done(page);
    }
    ok(`the Producer's cue over a reminder: the pill and the speech note clear of its words, the box opens and closes over it, auto-scroll waits for Space (${name})`);
  }

  }
  return { checks, screenshots };
}
