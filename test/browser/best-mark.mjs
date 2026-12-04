// The 0- mark (TOOLS-500): the best take's files start with 0- in the OBS recordings folder the person
// picked in the files popover. A stand-in OBS (test/obs-standin.mjs) records on OBS's own port; the "recordings
// folder" is a folder in the browser's own private storage (OPFS), handed out by a stand-in folder
// picker, and this test writes the take files there as OBS would. Never a real OBS or a real disk.
import assert from "node:assert/strict";
import { join } from "node:path";
import { startObsStandin } from "../obs-standin.mjs";

const FILL = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of this part.`).join("\n");
const SCRIPT = `# Melapress Black Friday

### **INTRO · 00:00**

${FILL}

### **1 · FIRST PART · 01:00**

${FILL}

### **2 · SECOND PART · 02:00**

${FILL}
`;
const DESKTOP = { viewport: { width: 1366, height: 900 } };
const FOLDER = ["melapress-black-friday", "02-second-part"];
const file = (take, mark = "", ext = "mkv") => `${mark}scene-02-second-part-take-0${take}.${ext}`;

// The stand-in picker: the folder "Stream" in the page's private storage. `__perm` stands in for the
// browser's answer about using it again after a reload ("granted" unless a test says otherwise).
const PICKER = () => {
  window.showDirectoryPicker = async () => { window.__picked = (window.__picked || 0) + 1; return (await navigator.storage.getDirectory()).getDirectoryHandle("Stream", { create: true }); };
  const query = FileSystemHandle.prototype.queryPermission;
  FileSystemHandle.prototype.queryPermission = function (o) { return window.__perm ? Promise.resolve(window.__perm) : query.call(this, o); };
  FileSystemHandle.prototype.requestPermission = function () { window.__perm = ""; return Promise.resolve("granted"); };
  // Headless Chromium crashes reading a private-storage folder back from IndexedDB (a folder picked on
  // disk is kept there as it is), so the stand-in keeps the folder's name there and hands the folder back.
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) { return put.call(this, value instanceof FileSystemDirectoryHandle ? `opfs:${value.name}` : value, key); };
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (key) {
    const ask = get.call(this, key);
    const seen = { result: null, error: null, onsuccess: null, onerror: null };
    ask.onsuccess = async () => {
      const kept = ask.result;
      seen.result = typeof kept === "string" && kept.startsWith("opfs:") ? await (await navigator.storage.getDirectory()).getDirectoryHandle(kept.slice(5), { create: true }) : kept;
      seen.onsuccess?.();
    };
    ask.onerror = () => { seen.error = ask.error; seen.onerror?.(); };
    return seen;
  };
};

export async function run({ browser, base, out }) {
  const checks = [];
  const screenshots = [];
  const errors = [];
  const ok = (name) => checks.push(name);
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(`best-mark pageerror: ${e.message}`));
    page.on("crash", () => errors.push("best-mark: the page crashed"));
    page.on("console", (m) => { if (m.type() === "error" && !/ws:\/\/127\.0\.0\.1:4455|\/api\//.test(m.text() + (m.location()?.url || ""))) errors.push(`best-mark console: ${m.text()}`); });
  };
  const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout });
  const obsUntil = async (fn, what, timeout = 3000) => {
    for (const end = Date.now() + timeout; !fn();) {
      assert.ok(Date.now() < end, what);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const open = async (page, text = SCRIPT) => {
    await page.goto(base);
    await page.locator('.empty [data-action="paste"]').click();
    await page.locator("#paste-text").fill(text);
    await page.locator('[data-action="open-paste"]').click();
    await page.locator(".section").first().waitFor();
  };
  // The files popover opens from the saves line under the record light, shown while the light is hovered.
  const openFiles = async (page) => {
    await page.locator(".rec-light").hover();
    await page.locator("#saves-btn").click();
    await page.locator("#files-pop:popover-open").waitFor();
  };
  const settings = async (page) => {
    await openFiles(page);
    // The folder OBS records to comes from OBS once it connects (TOOLS-500).
    await until(page, () => document.querySelector(".obs-mark-folder").textContent.startsWith("Takes save to D:\\Stream\\"));
  };
  const closeFiles = (page) => page.evaluate(() => { document.querySelector("#files-pop").hidePopover(); document.activeElement?.blur(); });
  // The OBS link's switch sits in the OBS popover, opened from the dot beside the record light.
  const obsSwitch = async (page) => {
    if (!(await page.locator("#obs-pop:popover-open").count())) await page.locator(".obs-dot").click();
    await page.locator("#obs-pop .obs").click();
  };
  const row = (page) => page.evaluate(() => ({
    shown: !document.querySelector(".obs-mark").hidden,
    on: document.querySelector('input[name="best-mark"][value="on"]').checked,
    note: [document.querySelector(".obs-mark-folder").textContent, document.querySelector(".obs-mark-says").textContent].filter(Boolean).join(" "),
    fix: document.querySelector(".obs-mark-fix").hidden ? null : document.querySelector(".obs-mark-fix").textContent,
  }));
  // The files in the scene's folder, sorted, as the folder shows them.
  const files = (page) => page.evaluate(async (parts) => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("Stream", { create: true });
    try { for (const p of parts) dir = await dir.getDirectoryHandle(p); } catch { return []; }
    const names = [];
    for await (const name of dir.keys()) names.push(name);
    return names.sort();
  }, FOLDER);
  // OBS writing a file of the take: at OBS's path under the recordings folder ("D:\Stream\…").
  const write = (page, path, bytes) => page.evaluate(async ({ parts, bytes }) => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("Stream", { create: true });
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    const w = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(new Uint8Array(bytes));
    await w.close();
  }, { parts: path.replace(/^D:\\Stream\\/, "").split("\\"), bytes });
  const filesAre = async (page, want, what, timeout = 9000) => {
    for (const end = Date.now() + timeout; ;) {
      const now = await files(page);
      if (JSON.stringify(now) === JSON.stringify(want)) return;
      assert.ok(Date.now() < end, `${what}: ${JSON.stringify(now)}`);
      await page.waitForTimeout(200);
    }
  };
  const record = async (page, obs, bytes = 100) => {
    await page.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records");
    const path = obs.record.path;
    await write(page, path, bytes);
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    return path;
  };
  const stop = async (page, obs) => {
    await page.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "OBS stops");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
  };

  const obs = await startObsStandin({ port: 4455 });
  obs.record.remux = "false";
  const ctx = await browser.newContext(DESKTOP);
  await ctx.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  await ctx.addInitScript(PICKER);
  let page = await ctx.newPage();
  watch(page);
  try {
    await open(page);
    await settings(page);
    assert.equal(await page.locator("#files-pop label[for=folder-name]").textContent(), "Video folder");
    assert.equal(await page.locator("#folder-name").inputValue(), await page.locator("#saves-v").evaluate((el) => el.textContent.split("\\")[0]), "the box holds the folder the saves line names");
    assert.deepEqual(await page.locator("#files-pop .cols h4").allTextContents(), ["Folder", "best-takes.md"]);
    assert.deepEqual(await row(page), { shown: true, on: false, note: "Takes save to D:\\Stream\\melapress-black-friday\\.", fix: null }, "off by default; where the takes go");
    await page.locator('.obs-mark label:has(input[value="on"])').click();
    await until(page, () => document.querySelector(".obs-mark-note").textContent.includes("“Stream”"));
    assert.deepEqual(await row(page), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- on the best take in “Stream”.", fix: null });
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-best-mark")), "on", "remembered on this device");
    await page.locator(".obs-mark").screenshot({ path: join(out, "best-mark-settings.png") });
    screenshots.push(join(out, "best-mark-settings.png"));
    // Focus is a fill, never a ring, in the files popover: the folder box, then the control Tab reaches next.
    // What shows the focus: the control itself, or the label of a hidden radio (the 0- mark's Off and On).
    const focusLook = () => page.evaluate(() => {
      const el = document.activeElement, cs = getComputedStyle(el.closest(".seg label") || el);
      const probe = document.createElement("i");
      probe.style.background = "var(--strip-focus)";
      document.body.append(probe);
      const fill = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [!!el.closest("#files-pop"), el.matches(":focus-visible"), cs.outlineStyle, cs.backgroundColor === fill];
    });
    await page.locator("#folder-name").focus();
    await page.waitForTimeout(250);
    assert.deepEqual(await focusLook(), [true, true, "none", true], "the focused folder box is filled, with no ring");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(250);
    assert.deepEqual(await focusLook(), [true, true, "none", true], "the next control in the files popover is filled, with no ring");
    await page.locator('#files-pop input[name="best-mark"]:checked').focus();
    await page.waitForTimeout(250);
    assert.deepEqual(await focusLook(), [true, true, "none", true], "the 0- mark's chosen side, focused, is filled, with no ring");
    await closeFiles(page);
    ok("files popover: the 0- mark is off by default, says where the takes go, and turning it on asks for the recordings folder once; focus shows as a fill");

    await page.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
    await until(page, () => document.querySelector(".rec-light .rec-tag").textContent === "S2 · T1");
    await record(page, obs);
    await page.waitForTimeout(2500);
    assert.deepEqual(await files(page), [file(1)], "never while OBS still records the take");
    await stop(page, obs);
    await filesAre(page, [file(1, "0-")], "once OBS has stopped and the file is done, the best take gets 0-");
    // TOOLS-500 (Lex: "Perhaps the demo doesn't work"): the files popover names the file just renamed, the plain sign it worked.
    await settings(page);
    assert.deepEqual(await row(page), { shown: true, on: true, note: `Takes save to D:\\Stream\\melapress-black-friday\\. 0- on the best take in “Stream”. Last renamed: ${file(1, "0-")}.`, fix: null });
    await closeFiles(page);
    ok("the best take's file gets 0- only after OBS has stopped it and its file is done; the files popover then names the file renamed");

    await record(page, obs);
    await filesAre(page, [file(1), file(2)], "the new take carries the star: the old favourite loses its 0- at once; the new one waits for its file");
    // The files popover never names a file that has lost the mark: no file is named until the new one gets it.
    await settings(page);
    assert.deepEqual(await row(page), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- on the best take in “Stream”.", fix: null }, "the old favourite's name gone");
    await closeFiles(page);
    await stop(page, obs);
    await filesAre(page, [file(2, "0-"), file(1)], "the new take gets it once done");
    await settings(page);
    assert.match((await row(page)).note, new RegExp(`Last renamed: ${file(2, "0-").replace(/\./g, "\\.")}\\.$`), "then the files popover names the new one");
    // An empty star reached by keyboard swaps its dim grey for the text colour, so it stays plain on the fill.
    await page.locator("#files-pop:popover-open .star").first().waitFor();
    await page.locator("#folder-name").focus(); // a text box: focus after it still shows as keyboard focus
    await page.locator('#files-pop .star[aria-pressed="false"]').first().focus();
    await page.waitForTimeout(250);
    assert.deepEqual(await page.evaluate(() => {
      const el = document.activeElement, cs = getComputedStyle(el);
      const probe = document.createElement("i");
      probe.style.cssText = "background: var(--strip-focus); color: var(--text)";
      document.body.append(probe);
      const want = getComputedStyle(probe);
      const out = [el.matches(":focus-visible"), cs.outlineStyle, cs.backgroundColor === want.backgroundColor, cs.color === want.color];
      probe.remove();
      return out;
    }), [true, "none", true, true], "an empty star, focused: filled, no ring, in the text colour");
    await closeFiles(page);
    // Take 1 starred again: the mark moves back.
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.locator('.rail-take[data-take="1"]').click();
    await page.locator(".rec-light").hover(); // the star shows while the light is hovered
    await page.locator(".rec-star").click();
    await filesAre(page, [file(1, "0-"), file(2)], "starring take 1 moves the 0- to it");
    await page.mouse.move(683, 300);
    ok("only one favourite per scene: a new take that gets the star, or a take starred, moves the 0-");

    // With OBS's remux on, the take waits for the .mp4 OBS writes after the recording.
    obs.record.remux = "true";
    const path = await record(page, obs);
    await stop(page, obs);
    await filesAre(page, [file(1), file(2), file(3)], "take 1 lost its mark when take 3 got the star");
    await page.waitForTimeout(4500);
    assert.deepEqual(await files(page), [file(1), file(2), file(3)], "no 0- while the remux's .mp4 is not there");
    await write(page, path.replace(/\.mkv$/, ".mp4"), 80);
    await filesAre(page, [file(3, "0-"), file(3, "0-", "mp4"), file(1), file(2)].sort(), "both of its files get 0- once the .mp4 is done");
    ok("with OBS's remux on, the 0- waits for the .mp4 and then marks both files of the take");

    // The files decide, not this page's memory: a mark left by hand on take 2 goes, take 3 keeps it.
    await page.evaluate(async (parts) => {
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("Stream");
      for (const p of parts) dir = await dir.getDirectoryHandle(p);
      await (await dir.getFileHandle("scene-02-second-part-take-02.mkv")).move("0-scene-02-second-part-take-02.mkv");
    }, FOLDER);
    // Opened again later: the folder is remembered, and a browser that wants a click to use it again says so.
    const url = page.url();
    await page.close();
    page = await ctx.newPage();
    watch(page);
    await page.addInitScript(() => { window.__perm = "prompt"; });
    await page.goto(url);
    await page.locator(".section").first().waitFor();
    await settings(page);
    await until(page, () => document.querySelector(".obs-mark-fix").hidden === false);
    assert.deepEqual(await row(page), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- mark off: allow “Stream” again.", fix: "Allow folder" }, "plain names until allowed again");
    await page.locator(".obs-mark").screenshot({ path: join(out, "best-mark-allow.png") });
    screenshots.push(join(out, "best-mark-allow.png"));
    assert.deepEqual(await files(page), [file(2, "0-"), file(3, "0-"), file(3, "0-", "mp4"), file(1)].sort(), "nothing renamed without access");
    await page.locator(".obs-mark-fix").click();
    await until(page, () => document.querySelector(".obs-mark-fix").hidden);
    assert.equal(await page.evaluate(() => window.__picked || 0), 0, "allowed again without picking the folder again");
    await filesAre(page, [file(3, "0-"), file(3, "0-", "mp4"), file(1), file(2)].sort(), "allowed again: the files are put right, the stray 0- goes");
    ok("on a later visit the folder is remembered; without access the names stay plain and the files popover says the 0- mark is off, with one button to allow it again; then the files on disk are put right");

    // The recordings folder gone (deleted or its drive unplugged): the files popover says so, with one button to pick it.
    await closeFiles(page);
    // The Prompter may still be writing best-takes.md there after putting the files right, and the browser
    // refuses to remove a folder with a file open for writing, so this tries again until that write is done.
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for (const end = Date.now() + 5000; ;) {
        try { return await root.removeEntry("Stream", { recursive: true }); } catch (error) {
          if (error?.name !== "NoModificationAllowedError" || Date.now() > end) throw error;
          await new Promise((r) => setTimeout(r, 100)); // retried only while that write holds the folder
        }
      }
    });
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.locator('.rail-take[data-take="2"]').click();
    await page.locator(".rec-light").hover(); // the star shows while the light is hovered
    await page.locator(".rec-star").click();
    await page.mouse.move(683, 300);
    await settings(page);
    await until(page, () => document.querySelector(".obs-mark-fix").hidden === false);
    assert.deepEqual(await row(page), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- mark off: no folder. Pick the folder OBS records to (“D:\\Stream”).", fix: "Pick folder" }, "the folder gone");
    ok("a recordings folder that is gone turns the 0- mark off, saying so, with one button to pick the folder");

    // Turned off: the files keep their names, and nothing changes after.
    await page.locator('.obs-mark label:has(input[value="off"])').click();
    assert.deepEqual(await row(page), { shown: true, on: false, note: "Takes save to D:\\Stream\\melapress-black-friday\\.", fix: null });
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-best-mark")), null, "off is the default: nothing kept");
    ok("turning it off leaves the files as they are");
  } finally {
    await ctx.close();
    await obs.stop();
  }

  // A browser that cannot rename in place: the choice is off and says it needs Chrome or Edge; never a copy.
  const old = await browser.newContext(DESKTOP);
  await old.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); delete FileSystemFileHandle.prototype.move; });
  const op = await old.newPage();
  watch(op);
  const obs2 = await startObsStandin({ port: 4455 });
  try {
    await open(op);
    await settings(op);
    const r = await row(op);
    assert.deepEqual({ ...r, disabled: await op.locator('input[name="best-mark"]:disabled').count() }, { shown: true, on: false, note: "Takes save to D:\\Stream\\melapress-black-friday\\. The 0- mark needs Chrome or Edge on a computer.", fix: null, disabled: 2 });
    ok("a browser without in-place rename shows the 0- choice turned off, saying it needs Chrome or Edge");
  } finally {
    await old.close();
    await obs2.stop();
  }

  // TOOLS-500: the wrong folder picked (here the `scenes` folder where untitled takes used to land, not the
  // one OBS records to): the files popover says so at once, naming OBS's own folder, with one button to pick again.
  const wrong = await browser.newContext(DESKTOP);
  await wrong.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  await wrong.addInitScript(PICKER);
  await wrong.addInitScript(() => {
    let n = 0;
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(n++ ? "Stream" : "scenes", { create: true });
  });
  const wp = await wrong.newPage();
  watch(wp);
  const obs6 = await startObsStandin({ port: 4455 });
  try {
    await open(wp);
    await settings(wp);
    await wp.locator('.obs-mark label:has(input[value="on"])').click();
    await until(wp, () => document.querySelector(".obs-mark-fix").hidden === false);
    assert.deepEqual(await row(wp), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. Check the folder: OBS records to “D:\\Stream”, not “scenes”. Pick “Stream”.", fix: "Pick folder" }, "the wrong folder, said at once");
    await wp.locator(".obs-mark").screenshot({ path: join(out, "best-mark-wrong-folder.png") });
    screenshots.push(join(out, "best-mark-wrong-folder.png"));
    await wp.locator(".obs-mark-fix").click();
    await until(wp, () => document.querySelector(".obs-mark-fix").hidden);
    assert.deepEqual(await row(wp), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- on the best take in “Stream”.", fix: null }, "the right folder picked");
    ok("a folder picked that is not the one OBS records to is flagged at once, naming OBS's folder, with Pick folder; the right one clears it");
    // OBS's folder changed in OBS while the files popover was shut: opening it asks OBS again.
    await closeFiles(wp);
    obs6.record.directory = "E:\\Takes";
    await openFiles(wp);
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to E:\\Takes\\melapress-black-friday\\.");
    assert.deepEqual(await row(wp), { shown: true, on: true, note: "Takes save to E:\\Takes\\melapress-black-friday\\. Check the folder: OBS records to “E:\\Takes”, not “Stream”. Pick “Takes”.", fix: "Pick folder" }, "OBS's new folder, asked again");
    await closeFiles(wp);
    // A Mac or Linux OBS folder: the saves line under the light follows its slashes.
    obs6.record.directory = "/Users/lex/Takes";
    await openFiles(wp);
    await until(wp, () => document.querySelector("#saves-v").textContent.startsWith("melapress-black-friday/"));
    await closeFiles(wp);
    obs6.record.directory = "D:\\Stream";
    await settings(wp);
    await until(wp, () => document.querySelector("#saves-v").textContent.startsWith("melapress-black-friday\\"));
    await until(wp, () => document.querySelector(".obs-mark-fix").hidden);
    ok("opening the files popover asks OBS for its folder again, so a folder changed in OBS meanwhile shows at once");
    // OBS refusing to say its folder: the line names the project folder alone and judges nothing.
    obs6.answer = (type) => (type === "GetRecordDirectory" ? { ok: false, code: 600 } : null);
    const asked = obs6.requests("GetRecordDirectory").length;
    await obsSwitch(wp);
    await obsSwitch(wp);
    await obsUntil(() => obs6.requests("GetRecordDirectory").length > asked, "the link back on asks OBS for its folder", 6000);
    await until(wp, () => document.querySelector(".rec-light").dataset.state === "idle"); // connected, so the refusal has come
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to melapress-black-friday/.");
    assert.equal(await wp.evaluate(() => document.querySelector(".obs-mark-fix").hidden), true, "no Check the folder");
    assert.doesNotMatch((await row(wp)).note, /Check the folder|D:\\Stream/);
    obs6.answer = null;
    ok("OBS refusing to say its folder: the files popover names the project folder alone, with no folder check");
    // OBS's folder is forgotten when the link is turned off: back on with OBS gone, the line names no old folder.
    await obsSwitch(wp);
    await obs6.stop();
    await obsSwitch(wp);
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to melapress-black-friday/.");
    assert.doesNotMatch((await row(wp)).note, /Check the folder|D:\\Stream/, "nothing judged against the old folder");
    ok("OBS's folder is forgotten when the link is turned off; back on without OBS, the files popover names no old folder");
  } finally {
    await wrong.close();
    await obs6.stop();
  }

  // A take's files gone: a file gone between the folder's listing and its rename is tried again later
  // with the mark still on; a take whose files never turn up says "Check the folder" while the other
  // takes are still marked. The page's clock runs on, and jumps ahead for the waits.
  const later = await browser.newContext(DESKTOP);
  await later.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  await later.addInitScript(PICKER);
  await later.addInitScript(() => {
    const move = FileSystemFileHandle.prototype.move;
    FileSystemFileHandle.prototype.move = function (...args) {
      if (window.__goneOnce) { window.__goneOnce = false; return Promise.reject(new DOMException("gone", "NotFoundError")); }
      return move.apply(this, args);
    };
  });
  const lp = await later.newPage();
  watch(lp);
  const obs4 = await startObsStandin({ port: 4455 });
  obs4.record.remux = "false";
  try {
    await lp.clock.install();
    await open(lp);
    await settings(lp);
    await lp.locator('.obs-mark label:has(input[value="on"])').click();
    await until(lp, () => document.querySelector(".obs-mark-note").textContent.includes("“Stream”"));
    await closeFiles(lp);
    await lp.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
    await until(lp, () => document.querySelector(".rec-light .rec-tag").textContent === "S2 · T1");
    await lp.evaluate(() => { window.__goneOnce = true; });
    await record(lp, obs4);
    await stop(lp, obs4);
    await until(lp, () => window.__goneOnce === false, undefined, 9000);
    await lp.waitForTimeout(500);
    assert.deepEqual(await files(lp), [file(1)], "the rename that found no file waits");
    await settings(lp);
    assert.deepEqual(await row(lp), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. 0- on the best take in “Stream”.", fix: null }, "a file gone meanwhile leaves the mark on");
    await closeFiles(lp);
    await lp.clock.fastForward(10_000);
    await filesAre(lp, [file(1, "0-")], "tried again 10 s later");
    ok("a file gone between the folder's listing and its rename leaves the 0- mark on and is tried again 10 s later");

    // Take 2 never writes a file: after 60 s the line says to check the folder; the mark goes on.
    await lp.keyboard.press("r");
    await obsUntil(() => obs4.record.active, "OBS records take 2");
    await stop(lp, obs4);
    await filesAre(lp, [file(1)], "take 2 has the star: take 1 loses its 0-");
    await lp.clock.fastForward(61_000);
    await settings(lp);
    await until(lp, () => document.querySelector(".obs-mark-fix").hidden === false);
    assert.deepEqual(await row(lp), { shown: true, on: true, note: "Takes save to D:\\Stream\\melapress-black-friday\\. Check the folder: a take’s files are not in “Stream”. Pick the folder OBS records to (“D:\\Stream”).", fix: "Pick folder" }, "a take's files not there");
    await closeFiles(lp);
    await lp.mouse.move(4, 450);
    await until(lp, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await lp.locator('.rail-take[data-take="1"]').click();
    await lp.locator(".rec-light").hover();
    await lp.locator(".rec-star").click();
    await lp.mouse.move(683, 300);
    await filesAre(lp, [file(1, "0-")], "starring take 1 still marks it");
    ok("a take whose files never turn up says Check the folder, with Pick folder, while other takes are still marked");
  } finally {
    await later.close();
    await obs4.stop();
  }

  // Two scripts with the same # title share the scene's folder on disk: it has one favourite, the take starred
  // or recorded last under either, and opening the other script never moves the 0-.
  const shared = await browser.newContext(DESKTOP);
  await shared.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  await shared.addInitScript(PICKER);
  const sp = await shared.newPage();
  watch(sp);
  const obs5 = await startObsStandin({ port: 4455 });
  obs5.record.remux = "false";
  const other = SCRIPT.replace("FIRST PART", "ANOTHER PART");
  const atS2 = async (n) => {
    await sp.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
    await until(sp, (t) => document.querySelector(".rec-light .rec-tag").textContent === t, `S2 · T${n}`);
  };
  const starTake = async (n) => {
    await sp.mouse.move(4, 450);
    await until(sp, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await sp.locator(`.rail-take[data-take="${n}"]`).click();
    await sp.locator(".rec-light").hover();
    await sp.locator(".rec-star").click();
    await sp.mouse.move(683, 300);
  };
  // Opening a script runs the 0- check of its scenes: given time, the files must stay as they are.
  const staysAs = async (want, what) => {
    await sp.waitForTimeout(3000);
    assert.deepEqual(await files(sp), want, what);
  };
  try {
    await open(sp);
    await settings(sp);
    await sp.locator('.obs-mark label:has(input[value="on"])').click();
    await until(sp, () => document.querySelector(".obs-mark-note").textContent.includes("“Stream”"));
    await closeFiles(sp);
    await atS2(1);
    await record(sp, obs5);
    await stop(sp, obs5);
    await filesAre(sp, [file(1, "0-")], "script A's take 1 is the favourite");
    await open(sp, other);
    await atS2(2); // before its first take, the light shows the take R records next
    await record(sp, obs5);
    await stop(sp, obs5);
    await filesAre(sp, [file(2, "0-"), file(1)], "script B's new take 2 carries it");
    await open(sp);
    await staysAs([file(2, "0-"), file(1)], "opening A again leaves the 0- on take 2");
    await atS2(1);
    await starTake(1);
    await filesAre(sp, [file(1, "0-"), file(2)], "starring A's take 1 moves it");
    await open(sp, other);
    await staysAs([file(1, "0-"), file(2)], "opening B again leaves it on take 1");
    await open(sp);
    await staysAs([file(1, "0-"), file(2)], "and A again");
    ok("two scripts sharing a scene folder: one favourite on disk, the take starred or recorded last; opening either never moves the 0-");
  } finally {
    await shared.close();
    await obs5.stop();
  }

  // TOOLS-499: a script with no # title line takes its project folder from the file it was opened from;
  // its link keeps that name, so a reload or Continue keeps the folder, and so does the same script
  // opened again with a line changed (a paste or the agent's show_script carry no file name).
  const named = await browser.newContext(DESKTOP);
  await named.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const np = await named.newPage();
  watch(np);
  const obs3 = await startObsStandin({ port: 4455 });
  const untitled = SCRIPT.replace("# Melapress Black Friday\n\n", "");
  const toS2 = (page) => page.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
  // The light shows the newest take (before the first, the one R records next); the path says which R records.
  const take = async (page, n) => {
    await toS2(page);
    await until(page, (t) => document.querySelector(".rec-light .rec-tag").textContent === t, `S2 · T${Math.max(1, n - 1)}`).catch(async (e) => { throw new Error(`${e.message}: ${await page.evaluate(() => [document.querySelector(".rec-light .rec-tag").textContent, document.querySelector(".rec-light").dataset.state, location.hash.slice(-60)].join(" | "))}`); });
    await page.keyboard.press("r");
    await obsUntil(() => obs3.record.active, "OBS records");
    const path = obs3.record.path;
    await page.keyboard.press("r");
    await obsUntil(() => !obs3.record.active, "OBS stops");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
    return path;
  };
  try {
    await np.goto(base);
    await np.locator(".file-input").setInputFiles({ name: "Melapress Black Friday.md", mimeType: "text/markdown", buffer: Buffer.from(untitled) });
    await np.locator(".section").first().waitFor();
    // Before any take, the name is known only from the last script kept: pasted again from the start screen, it stays.
    await until(np, () => /&n=/.test(location.hash));
    await np.goto(base);
    await np.locator('.empty [data-action="paste"]').click();
    await np.locator("#paste-text").fill(untitled);
    await np.locator('[data-action="open-paste"]').click();
    await np.locator(".section").first().waitFor();
    await until(np, () => /&n=Melapress%20Black%20Friday(&|$)/.test(location.hash));
    assert.equal(await take(np, 1), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-01.mkv", "the file's name is the project folder");
    assert.match(await np.evaluate(() => location.hash), /&n=Melapress%20Black%20Friday(&|$)/, "the link keeps the file's name");
    await np.reload();
    await np.locator(".section").first().waitFor();
    assert.equal(await take(np, 2), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-02.mkv", "a reload keeps the folder");
    await np.goto(base);
    await np.locator('[data-action="continue"]').click();
    await np.locator(".section").first().waitFor();
    assert.equal(await take(np, 3), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-03.mkv", "Continue keeps the folder");
    // The same script pasted with one line changed: same scene titles, so the same folder and takes.
    await np.mouse.move(683, 870);
    await np.locator(".dock .open-btn").click();
    await np.locator('#open-menu [data-action="paste"]').click();
    await np.locator("#paste-text").fill(untitled.replace("Line 3 of this part.", "Line three, now changed."));
    await np.locator('[data-action="open-paste"]').click();
    await np.locator(".section").first().waitFor();
    assert.equal(await take(np, 4), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-04.mkv", "changed lines keep the folder and the takes");
    ok("a script with no # title line records under its file's name; the link, a reload, Continue and the same script with a changed line keep that folder");

    // Another script (other scene titles) pasted over it: the name does not carry over.
    await np.mouse.move(683, 870);
    const before = await np.evaluate(() => location.hash);
    await np.locator(".dock .open-btn").click();
    await np.locator('#open-menu [data-action="paste"]').click();
    await np.locator("#paste-text").fill(untitled.replace("FIRST PART", "ALPHA").replace("SECOND PART", "BETA"));
    await np.locator('[data-action="open-paste"]').click();
    await until(np, () => document.querySelectorAll(".section")[2]?.textContent.includes("BETA"));
    await until(np, (old) => location.hash.length > 10 && location.hash !== old, before); // the new script's link, not the last one's
    assert.doesNotMatch(await np.evaluate(() => location.hash), /&n=/, "another script has no file name");
    assert.equal(await take(np, 1), "D:\\Stream\\alpha\\02-beta\\scene-02-beta-take-01.mkv", "and records under its own first part's name (TOOLS-499), never scenes/");
    // The first script pasted again from the start screen, after that other one: its folder and takes are still its own.
    await np.goto(base);
    await np.locator('.empty [data-action="paste"]').click();
    await np.locator("#paste-text").fill(untitled);
    await np.locator('[data-action="open-paste"]').click();
    await np.locator(".section").first().waitFor();
    assert.equal(await take(np, 5), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-05.mkv", "pasted from the start screen: the same folder, the next take");
    assert.match(await np.evaluate(() => location.hash), /&n=Melapress%20Black%20Friday(&|$)/, "and its link has the name again");
    ok("another script pasted over it has no name; the same script pasted again from the start screen, after another one, keeps its folder and takes");
    // Lex's file name, prompter.md, names no video: the same script opened from it keeps the name it had
    // (here its first file's, as for a title the agent gave), and so does its link.
    await np.goto(base);
    await np.locator(".file-input").setInputFiles({ name: "prompter.md", mimeType: "text/markdown", buffer: Buffer.from(untitled) });
    await np.locator(".section").first().waitFor();
    assert.equal(await take(np, 6), "D:\\Stream\\melapress-black-friday\\02-second-part\\scene-02-second-part-take-06.mkv", "prompter.md never replaces the name");
    assert.match(await np.evaluate(() => location.hash), /&n=Melapress%20Black%20Friday(&|$)/, "nor its link's");
    ok("the same script opened later from a file called prompter.md keeps its name and folder");
  } finally {
    await named.close();
    await obs3.stop();
  }

  // Long names (/break-ui): the longest title and scene title that keep their own words (40 characters)
  // with no space to break at. The files popover's line names OBS's whole folder and the renamed file, and must
  // still wrap inside the popover, on a computer and on a phone, never scroll sideways.
  const LONG = "Supercalifragilisticexpialidociousvideos";
  const SCENE = "PNEUMONOULTRAMICROSCOPICSILICOVOLCANOXYZ";
  assert.equal(LONG.length, 40);
  assert.equal(SCENE.length, 40);
  const longCtx = await browser.newContext(DESKTOP);
  await longCtx.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  await longCtx.addInitScript(PICKER);
  const lp2 = await longCtx.newPage();
  watch(lp2);
  const obs7 = await startObsStandin({ port: 4455 });
  obs7.record.remux = "false";
  const sideways = (page) => page.evaluate(() => { const pop = document.querySelector(".files-pop"); return [pop.scrollWidth, pop.clientWidth]; });
  try {
    await open(lp2, SCRIPT.replace("Melapress Black Friday", LONG).replace("SECOND PART", SCENE));
    await settings(lp2);
    await lp2.locator('.obs-mark label:has(input[value="on"])').click();
    await until(lp2, () => document.querySelector(".obs-mark-note").textContent.includes("“Stream”"));
    await closeFiles(lp2);
    await lp2.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
    await until(lp2, () => document.querySelector(".rec-light .rec-tag").textContent === "S2 · T1");
    const path = await record(lp2, obs7);
    assert.equal(path, `D:\\Stream\\${LONG.toLowerCase()}\\02-${SCENE.toLowerCase()}\\scene-02-${SCENE.toLowerCase()}-take-01.mkv`, "both names keep their own words, no short mark");
    await stop(lp2, obs7);
    await settings(lp2);
    await until(lp2, () => document.querySelector(".obs-mark-says").textContent.includes("Last renamed: 0-scene-02-"), undefined, 9000);
    const [wide, room] = await sideways(lp2);
    assert.ok(wide <= room, `the files popover never scrolls sideways on a computer: ${wide} > ${room}`);
    await closeFiles(lp2);
    await lp2.setViewportSize({ width: 390, height: 844 });
    await openFiles(lp2);
    await until(lp2, () => document.querySelector(".obs-mark-says").textContent.includes("Last renamed: 0-scene-02-"));
    const [wideP, roomP] = await sideways(lp2);
    assert.ok(wideP <= roomP, `nor in a phone-sized window: ${wideP} > ${roomP}`);
    await lp2.locator(".obs-mark").screenshot({ path: join(out, "best-mark-long-names-phone.png") });
    screenshots.push(join(out, "best-mark-long-names-phone.png"));
    ok("40-character names with no space: the files popover's folder and renamed file line wraps, never scrolls sideways, on a computer or in a phone-sized window");
  } finally {
    await longCtx.close();
    await obs7.stop();
  }

  assert.deepEqual(errors, [], errors.join("\n"));
  ok("no page or console errors");
  return { checks, screenshots };
}
