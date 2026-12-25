// The 0- mark (TOOLS-500): starring a take tells the OBS add-on (obs/techies-prompter-favourite.lua)
// which take is the scene's favourite, over the OBS link: the Prompter writes the favourites and
// best-takes.md's text into the OBS profile's settings, and the add-on renames the files in OBS's
// record folder. A stand-in OBS (test/obs-standin.mjs) answers on OBS's own port and keeps those
// settings in `obs.profile`; the add-on's "I run" setting is set here by hand. Never a real OBS.
import assert from "node:assert/strict";
import { join } from "node:path";
import { startObsStandin } from "../obs-standin.mjs";
import { OBS_PORT } from "../specs-ports.mjs";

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
const ADDON = "https://github.com/techiesreviews/prompter/blob/dev/obs/techies-prompter-favourite.lua";
const FAVOURITES = "TechiesPrompter/Favourites";
const BEST = "TechiesPrompter/BestTakes";
const fav = (take) => `melapress-black-friday/02-second-part/scene-02-second-part-take-0${take}`;
const ADD_ON = "TechiesPrompter/AddOn";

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
  const row = (page) => page.evaluate(() => {
    const addOn = document.querySelector(".obs-mark-addon");
    return {
      shown: !document.querySelector(".obs-mark").hidden,
      on: document.querySelector('input[name="best-mark"][value="on"]').checked,
      note: document.querySelector(".obs-mark-folder").textContent,
      addOn: addOn.hidden ? null : addOn.textContent,
      plain: document.querySelector(".obs-mark-plain").textContent,
    };
  });
  const record = async (page, obs) => {
    await page.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "recording");
    return obs.record.path;
  };
  const stop = async (page, obs) => {
    await page.keyboard.press("r");
    await obsUntil(() => !obs.record.active, "OBS stops");
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle");
  };
  const toS2 = (page) => page.evaluate(() => { const el = document.querySelectorAll(".section")[2]; window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2); });
  // A take starred from the rail beside the script: the take picked there, then the star by the light.
  const railStar = async (page, n) => {
    await page.mouse.move(4, 450);
    await until(page, () => document.querySelector(".rec-rail").getBoundingClientRect().width > 60);
    await page.locator(`.rail-take[data-take="${n}"]`).click();
    await page.locator(".rec-light").hover(); // the star shows while the light is hovered
    await page.locator(".rec-star").click();
    await page.mouse.move(683, 300);
  };
  const favouriteIs = (obs, want, what, timeout = 4000) => obsUntil(() => obs.profile[FAVOURITES] === want, `${what}: ${obs.profile[FAVOURITES]}`, timeout);
  // BestTakes holds one entry per project, split by spaces: the project, "|", the text in %XX form.
  const bestText = (obs, project = "melapress-black-friday") => {
    const entry = (obs.profile[BEST] || "").split(" ").find((e) => e.startsWith(`${project}|`)) || "";
    return { project: entry ? project : "", text: decodeURIComponent(entry.slice(project.length + 1)) };
  };
  // The page sends best-takes.md after the star, two OBS answers later, so wait for it as for the star.
  const bestNames = (obs, take, what, timeout = 4000) =>
    obsUntil(() => bestText(obs).text.includes(`scene-02-second-part-take-0${take}`), `${what}: ${obs.profile[BEST]}`, timeout);

  let obs = await startObsStandin({ port: OBS_PORT });
  let addOnLooks = null; // the add-on running: it writes a new time on each look, also into OBS once it is back
  const ctx = await browser.newContext(DESKTOP);
  await ctx.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const page = await ctx.newPage();
  watch(page);
  try {
    // A device that once allowed the browser into its recordings folder kept it in a database of its own: the
    // page deletes it at start-up, now the add-on renames (TOOLS-500).
    await page.goto(base);
    await page.evaluate(() => new Promise((done, fail) => {
      const made = indexedDB.open("prompter-folders", 1);
      made.onupgradeneeded = () => made.result.createObjectStore("folders");
      made.onsuccess = () => { made.result.close(); done(); };
      made.onerror = () => fail(made.error);
    }));
    assert.ok((await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).includes("prompter-folders"), "the old database is there to begin with");
    await page.reload();
    // indexedDB.databases() only answers later, so ask again until the database is gone (waitForFunction would take
    // the unanswered promise as a yes).
    const gone = await page.evaluate(async () => {
      for (const end = Date.now() + 6000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
        if (!(await indexedDB.databases()).some((d) => d.name === "prompter-folders")) return true;
      }
      return false;
    });
    assert.ok(gone, "the old recordings-folder database is deleted when the page starts");
    await open(page);
    await settings(page);
    assert.equal(await page.locator("#files-pop label[for=folder-name]").textContent(), "Video folder");
    assert.equal(await page.locator("#folder-name").inputValue(), await page.locator("#saves-v").evaluate((el) => el.textContent.split("\\")[0]), "the box holds the folder the saves line names");
    assert.deepEqual(await page.locator("#files-pop .cols h4").allTextContents(), ["Folder", "best-takes.md"]);
    await until(page, () => !document.querySelector(".obs-mark-addon").hidden);
    assert.deepEqual(await row(page), {
      shown: true,
      on: false,
      note: "Takes save to D:\\Stream\\melapress-black-friday\\.",
      addOn: "Add the OBS add-on to get the 0- mark: techies-prompter-favourite.lua, then OBS > Tools > Scripts > +.",
      plain: "Plain leaves any 0- already given in place.",
    }, "off by default; where the takes go; the add-on missing, said once with its file");
    assert.equal(await page.locator(".obs-mark-addon a").getAttribute("href"), ADDON, "the line links to the add-on file");
    assert.equal(await page.locator(".obs-mark-fix, .obs-mark-says").count(), 0, "no folder to pick or allow: the add-on renames");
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
    ok("files popover: the 0- mark is off by default and says where the takes go; with the add-on missing one line links to it and says how to add it; Plain says it leaves marks in place; focus shows as a fill");

    await page.locator('.obs-mark label:has(input[value="on"])').click();
    assert.equal((await row(page)).on, true);
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-best-mark")), "on", "remembered on this device");
    await page.waitForTimeout(500); // fixed wait on purpose: proves nothing is sent, so there is no state to wait for
    assert.equal(obs.profile[FAVOURITES], undefined, "no take yet: nothing sent");
    // The add-on running (it writes the time into the profile on each look): the line goes on the next open.
    let look = 1;
    obs.profile[ADD_ON] = String(look++); // it has already looked once before the popover opens
    addOnLooks = setInterval(() => { obs.profile[ADD_ON] = String(look++); }, 500);
    await closeFiles(page);
    await settings(page);
    await until(page, () => document.querySelector(".obs-mark-addon").hidden);
    assert.equal((await row(page)).addOn, null, "no add-on line while the add-on runs");
    await page.locator(".obs-mark").screenshot({ path: join(out, "best-mark-settings.png") });
    screenshots.push(join(out, "best-mark-settings.png"));
    await closeFiles(page);
    ok("0- on is remembered on this device and sends nothing before a take; with the add-on running, the add-on line is gone");

    await toS2(page);
    await until(page, () => document.querySelector(".rec-light .rec-tag").textContent === "S2 · T1");
    await record(page, obs);
    await favouriteIs(obs, fav(1), "a new take carries the star: OBS is told it is the favourite");
    await bestNames(obs, 1, "best-takes.md goes to the project's folder");
    const best = bestText(obs);
    assert.equal(best.project, "melapress-black-friday", "best-takes.md goes to the project's folder");
    assert.match(best.text, /scene-02-second-part-take-01/, "best-takes.md names the best take");
    await stop(page, obs);
    await record(page, obs);
    await favouriteIs(obs, fav(2), "the next take carries it");
    await stop(page, obs);
    ok("recording a take tells OBS it is the scene's favourite, with best-takes.md's text; the next take moves it");

    // An empty star reached by keyboard swaps its dim grey for the text colour, so it stays plain on the fill.
    await settings(page);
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
    await page.locator('#files-pop .star[aria-pressed="false"]').first().click();
    await favouriteIs(obs, fav(1), "the star in the files popover moves the favourite");
    await closeFiles(page);
    await railStar(page, 2);
    await favouriteIs(obs, fav(2), "the star by the light moves it back");
    ok("starring a take in the files popover or by the light tells OBS the new favourite");

    // OBS closed: a star is kept and sent once OBS is back.
    await obs.stop();
    await until(page, () => document.querySelector(".rec-light").dataset.state !== "idle");
    await railStar(page, 1);
    obs = await startObsStandin({ port: OBS_PORT });
    await favouriteIs(obs, fav(1), "the star made while OBS was closed reaches it once it is back", 15000);
    await bestNames(obs, 1, "and best-takes.md's text with it");
    ok("a star made while OBS is closed is kept and sent as soon as OBS is back");

    // Plain picked while a star made with OBS closed still waits: the waiting star is dropped, so nothing
    // reaches OBS once it is back, and the marks already given stay.
    await obs.stop();
    await until(page, () => document.querySelector(".rec-light").dataset.state !== "idle");
    await railStar(page, 2);
    await openFiles(page);
    await page.locator('.obs-mark label:has(input[value="off"])').click();
    assert.equal((await row(page)).on, false);
    assert.equal(await page.evaluate(() => localStorage.getItem("prompter-best-mark")), null, "off is the default: nothing kept");
    await closeFiles(page);
    obs = await startObsStandin({ port: OBS_PORT });
    obs.profile[FAVOURITES] = fav(1); // what OBS kept from before it closed
    const told = () => obs.requests("SetProfileParameter").filter((r) => r.requestData?.parameterCategory === "TechiesPrompter").length;
    await until(page, () => document.querySelector(".rec-light").dataset.state === "idle", undefined, 15000);
    await page.waitForTimeout(1500); // fixed wait on purpose: proves the dropped star is not sent, so there is no state to wait for
    assert.equal(told(), 0, "Plain: the star made while OBS was closed is not sent once it is back");
    assert.equal(obs.profile[FAVOURITES], fav(1), "Favourites unchanged");
    await railStar(page, 1);
    await page.waitForTimeout(1500); // fixed wait on purpose: proves Plain sends nothing, so there is no state to wait for
    assert.equal(told(), 0, "Plain sends nothing");
    ok("Plain sends nothing to OBS, also a star made while OBS was closed and still waiting for it");
  } finally {
    clearInterval(addOnLooks);
    await ctx.close();
    await obs.stop();
  }

  // OBS's record folder, as the files popover names it.
  const folder = await browser.newContext(DESKTOP);
  await folder.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const wp = await folder.newPage();
  watch(wp);
  const obs6 = await startObsStandin({ port: OBS_PORT });
  try {
    await open(wp);
    await settings(wp);
    // OBS's folder changed in OBS while the files popover was shut: opening it asks OBS again.
    await closeFiles(wp);
    obs6.record.directory = "E:\\Takes";
    await openFiles(wp);
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to E:\\Takes\\melapress-black-friday\\.");
    await closeFiles(wp);
    // A Mac or Linux OBS folder: the saves line under the light follows its slashes.
    obs6.record.directory = "/Users/lex/Takes";
    await openFiles(wp);
    await until(wp, () => document.querySelector("#saves-v").textContent.startsWith("melapress-black-friday/"));
    await closeFiles(wp);
    obs6.record.directory = "D:\\Stream";
    await settings(wp);
    await until(wp, () => document.querySelector("#saves-v").textContent.startsWith("melapress-black-friday\\"));
    ok("opening the files popover asks OBS for its folder again, so a folder changed in OBS meanwhile shows at once");
    // OBS refusing to say its folder: the line names the project folder alone.
    obs6.answer = (type) => (type === "GetRecordDirectory" ? { ok: false, code: 600 } : null);
    const asked = obs6.requests("GetRecordDirectory").length;
    await obsSwitch(wp);
    await obsSwitch(wp);
    await obsUntil(() => obs6.requests("GetRecordDirectory").length > asked, "the link back on asks OBS for its folder", 6000);
    await until(wp, () => document.querySelector(".rec-light").dataset.state === "idle"); // connected, so the refusal has come
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to melapress-black-friday/.");
    obs6.answer = null;
    ok("OBS refusing to say its folder: the files popover names the project folder alone");
    // OBS's folder is forgotten when the link is turned off: back on with OBS gone, the line names no old
    // folder, and says nothing about the add-on, since OBS cannot be asked.
    await obsSwitch(wp);
    await obs6.stop();
    await obsSwitch(wp);
    await until(wp, () => document.querySelector(".obs-mark-folder").textContent === "Takes save to melapress-black-friday/.");
    assert.doesNotMatch((await row(wp)).note, /D:\\Stream/, "no old folder");
    await wp.waitForTimeout(500); // fixed wait on purpose: proves the add-on line stays away, so there is no state to wait for
    assert.equal((await row(wp)).addOn, null, "no add-on line while OBS is out of reach");
    ok("OBS's folder is forgotten when the link is turned off; back on without OBS, the files popover names no old folder and no add-on line");
  } finally {
    await folder.close();
    await obs6.stop();
  }

  // TOOLS-499: a script with no # title line takes its project folder from the file it was opened from;
  // its link keeps that name, so a reload or Continue keeps the folder, and so does the same script
  // opened again with a line changed (a paste or the agent's show_script carry no file name).
  const named = await browser.newContext(DESKTOP);
  await named.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const np = await named.newPage();
  watch(np);
  const obs3 = await startObsStandin({ port: OBS_PORT });
  const untitled = SCRIPT.replace("# Melapress Black Friday\n\n", "");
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
  // with no space to break at. The files popover's lines name OBS's whole folder and the add-on, and must
  // still wrap inside the popover, on a computer and on a phone, never scroll sideways.
  const LONG = "Supercalifragilisticexpialidociousvideos";
  const SCENE = "PNEUMONOULTRAMICROSCOPICSILICOVOLCANOXYZ";
  assert.equal(LONG.length, 40);
  assert.equal(SCENE.length, 40);
  const longCtx = await browser.newContext(DESKTOP);
  await longCtx.addInitScript(() => { localStorage.setItem("prompter-obs", "on"); });
  const lp2 = await longCtx.newPage();
  watch(lp2);
  const obs7 = await startObsStandin({ port: OBS_PORT });
  const sideways = (page) => page.evaluate(() => { const pop = document.querySelector(".files-pop"); return [pop.scrollWidth, pop.clientWidth]; });
  try {
    await open(lp2, SCRIPT.replace("Melapress Black Friday", LONG).replace("SECOND PART", SCENE));
    await toS2(lp2);
    await until(lp2, () => document.querySelector(".rec-light .rec-tag").textContent === "S2 · T1");
    const path = await record(lp2, obs7);
    assert.equal(path, `D:\\Stream\\${LONG.toLowerCase()}\\02-${SCENE.toLowerCase()}\\scene-02-${SCENE.toLowerCase()}-take-01.mkv`, "both names keep their own words, no short mark");
    await stop(lp2, obs7);
    await settings(lp2);
    await until(lp2, () => !document.querySelector(".obs-mark-addon").hidden);
    const [wide, room] = await sideways(lp2);
    assert.ok(wide <= room, `the files popover never scrolls sideways on a computer: ${wide} > ${room}`);
    await closeFiles(lp2);
    await lp2.setViewportSize({ width: 390, height: 844 });
    await openFiles(lp2);
    await until(lp2, () => !document.querySelector(".obs-mark-addon").hidden);
    const [wideP, roomP] = await sideways(lp2);
    assert.ok(wideP <= roomP, `nor in a phone-sized window: ${wideP} > ${roomP}`);
    await lp2.locator(".obs-mark").screenshot({ path: join(out, "best-mark-long-names-phone.png") });
    screenshots.push(join(out, "best-mark-long-names-phone.png"));
    ok("40-character names with no space: the files popover's folder and add-on lines wrap, never scroll sideways, on a computer or in a phone-sized window");
  } finally {
    await longCtx.close();
    await obs7.stop();
  }

  assert.deepEqual(errors, [], errors.join("\n"));
  ok("no page or console errors");
  return { checks, screenshots };
}
