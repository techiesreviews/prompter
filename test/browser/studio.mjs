// A script that comes from Studio (TOOLS-651): saving it again keeps the reader's place and the retake marks,
// a change made during a take waits until it ends, and a script opened by hand is never replaced.
// The Studio Helper on 127.0.0.1:47830 is a stand-in made with page routes.
import assert from "node:assert/strict";
import { join } from "node:path";
import { videoKey } from "../../src/obs.mjs";
import { startObsStandin } from "../obs-standin.mjs";
import { measure } from "../ux/pictures.mjs";
import { SPEECH_STUB } from "./page.mjs";

const HELPER = "http://127.0.0.1:47830";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const WORDS = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "Mike", "November", "Oscar", "Papa", "Quebec", "Romeo", "Sierra", "Tango"];
const lines = (video) => WORDS.map((word) => `${word} reads one calm line of ${video}.`);
const scriptOf = (list) => `### **INTRO · 00:00**\n\n${list.join("\n\n")}\n`;

/** A browser that does not know `@scope` drops each such rule with all that is in it. */
const WITHOUT_SCOPE = () => {
  const { replaceSync } = CSSStyleSheet.prototype;
  CSSStyleSheet.prototype.replaceSync = function (css) {
    let kept = "", from = 0;
    for (let at; (at = css.indexOf("@scope", from)) >= 0;) {
      kept += css.slice(from, at);
      let open = 0;
      for (from = at; from < css.length; from++) {
        if (css[from] === "{") open++;
        if (css[from] === "}" && !--open) { from++; break; }
      }
    }
    return replaceSync.call(this, kept + css.slice(from));
  };
};

/** The same lines, with a section after them to jump to. */
const twoSections = (list) => `${scriptOf(list)}\n### **OUTRO · 00:30**\n\n${lines("the end").join("\n\n")}\n`;

/** Voice following without a microphone: it listens and hears nothing. */
const SILENT_VOICE = () => {
  localStorage.setItem("prompter-voice-ok", "yes");
  window.SpeechRecognition = class { start() {} stop() { this.onend?.(); } abort() {} };
  delete window.webkitSpeechRecognition;
};

/** A link's script is unpacked only once the test says so (window.__unpack()). */
const SLOW_UNPACKING = () => {
  const Real = window.DecompressionStream;
  const go = new Promise((done) => { window.__unpack = done; });
  window.DecompressionStream = class {
    constructor(kind) {
      const real = new Real(kind);
      const slow = new TransformStream({ async transform(part, out) { await go; out.enqueue(part); } });
      this.writable = slow.writable;
      this.readable = slow.readable.pipeThrough(real);
    }
  };
};

/** Starts pages beside a stand-in Studio Helper (test/ux/ uses it too). `save` and `choose` do what Studio does. */
export function besideStudio({ browser, base, device = { viewport: { width: 1366, height: 900 } } }) {
  return async ({ active = "a", a = scriptOf(lines("video one")), voice = false, obs = null, titles = {}, more = {}, scope = true } = {}) => {
    const context = await browser.newContext({ ...device, reducedMotion: "reduce" });
    const files = { a, b: scriptOf(lines("video two")), ...more };
    const studio = { active, events: [], waiting: null };
    const answer = (route, body, status = 200) => route.fulfill({ status, headers: CORS, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {}); // safe to drop: the page closed or reloaded while this answer was held back
    // As the real helper: every event newer than the asked number, or none when the asked time is over.
    const reply = (asked) => {
      if (studio.waiting === asked) studio.waiting = null;
      clearTimeout(asked.timer);
      answer(asked.route, { seq: studio.events.length, events: studio.events.slice(asked.since) });
    };
    const poll = (route) => {
      const { since, timeoutMs } = route.request().postDataJSON();
      const asked = { route, since };
      if (studio.events.length !== since) return reply(asked); // A restarted helper can also answer with a lower number.
      asked.timer = setTimeout(reply, timeoutMs, asked);
      studio.waiting = asked;
    };
    const tell = (event) => {
      studio.events.push(event);
      if (studio.waiting) reply(studio.waiting);
    };
    await context.route(`${HELPER}/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return answer(route, {});
      if (pathname === "/api/health") return answer(route, { ok: true });
      if (pathname === "/api/videos") return answer(route, { videos: Object.keys(files).map((id) => ({ id, title: titles[id] ?? `Video ${id}` })), activeId: studio.active });
      if (pathname === "/api/active" && route.request().method() === "POST") {
        // As the real helper: every page hears of it first, then the one that chose gets its answer.
        const { id } = route.request().postDataJSON();
        if (studio.refuse) return Promise.resolve(studio.slow).then(() => answer(route, {}, 409));
        return Promise.resolve(studio.slow).then(() => { studio.active = id; tell({ type: "active-changed", videoId: id }); return answer(route, { id }); });
      }
      if (pathname === "/api/active") return answer(route, { id: studio.active });
      if (pathname === "/api/events/poll") return poll(route);
      const [, id, role] = pathname.match(/^\/api\/videos\/([^/]+)\/role\/([^/]+)$/) || [];
      return role === "prompter" && files[id] ? answer(route, { text: files[id] }) : answer(route, {}, 404);
    });
    if (voice) await context.addInitScript(SILENT_VOICE);
    if (!scope) await context.addInitScript(WITHOUT_SCOPE);
    if (obs) await context.addInitScript((port) => {
      localStorage.setItem("prompter-obs", "on");
      localStorage.setItem("prompter-obs-address", `127.0.0.1:${port}`);
    }, obs.port);
    const page = await context.newPage();
    page.on("pageerror", (e) => { throw e; });
    await page.goto(base);
    return {
      page, files, studio, context,
      restart(id) {
        studio.active = id;
        studio.events = [];
        if (studio.waiting) reply(studio.waiting);
      },
      save(id, text) { files[id] = text; tell({ type: "file-changed", videoId: id, role: "prompter" }); },
      choose(id) { studio.active = id; tell({ type: "active-changed", videoId: id }); },
    };
  };
}

export async function run({ browser, base, out }) {
  const checks = [];
  const screenshots = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };
  const start = besideStudio({ browser, base });
  const shows = (page, words) => page.locator(".script [data-k]", { hasText: words }).first().waitFor({ timeout: 5000 });
  // A refusal can appear before Studio finishes checking which video is saved.
  const watchPick = async (page, refuse) => {
    await page.evaluate(type => {
      window.menuAnswered = false;
      document.querySelector("techies-suite").addEventListener(type, () => { window.menuAnswered = true; }, { once: true });
    }, refuse ? "techies:videorefused" : "techies:videoselect");
    return () => page.waitForFunction(() => window.menuAnswered, null, { timeout: 5000 });
  };
  const never = async (page, words) => {
    await page.waitForTimeout(700); // long enough for the stand-in's answer to arrive and be drawn
    assert.equal(await page.locator(".script [data-k]", { hasText: words }).count(), 0, `"${words}" must not be shown`);
  };
  /** Puts the line on the reading line, as a reader who scrolled there. */
  const readAt = async (page, words) => {
    await page.evaluate((w) => {
      const el = [...document.querySelectorAll(".script [data-k], .script .own")].find((l) => l.textContent.includes(w));
      window.scrollBy(0, el.getBoundingClientRect().top - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
    }, words);
    await settled(page);
  };
  // The page has stopped scrolling: the same place for 15 frames in a row.
  const settled = (page) => page.evaluate(() => new Promise((done) => {
    let last = -1, same = 0;
    const look = () => {
      same = window.scrollY === last ? same + 1 : 0;
      last = window.scrollY;
      if (same >= 15) done(); else requestAnimationFrame(look);
    };
    look();
  }));
  const at = (page) => page.evaluate(() => {
    const y = document.querySelector(".reading-line").getBoundingClientRect().top;
    const el = [...document.querySelectorAll(".script [data-k]")].findLast((l) => l.getBoundingClientRect().top <= y + 6);
    return { text: el?.textContent.trim() || "", top: Math.round((el?.getBoundingClientRect().top ?? 0) - y) };
  });

  { // The place, with the script open and nobody reading aloud.
    const { page, save, context } = await start();
    await shows(page, "Alpha reads");
    await page.evaluate(() => document.fonts.ready);
    await readAt(page, "Lima");
    const before = await at(page);
    assert.match(before.text, /^Lima/);
    const more = lines("video one").toSpliced(1, 0, "A new opening line was added.", "And one more after it.");
    save("a", scriptOf(more));
    await shows(page, "A new opening line");
    await settled(page);
    const after = await at(page);
    assert.match(after.text, /^Lima/);
    assert.ok(Math.abs(after.top - before.top) <= 4, `the line stays where it was (${before.top} → ${after.top})`);
    const file = join(out, "studio-place-kept.png");
    await page.screenshot({ path: file });
    screenshots.push(file);
    ok("a saved correction above the reader keeps the same line at the reading line");

    save("a", scriptOf(more.filter((line) => !line.startsWith("Lima"))));
    await page.locator(".script [data-k]", { hasText: "Lima" }).first().waitFor({ state: "detached" });
    await settled(page);
    assert.match((await at(page)).text, /^(Kilo|Mike)/);
    ok("when the current line is removed, the reader lands on a line beside it");
    await context.close();
  }

  { // Retake marks.
    const { page, files, save, context } = await start();
    await shows(page, "Alpha reads");
    const mark = await page.evaluate(() => Number([...document.querySelectorAll(".script [data-k]")].find((l) => l.textContent.includes("Hotel")).dataset.source));
    await page.evaluate((book) => localStorage.setItem("prompter-retakes", JSON.stringify(book)), [{ script: videoKey([files.a]), line: mark, text: "Hotel" }]);
    save("a", scriptOf(["A new opening line was added.", ...lines("video one")]));
    await shows(page, "A new opening line");
    const moved = await page.evaluate(() => {
      const [saved] = JSON.parse(localStorage.getItem("prompter-retakes"));
      return { hidden: document.querySelector('[data-action="retakes"]').hidden, text: document.querySelector(`.script [data-source="${saved.line}"]`)?.textContent || "" };
    });
    assert.equal(moved.hidden, false, "Download retakes is still there");
    assert.match(moved.text, /Hotel/);
    ok("a retake mark stays with its line after a saved correction");
    await context.close();
  }

  { // During a take: auto-scroll stands for it here.
    const { page, save, choose, context } = await start();
    await shows(page, "Alpha reads");
    const auto = page.locator(".auto");
    await auto.click();
    assert.equal(await auto.getAttribute("aria-pressed"), "true");
    save("a", scriptOf(["A new opening line was added.", ...lines("video one")]));
    await never(page, "A new opening line");
    await auto.click();
    await shows(page, "A new opening line");
    ok("a save during a take waits, and shows when the take ends");

    await auto.click();
    choose("b");
    await never(page, "video two");
    await auto.click();
    await shows(page, "Alpha reads one calm line of video two");
    save("b", scriptOf(["Video two got a new line.", ...lines("video two")]));
    await shows(page, "Video two got a new line");
    ok("another video chosen during a take opens when it ends, and its later saves come through");

    await auto.click();
    choose("a");
    await never(page, "video one");
    save("a", scriptOf(["Video one got a new line.", ...lines("video one")]));
    await never(page, "video one");
    choose("b");
    await never(page, "video one");
    await auto.click();
    await never(page, "video one");
    await shows(page, "Video two got a new line");
    ok("back to the video on screen during a take: another one, saved meanwhile, does not open");
    await context.close();
  }

  {
    const { page, context, studio } = await start({ active: "" });
    // The suite menu lives in the reading bar. A demo opens it without choosing a Studio video.
    await page.locator('[data-action="demo"]').click();
    await page.locator("techies-suite .trigger").click();
    const picker = page.locator("techies-suite .video-select");
    await picker.waitFor({ timeout: 5000 });
    assert.equal(await picker.inputValue(), "");
    assert.equal(await picker.locator("option:checked:disabled").textContent(), "No video selected");
    assert.equal(studio.active, "");
    await never(page, "video one");
    await picker.selectOption("b");
    await shows(page, "video two");
    ok("no video opens until one is chosen");
    await context.close();
  }

  { // An older helper restarts with no events left to replay.
    const { page, studio, restart, save, context } = await start();
    await shows(page, "video one");
    await page.locator("techies-suite .trigger").click();
    const picker = page.locator("techies-suite .video-select");
    studio.refuse = true;
    const notice = page.locator("techies-suite .video-note");
    const refused = await watchPick(page, true);
    await picker.selectOption("b");
    await refused();
    await notice.waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await notice.textContent(), "Studio could not open “\u2068Video b\u2069”.");
    assert.equal(await notice.getAttribute("title"), "Video b");
    assert.equal(await page.locator("techies-suite").getAttribute("refusal-note"), null);
    assert.equal(await page.getByText("Studio could not open").count(), 1, "only the picker reports the refusal");
    assert.equal(await picker.inputValue(), "a");
    await shows(page, "video one");
    const file = join(out, "studio-restored.png");
    await page.screenshot({ path: file });
    screenshots.push(file);
    await page.locator("techies-suite .trigger").click();
    assert.equal(await page.getByText("Studio could not open").count(), 0, "no refusal on the reading screen");
    await page.locator("techies-suite .trigger").click();
    assert.equal(await notice.textContent(), "", "closing the menu clears the refusal");
    ok("after a refusal the picker and script both show the saved video");
    save("a", scriptOf(["Corrected first line."]));
    await shows(page, "Corrected first line");
    restart("b");
    await shows(page, "video two");
    assert.equal(await picker.inputValue(), "b");
    save("b", scriptOf(["The next save."]));
    await shows(page, "The next save");
    ok("after the helper restarts at zero the new video opens and its saves come through");
    await context.close();
  }

  { // A reply belongs to the menu in which the choice was made.
    const { page, studio, context } = await start();
    await shows(page, "video one");
    await page.locator(".file-input").setInputFiles({ name: "local.md", mimeType: "text/markdown", buffer: Buffer.from(scriptOf(lines("my local file"))) });
    await shows(page, "my local file");
    studio.refuse = true;
    let answer;
    studio.slow = new Promise(resolve => { answer = resolve; });
    const trigger = page.locator("techies-suite .trigger");
    const picker = page.locator("techies-suite .video-select");
    await trigger.click();
    const refused = await watchPick(page, true);
    await picker.selectOption("b");
    await trigger.click();
    await trigger.click();
    answer();
    await refused();
    assert.equal(await picker.inputValue(), "a");
    assert.equal(await page.locator("techies-suite .video-note").textContent(), "");
    await never(page, "video one");
    await shows(page, "my local file");
    studio.refuse = false;
    await picker.selectOption("b");
    await shows(page, "video two");
    assert.equal(await picker.inputValue(), "b");
    ok("a late refusal leaves the file open and the reopened menu clear for a retry");
    await context.close();
  }

  for (const refuse of [false, true]) { // A file dropped before the Studio Helper has answered.
    const { page, studio, context } = await start();
    await shows(page, "Alpha reads");
    studio.refuse = refuse;
    let answers;
    studio.slow = new Promise((go) => { answers = go; });
    await page.locator("techies-suite .trigger").click();
    const posted = page.waitForRequest((request) => request.url().endsWith("/api/active") && request.method() === "POST");
    await page.locator("techies-suite .video-select").selectOption("b");
    await posted;
    await page.locator(".file-input").setInputFiles({ name: "newer.md", mimeType: "text/markdown", buffer: Buffer.from(scriptOf(lines("the newer file"))) });
    await shows(page, "the newer file");
    const answered = await watchPick(page, refuse);
    answers();
    await answered();
    await never(page, "video two");
    await shows(page, "the newer file");
    ok(`a file opened just after a video was chosen here stays after a late ${refuse ? "refusal" : "success"}`);
    await context.close();
  }

  { // A real take, in a stand-in OBS that says yes and only records a moment later.
    const obs = await startObsStandin();
    obs.startLag = 2000;
    const { page, choose, context } = await start({ obs });
    try {
      await shows(page, "Alpha reads");
      const light = (state) => page.locator(`.rec-light[data-state="${state}"]`).waitFor({ timeout: 8000 });
      await page.locator('.obs[data-state="on"]').waitFor({ state: "attached", timeout: 8000 });
      await page.keyboard.press("r");
      for (const end = Date.now() + 3000; !obs.requests("StartRecord").length;) {
        assert.ok(Date.now() < end, "OBS is asked to record");
        await page.waitForTimeout(20); // a poll: the page shows nothing when the stand-in is asked
      }
      await light("starting");
      choose("b");
      await never(page, "video two");
      assert.equal(obs.record.active, false, "still in the gap before OBS records");
      await light("recording");
      await page.evaluate(() => {
        window.showDirectoryPicker = async () => { throw new DOMException("closed", "AbortError"); };
        document.querySelector('#open-menu [data-action="open-folder"]').click();
      });
      await never(page, "video two");
      await page.keyboard.press("r");
      await shows(page, "Alpha reads one calm line of video two");
      assert.equal(obs.record.active, false, "the take had ended");
      ok("a video chosen after OBS said yes, before it records, opens only when the take has ended");

      obs.startLag = 20;
      await page.keyboard.press("r");
      await light("recording");
      await page.evaluate(() => {
        const text = File.prototype.text;
        const go = new Promise((done) => { window.__read = done; });
        File.prototype.text = async function () { await go; return text.call(this); };
      });
      await page.locator(".file-input").setInputFiles({ name: "slow.md", mimeType: "text/markdown", buffer: Buffer.from(scriptOf(lines("the slow file"))) });
      choose("a");
      await never(page, "video one");
      await page.evaluate(() => window.__read());
      await never(page, "the slow file");
      await page.keyboard.press("r");
      await shows(page, "the slow file");
      await never(page, "video one");
      ok("a file opened here during a take opens after it, also when Studio switches video while the file is read");
      choose("b");
      await never(page, "video two");
      const picker = page.locator("techies-suite .video-select");
      await page.locator("techies-suite .trigger").click();
      await picker.selectOption("a");
      await shows(page, "Alpha reads one calm line of video one");
      ok("a file opened here stays when Studio switches, until a video is picked in the menu here");
    } finally {
      await context.close();
      await obs.stop();
    }
  }

  { // After a reload.
    const { page, studio, save, context } = await start();
    await shows(page, "Alpha reads");
    // The script appears before its link is ready. Reload that link with no active Studio video.
    await page.waitForFunction(() => location.hash.startsWith("#s="));
    studio.active = "";
    studio.waiting = null;
    await page.reload();
    await shows(page, "Alpha reads");
    save("a", scriptOf(["Saved after the reload.", ...lines("video one")]));
    await shows(page, "Saved after the reload");
    ok("after a reload, Studio's later saves still come through");
    await context.close();
  }

  { // A reload of a script's link that takes long to unpack, with no OBS.
    const { page, choose, context } = await start();
    await shows(page, "Alpha reads");
    await page.waitForFunction(() => location.hash.startsWith("#s="));
    await context.addInitScript(SLOW_UNPACKING);
    const helper = page.waitForRequest((request) => request.url().endsWith("/api/events/poll"));
    await page.reload();
    await helper;
    await never(page, "Alpha reads");
    choose("b");
    await never(page, "video two");
    await page.evaluate(() => window.__unpack());
    await shows(page, "Alpha reads one calm line of video two");
    await never(page, "video one");
    ok("a video chosen in Studio while a reloaded link still unpacks opens after it");
    await context.close();
  }

  { // Studio saves the script while its reloaded link still unpacks.
    const { page, save, context } = await start();
    await shows(page, "Alpha reads");
    await page.waitForFunction(() => location.hash.startsWith("#s="));
    await context.addInitScript(SLOW_UNPACKING);
    const helper = page.waitForRequest((request) => request.url().endsWith("/api/events/poll"));
    await page.reload();
    await helper;
    save("a", scriptOf(["Corrected while it unpacked.", ...lines("video one")]));
    await never(page, "Corrected while");
    await page.evaluate(() => window.__unpack());
    await shows(page, "Corrected while it unpacked");
    ok("a script saved in Studio while its reloaded link still unpacks shows the correction");
    await context.close();
  }

  { // Reads that never answer. The page's own 10 and 30 seconds pass in less than one here.
    const { page, choose, context } = await start({ more: { c: scriptOf(lines("video three")) } });
    await context.addInitScript(() => {
      const wait = window.setTimeout;
      window.setTimeout = (go, ms, ...rest) => wait(go, ms === 10_000 || ms === 30_000 ? 900 : ms, ...rest);
    });
    let asked = 0;
    await context.route(`${HELPER}/api/videos/b/role/*`, () => { asked++; }); // no answer
    await page.reload();
    await shows(page, "Alpha reads");
    await page.locator("techies-suite .trigger").click();
    const answered = await watchPick(page, false);
    await page.locator("techies-suite .video-select").selectOption("b");
    await answered();
    await page.locator(".file-input").evaluate(() => { File.prototype.text = () => new Promise(() => {}); });
    await page.locator(".file-input").setInputFiles({ name: "never.md", mimeType: "text/markdown", buffer: Buffer.from("x") });
    await page.getByText("never.md could not be read").waitFor({ timeout: 5000 });
    ok("a file that never answers says that it could not be read");
    choose("c");
    await shows(page, "Alpha reads one calm line of video three");
    assert.ok(asked > 0);
    ok("a picked video that never answers makes way for the video Studio switched to since");
    const silentSave = (route) => { if (route.request().method() !== "POST" && route.request().method() !== "GET") return route.fallback(); }; // no answer
    await context.route(`${HELPER}/api/active`, silentSave);
    const picker = page.locator("techies-suite .video-select");
    await picker.selectOption("a");
    await shows(page, "Alpha reads one calm line of video one");
    assert.equal(await picker.inputValue(), "a");
    await context.unroute(`${HELPER}/api/active`, silentSave);
    await picker.selectOption("c");
    await shows(page, "Alpha reads one calm line of video three");
    ok("a pick whose save Studio Helper never answers opens here, and the next one is saved as usual");
    await page.reload(); // gives the page its own File back
    await shows(page, "Alpha reads one calm line of video three");
    assert.ok(await page.evaluate(() => location.hash.startsWith("#s=")));
    await page.evaluate(() => { window.CompressionStream = class { readable = new ReadableStream(); writable = new WritableStream(); }; });
    await page.locator(".file-input").setInputFiles({ name: "here.md", mimeType: "text/markdown", buffer: Buffer.from(scriptOf(lines("the file"))) });
    await shows(page, "Alpha reads one calm line of the file");
    await page.waitForFunction(() => !location.hash.includes("s="), null, { timeout: 5000 });
    ok("a script whose link never gets ready opens, and the address does not keep the link of the script before");
    await context.close();
  }

  { // Drafts with no section in the menu, then Back to the start screen.
    const { page, files, studio, save, restart, choose, context } = await start();
    await shows(page, "Alpha reads");
    for (const [i, draft] of ["Only some notes for a draft.", " \n \n"].entries()) {
      files.b = draft;
      if (i) { choose("a"); await page.waitForFunction(() => document.querySelector("techies-suite").shadowRoot.querySelector(".video-select").value === "a"); }
      else await page.locator("techies-suite .trigger").click();
      const answered = await watchPick(page, false);
      await page.locator("techies-suite .video-select").selectOption("b");
      await answered();
      save("a", scriptOf([`Correction ${i + 1} after the draft.`, ...lines("video one")]));
      await shows(page, `Correction ${i + 1} after the draft`);
    }
    ok("after picking a draft without sections, the corrections of the script still on screen show");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { location.hash = ""; });
    await page.locator('html[data-view="empty"]').waitFor({ timeout: 5000 });
    const again = page.waitForResponse((response) => response.url().endsWith("/api/videos"));
    for (const id of Object.keys(files)) delete files[id];
    restart("");
    await again;
    await page.waitForTimeout(700); // long enough for a script to be read and drawn
    assert.equal(await page.locator("html").getAttribute("data-view"), "empty");
    assert.equal(studio.active, "");
    ok("after Back the start screen stays when Studio reconnects with no videos");
    await context.close();
  }

  { // What is still on its way when the person goes Back: Studio's first answer, a file, a folder and a link.
    const { page: first, studio, choose, save, context } = await start({ more: { c: scriptOf(lines("video three")) } });
    await first.close(); // the stand-in tells one page of its events
    const answers = Promise.withResolvers();
    await context.route(`${HELPER}/api/videos`, async (route) => { await answers.promise; await route.fallback(); });
    const page = await context.newPage();
    page.on("pageerror", (e) => { throw e; });
    const empty = () => page.locator('html[data-view="empty"]').waitFor({ timeout: 5000 });
    const backFrom = async (hash) => {
      await page.evaluate((to) => { location.hash = to; }, hash);
      if (hash === "#demo") await page.locator('html:not([data-view="empty"])').waitFor({ timeout: 5000 });
      await page.goBack();
      await empty();
    };
    const stays = async (what) => {
      await page.waitForTimeout(700); // long enough for a script to be read and drawn
      assert.equal(await page.locator("html").getAttribute("data-view"), "empty", what);
      assert.equal(await page.evaluate(() => location.hash), "", what);
    };
    const asked = page.waitForRequest(`${HELPER}/api/videos`);
    await page.goto(base);
    await empty();
    await asked;
    await backFrom("#demo");
    const heard = page.waitForRequest((request) => request.url().endsWith("/api/events/poll") && request.postDataJSON().since === studio.events.length);
    answers.resolve();
    await heard;
    await stays("Studio's first answer");
    ok("after the demo and Back the start screen stays when Studio answers for the first time");

    await page.evaluate(async (text) => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("late", { create: true });
      const out = await (await folder.getFileHandle("prompter.md", { create: true })).createWritable();
      await out.write(text);
      await out.close();
      window.showDirectoryPicker = async () => folder;
      const read = File.prototype.text;
      window.waiting = [];
      File.prototype.text = async function () { await new Promise((go) => { window.waiting.push(go); }); return read.call(this); };
    }, scriptOf(lines("the folder")));
    for (const what of ["file", "folder"]) {
      await page.evaluate(() => { location.hash = "#demo"; });
      await page.locator('html:not([data-view="empty"])').waitFor({ timeout: 5000 });
      if (what === "file") await page.locator(".file-input").setInputFiles({ name: "late.md", mimeType: "text/markdown", buffer: Buffer.from(scriptOf(lines("the file"))) });
      else await page.evaluate(() => document.querySelector('#open-menu [data-action="open-folder"]').click());
      await page.waitForFunction(() => window.waiting.length === 1);
      await page.goBack();
      await empty();
      await page.evaluate(() => window.waiting.pop()());
      await stays(`a ${what} read late`);
    }
    save("a", scriptOf(["Corrected after Back.", ...lines("video one")]));
    await stays("a save in Studio");
    ok("after Back the start screen stays when a file or a folder is read late, or Studio saves");
    choose("c");
    await shows(page, "Alpha reads one calm line of video three");
    ok("a video switched to in Studio after Back opens");
    await page.evaluate(() => document.querySelector('#open-menu [data-action="open-folder"]').click());
    await page.waitForFunction(() => window.waiting.length === 1);
    await page.evaluate(() => window.waiting.pop()());
    await shows(page, "Alpha reads one calm line of the folder");
    ok("without Back that same folder, read late, does open");
    await context.close();
  }

  for (const broken of [false, true]) { // The video Studio has active, while the reloaded link still unpacks.
    const { page, studio, context } = await start();
    await shows(page, "Alpha reads");
    await page.waitForFunction(() => location.hash.startsWith("#s="));
    await context.addInitScript(SLOW_UNPACKING);
    studio.active = "b";
    if (broken) await page.evaluate(() => history.replaceState(null, "", "#s=AAAA"));
    const helper = page.waitForRequest((request) => request.url().endsWith("/api/events/poll"));
    await page.reload();
    await helper;
    await never(page, "video two");
    await page.evaluate(() => window.__unpack());
    await shows(page, broken ? "Alpha reads one calm line of video two" : "Alpha reads one calm line of video one");
    if (!broken) await never(page, "video two");
    ok(broken ? "after a reloaded link that is broken, the video active in Studio opens" : "a reloaded link opens before the video active in Studio, which stays away");
    await context.close();
  }

  { // A [Your words: …] question that waits, with the voice turned off again so that a save comes through.
    const [first, second, ...rest] = lines("video one");
    const own = "[Your words: why I switched]";
    const { page, save, context } = await start({ a: scriptOf([first, second, own, ...rest]), voice: true });
    await shows(page, "Alpha reads");
    await page.evaluate(() => document.fonts.ready);
    await readAt(page, "why I switched");
    const asked = page.locator("[data-own-words] .own[aria-current]");
    await page.locator("#voice-btn").click();
    await asked.waitFor({ timeout: 5000 });
    await page.locator('#voice-btn[data-state="on"]').evaluate((el) => el.click());
    await page.locator('#voice-btn:not([data-state="on"])').waitFor({ state: "attached" });
    save("a", scriptOf(["A new line above.", first, second, own, ...rest]));
    await shows(page, "A new line above");
    assert.match(await asked.textContent(), /why I switched/);
    ok("a question that waits stays up when Studio saves the script");
    save("a", scriptOf(["The question is gone.", first, second, ...rest]));
    await shows(page, "The question is gone");
    assert.equal(await page.locator(".own[aria-current]").count(), 0);
    assert.equal(await page.locator("html[data-own-words]").count(), 0);
    ok("a question Studio took out of the script goes away");
    await context.close();
  }

  { // A script opened by hand, over one from Studio.
    const { page, save, choose, context } = await start();
    await shows(page, "Alpha reads");
    await page.locator(".open-btn").click();
    await page.locator('#open-menu [data-action="paste"]').click();
    await page.locator("#paste-text").fill(scriptOf(["My own pasted line stays here."]));
    await page.locator('[data-action="open-paste"]').click();
    await shows(page, "My own pasted line");
    save("a", scriptOf(["Studio wants to come in."]));
    save("b", scriptOf(["Studio wants to come in."]));
    choose("b");
    await never(page, "Studio wants to come in");
    await shows(page, "My own pasted line");
    ok("a script opened by hand is never replaced by Studio");
    await context.close();
  }

  const onScreen = async (what, size) => assert.deepEqual(await what.evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return [left, top, innerWidth - right, innerHeight - bottom].map(Math.round).filter((room) => room < 0);
  }), [], `${what} is on the screen at ${size}`);

  { // Phones: the menu stays on the screen with its longest message, and every control in it fits a finger.
    const title = "Zo bouw je een website met AI \u05d0\u05d9\u05da \u05dc\u05d1\u05e0\u05d5\u05ea \u05d0\u05ea\u05e8 \u4f7f\u7528\u4eba\u5de5\u667a\u80fd\u5efa\u7acb\u7f51\u7ad9 and everything that went wrong along the way";
    for (const [width, height, scope = true] of [[568, 320], [844, 390], [320, 568], [390, 844], [430, 932], [568, 320, false], [390, 844, false]]) {
      const size = `${width} x ${height}${scope ? "" : " without @scope"}`;
      const phone = besideStudio({ browser, base, device: { viewport: { width, height }, isMobile: true, hasTouch: true } });
      const { page, studio, context } = await phone({ titles: { b: title }, scope });
      await shows(page, "Alpha reads");
      const inside = (what) => onScreen(what, size);
      await inside(page.locator(".dock"));
      await page.locator("techies-suite .trigger").tap();
      const picker = page.locator("techies-suite .video-select");
      await picker.waitFor();
      studio.refuse = true;
      const refused = await watchPick(page, true);
      await picker.selectOption("b");
      await refused();
      await page.locator("techies-suite .video-note").filter({ hasText: "could not open" }).waitFor();
      const file = join(out, `studio-refused-${width}x${height}${scope ? "" : "-no-scope"}.png`);
      await page.screenshot({ path: file });
      screenshots.push(file);
      await inside(page.locator("techies-suite .pop"));
      await inside(picker);
      const note = await page.locator("techies-suite .video-note").evaluate((el) => {
        const menu = el.closest(".pop");
        return { title: el.title, lines: Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)), sideways: menu.scrollWidth > menu.clientWidth };
      });
      assert.deepEqual(note, { title, lines: 2, sideways: false }, `the long title is cut to two lines at ${size}, and its whole name is in the tooltip`);
      // The bar's own buttons are narrower below 375px, so that all of them fit.
      const small = async () => (await page.evaluate(measure, true)).filter(({ kind, selector }) => kind === "tap-target" && !selector.startsWith("button.dock-btn")).map(({ detail }) => detail);
      assert.deepEqual(await small(), [], `every control in reach fits a finger at ${size}`);
      assert.equal(await picker.evaluate((el) => getComputedStyle(el).fontSize), "16px", `an iPhone does not zoom in on the picker at ${size}`);
      const last = page.locator("techies-suite .apps-link");
      await last.scrollIntoViewIfNeeded();
      await inside(last);
      assert.deepEqual(await small(), [], `also at the end of the menu at ${size}`);
      studio.refuse = false;
      await picker.scrollIntoViewIfNeeded();
      await picker.selectOption("b");
      await shows(page, "video two");
      // The check itself sees a control that is too small inside the menu.
      await picker.evaluate((el) => { el.style.minBlockSize = "0"; el.style.blockSize = "30px"; });
      assert.match((await small()).join(), /^Active video: \d+ x 30$/);
      await picker.evaluate((el) => { el.style.minBlockSize = el.style.blockSize = ""; });
      await page.locator("techies-suite .trigger").evaluate((el) => { el.style.minInlineSize = el.style.minBlockSize = "0"; el.style.inlineSize = el.style.blockSize = "34px"; });
      assert.deepEqual(await small(), ["Techies apps: 34 x 34"]);
      await context.close();
    }
    ok("on a phone, upright or on its side, the menu stays on the screen after a refusal and its controls fit a finger");
  }

  for (const [height, scope = true] of [[320], [900], [320, false]]) { // The open menu keeps the wheel and its keys, also in a window where all of it fits.
    const { page, context } = await besideStudio({ browser, base, device: { viewport: { width: 1000, height } } })({ a: twoSections(lines("video one")), scope });
    await shows(page, "Alpha reads");
    await page.evaluate(() => document.fonts.ready);
    await readAt(page, "Delta");
    const place = await page.evaluate(() => window.scrollY);
    const stays = async (what) => {
      await settled(page);
      assert.equal(await page.evaluate(() => window.scrollY), place, `${what} leaves the script in its place at ${height} high`);
      assert.equal(await page.locator(".auto").getAttribute("aria-pressed"), "false", `${what} starts no auto-scroll`);
    };
    await page.mouse.move(500, height - 5); // the bar comes back
    await page.locator('.dock:not([data-tucked="true"])').waitFor();
    await page.locator("techies-suite .trigger").click();
    const menu = page.locator("techies-suite .pop");
    await onScreen(menu, `1000 x ${height}`);
    await menu.locator(".app").first().hover();
    await page.mouse.wheel(0, 100);
    await stays("the wheel over the menu");
    if (height === 320) assert.ok(await menu.evaluate((el) => el.scrollTop > 0), "the menu scrolls");
    const file = join(out, `studio-menu-wheel-${height}${scope ? "" : "-no-scope"}.png`);
    await page.screenshot({ path: file });
    screenshots.push(file);
    const size = () => page.evaluate(() => getComputedStyle(document.querySelector(".script [data-k]")).fontSize);
    const before = await size();
    await menu.locator(".video-select").focus();
    await page.keyboard.press("+"); // in a list a key looks for a name
    assert.equal(await size(), before, "a key typed in the video list is no shortcut");
    await menu.locator(".app").first().focus();
    await page.keyboard.press("ArrowDown");
    await stays("an arrow key in the menu");
    await menu.locator(".theme-btn").first().focus();
    await page.keyboard.press("Space");
    await stays("Space on a button in the menu");
    for (const link of [".app", ".apps-link"]) for (const key of ["PageDown", "PageUp", "ArrowRight", "ArrowLeft", "Space"]) {
      await menu.locator(link).first().focus();
      await page.keyboard.press(key);
      await stays(`${key} on ${link} in the menu`);
    }
    await menu.evaluate((el) => { el.scrollTop = 0; });
    await menu.locator(".app").first().focus();
    await page.keyboard.press("PageDown");
    if (height === 320) await page.waitForFunction(() => document.querySelector("techies-suite").shadowRoot.querySelector(".pop").scrollTop > 0, null, { timeout: 3000 });
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press("PageDown");
    await page.waitForFunction((was) => window.scrollY > was, place, { timeout: 3000 }); // with the menu closed the key moves on a section
    await context.close();
  }
  ok("the open Studio menu keeps the wheel and its keys, and the script stays in its place");

  { // Arrow keys in the menu are no scroll by hand: the words heard right after one still count.
    const { page, save, context } = await start();
    await context.addInitScript(() => localStorage.setItem("prompter-voice-ok", "yes"));
    await context.addInitScript(SPEECH_STUB);
    const read = ["Alpha rivers cross the valley.", "Bravo mountains stand alone.", "Charlie forests hide small birds.", "Delta lakes reflect bright clouds.", "Echo canyons repeat every shout.", "Foxtrot meadows bloom each spring.", "Golf gardens welcome early visitors.", "Hotel windows face the harbour.", "India markets open before sunrise.", "Juliet towers watch the coast."];
    await shows(page, "Alpha reads");
    save("a", twoSections(read));
    await shows(page, "Alpha rivers");
    await page.reload();
    await shows(page, "Alpha rivers");
    await page.locator("#voice-btn").click();
    assert.equal(await page.locator("#voice-btn").getAttribute("data-state"), "on");
    const next = (line) => page.waitForFunction((text) => document.querySelector(".cur")?.textContent === text, line, { timeout: 3000 });
    await page.evaluate((text) => window.__speech.say(text), read[0].toLowerCase());
    await next(read[1]);
    await settled(page);
    await page.locator("techies-suite .trigger").click();
    await page.locator("techies-suite .app").first().focus();
    for (const [i, key] of ["ArrowDown", "ArrowUp", "End", "PageDown", "PageUp", "ArrowRight", "ArrowLeft", " "].entries()) {
      await page.evaluate(([name, text]) => {
        const menu = document.querySelector("techies-suite").shadowRoot;
        menu.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, composed: true, cancelable: true }));
        window.__speech.say(text);
      }, [key, read[i + 1].toLowerCase()]);
      await next(read[i + 2]);
      await page.waitForTimeout(700); // longer than a scroll by hand lasts, after which the line at the reading line counts
      await settled(page);
      assert.equal(await page.evaluate(() => document.querySelector(".cur").textContent), read[i + 2], `${key} keeps the voice's place`);
      assert.equal((await at(page)).text, read[i + 2], `${key} lets the voice move the page on`);
    }
    ok("moving through the Studio menu leaves Follow my voice alone");
    await context.close();
  }

  return { checks, screenshots };
}
