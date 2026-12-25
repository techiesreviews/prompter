// The script on the prompter stays during a take, whichever way another one comes in: a file that reads
// slowly, a link, the person's agent. It waits for the end of the take, or the agent is told to try again.
// A script the person pastes and opens during a take opens at once. (Studio's switches: studio.mjs.)
// The take list, after OBS was turned off during a take, is here too.
// A stand-in OBS (test/obs-standin.mjs) on a port of its own; never a real OBS.
import assert from "node:assert/strict";
import { encodeScript } from "../../src/core.mjs";
import { startObsStandin } from "../obs-standin.mjs";

const scriptOf = (name) => `### **INTRO · 00:00**\n\n${Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of the ${name} script.`).join("\n\n")}\n`;
const file = (name) => ({ name: `${name}.md`, mimeType: "text/markdown", buffer: Buffer.from(scriptOf(name)) });

/** A file whose name starts with "slow" is read only once the test says so (window.__read()). */
const SLOW_FILES = () => {
  const text = File.prototype.text;
  const go = new Promise((done) => { window.__read = done; });
  File.prototype.text = async function () {
    if (this.name.startsWith("slow")) await go;
    if (this.name.includes("gone")) throw new DOMException("moved", "NotFoundError");
    return text.call(this);
  };
};

export async function run({ browser, base }) {
  const checks = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };

  /** A page with script A open and the OBS link on. */
  const start = async () => {
    const obs = await startObsStandin();
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
    await context.addInitScript((port) => {
      localStorage.setItem("prompter-obs", "on");
      localStorage.setItem("prompter-obs-address", `127.0.0.1:${port}`);
    }, obs.port);
    await context.addInitScript(() => localStorage.setItem("prompter-agent", JSON.stringify({ token: "tp1-stand-in", createdAt: Date.now() })));
    await context.addInitScript(SLOW_FILES);
    const page = await context.newPage();
    page.on("pageerror", (e) => { throw e; });
    let socket;
    const answers = [];
    await page.routeWebSocket("**/api/relay", (ws) => { socket = ws; ws.onMessage((m) => { const got = JSON.parse(m); if (got.type === "result") answers.push(got); }); });
    /** The agent's show_script, on the stand-in relay: gives its answer. */
    const show = async (preset) => {
      const n = answers.length;
      socket.send(JSON.stringify({ type: "call", id: String(n), tool: "show_script", args: { markdown: scriptOf("agent's"), title: "From the agent", preset } }));
      for (const until = Date.now() + 5000; answers.length === n;) {
        assert.ok(Date.now() < until, "the agent gets an answer");
        await page.waitForTimeout(20); // a poll: the answer goes to the stand-in relay, never on the page
      }
      return answers[n];
    };
    await page.goto(base);
    await page.locator(".file-input").setInputFiles(file("first"));
    await shows(page, "first");
    await page.locator('.obs[data-state="on"]').waitFor({ state: "attached", timeout: 8000 });
    return { obs, page, show, async end() { await context.close(); await obs.stop(); } };
  };
  const shows = (page, name) => page.locator(".script [data-k]", { hasText: `of the ${name} script` }).first().waitFor({ timeout: 5000 });
  const stays = async (page, name) => {
    await page.waitForTimeout(500); // long enough for a script to (wrongly) open
    assert.equal(await page.locator(".script [data-k]", { hasText: `of the ${name} script` }).count(), 12, `the ${name} script stays`);
  };
  const light = (page, state) => page.locator(`.rec-light[data-state="${state}"]`).waitFor({ timeout: 8000 });
  const record = async (page) => { await page.keyboard.press("r"); await light(page, "recording"); };
  const stop = async (page) => { await page.keyboard.press("r"); await light(page, "idle"); };
  const paste = async (page, text) => {
    await page.locator(".open-btn").click();
    await page.locator('#open-menu [data-action="paste"]').click();
    await page.locator("#paste-text").fill(text);
    await page.locator('[data-action="open-paste"]').click();
    await page.locator("dialog[open]").waitFor({ state: "detached" });
  };

  { // A file still being read when the take starts.
    const { page, end } = await start();
    await page.locator(".file-input").setInputFiles(file("slow"));
    await record(page);
    await page.evaluate(() => window.__read());
    await stays(page, "first");
    await stop(page);
    await shows(page, "slow");
    ok("a file that finishes reading during a take opens only when the take has ended");

    await record(page);
    await page.locator(".file-input").setInputFiles(file("second"));
    await page.locator(".file-input").setInputFiles(file("third"));
    await stays(page, "slow");
    await page.evaluate(() => { window.__seen = []; new MutationObserver(() => window.__seen.push(document.querySelector(".script").textContent.includes("second script"))).observe(document.querySelector(".script"), { childList: true }); });
    await stop(page);
    await shows(page, "third");
    await stays(page, "third");
    assert.ok(!(await page.evaluate(() => window.__seen.includes(true))), "the older of the two never opens");
    ok("of two files opened during a take only the newest opens afterwards");
    await end();
  }

  // A file that waits, and a newer one that opens nothing, read only once the take has ended.
  for (const [newer, why, says] of [[{ ...file("slow-empty"), buffer: Buffer.from("Plain words with no section.") }, "has no sections", "No sections found"], [file("slow-gone"), "cannot be read", "could not be read"]]) {
    const { page, end } = await start();
    await record(page);
    await page.locator(".file-input").setInputFiles(file("second"));
    await page.locator(".file-input").setInputFiles(newer);
    await stop(page);
    await stays(page, "first");
    await page.evaluate(() => window.__read());
    await shows(page, "second");
    await page.locator("[role=alert]", { hasText: says }).waitFor({ timeout: 5000 });
    ok(`a file that waits opens when a newer one ${why}, and the page says why that one did not`);
    await end();
  }

  { // The same, with the newer one read while the take still runs.
    const { page, end } = await start();
    const says = page.getByText("The new script opens when the take has ended.");
    await record(page);
    await page.evaluate(() => {
      const slow = File.prototype.text;
      const go = new Promise((done) => { window.__readOlder = done; });
      File.prototype.text = async function () { if (this.name === "second.md") await go; return slow.call(this); };
    });
    await page.locator(".file-input").setInputFiles(file("second"));
    await page.locator(".file-input").setInputFiles({ ...file("slow-empty"), buffer: Buffer.from("Plain words with no section.") });
    await page.evaluate(() => window.__readOlder());
    await says.waitFor({ state: "attached", timeout: 5000 });
    await page.evaluate(() => window.__read());
    await page.locator("[role=alert]", { hasText: "No sections found" }).waitFor({ timeout: 5000 });
    await stays(page, "first");
    await stop(page);
    await shows(page, "second");
    ok("a file read behind a newer one says that it waits, and opens after the take when that one has no sections");
    await end();
  }

  { // A video folder with no script in it, and a file read only after a paste took its place.
    const { page, end } = await start();
    await record(page);
    await page.locator(".file-input").setInputFiles(file("second"));
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => ({ kind: "directory", name: "gone", async *entries() { throw new Error("gone"); }, async *values() { throw new Error("gone"); }, async getFileHandle() { throw new Error("gone"); }, async getDirectoryHandle() { throw new Error("gone"); } });
      document.querySelector('#open-menu [data-action="open-folder"]').click();
    });
    await page.locator("[role=alert]", { hasText: "Could not read this video folder" }).waitFor({ timeout: 5000 });
    await stays(page, "first");
    await stop(page);
    await shows(page, "second");
    ok("a file that waits opens when a video folder asked for after it cannot be read");

    await record(page);
    await page.locator(".file-input").setInputFiles(file("slow"));
    await paste(page, scriptOf("pasted"));
    await shows(page, "pasted");
    await page.evaluate(() => {
      window.__heard = () => [...document.querySelectorAll('[role="status"], [aria-live]')].some((el) => el.textContent.includes("opens when the take has ended"));
      window.__read();
    });
    await stays(page, "pasted");
    assert.equal(await page.evaluate(() => window.__heard()), false, "nothing is promised for a file that was dropped");
    await stop(page);
    await stays(page, "pasted");
    ok("a file dropped for a paste says nothing and never opens");
    await end();
  }

  { // A link, and a broken one.
    const { page, obs, end } = await start();
    const packed = await encodeScript(scriptOf("linked"));
    await record(page);
    await page.evaluate((s) => { location.hash = `#s=${s}`; }, packed);
    await stays(page, "first");
    await page.evaluate(() => { location.hash = "#s=broken"; });
    await stays(page, "first");
    await page.evaluate((s) => { location.hash = `#s=${s}`; }, await encodeScript("Plain words with no section."));
    await stays(page, "first");
    assert.equal(obs.requests("StopRecord").length, 0, "a link that cannot open never stops the take");
    await page.evaluate((s) => { location.hash = `#s=${s}`; }, packed);
    await stays(page, "first");
    await stop(page);
    await shows(page, "linked");
    ok("a link opened during a take waits for its end, and a broken one leaves the take and the script alone");

    await record(page);
    await page.evaluate((s) => { location.hash = `#s=${s}`; }, await encodeScript(scriptOf("second")));
    await stays(page, "linked");
    await page.evaluate(() => { location.hash = "#s=broken"; });
    await stays(page, "linked");
    await stop(page);
    await shows(page, "second");
    await page.waitForFunction(() => location.hash.length > 20);
    ok("a link that waits opens after the take when a newer one is broken, and the address is its own again");
    await end();
  }

  { // By hand, and OBS turned off.
    const { page, obs, end } = await start();
    await record(page);
    await page.locator(".file-input").setInputFiles(file("second"));
    await stays(page, "first");
    await paste(page, scriptOf("pasted"));
    await shows(page, "pasted");
    assert.equal(obs.record.active, true, "the take goes on");
    await stop(page);
    await stays(page, "pasted");
    ok("a script the person pastes during a take opens at once, and an older one that waited is dropped");

    await record(page);
    await page.locator(".file-input").setInputFiles(file("third"));
    await stays(page, "pasted");
    await page.evaluate(() => document.querySelector("#obs-pop .obs").click());
    await shows(page, "third");
    ok("turning OBS off lets a waiting script open");
    await end();
  }

  { // The connection lost with nothing recording, and a recording begun in OBS itself meanwhile.
    const { page, obs, end } = await start();
    obs.answer = (type) => (type === "GetRecordStatus" ? { late: 2000 } : null);
    const asked = obs.requests("GetRecordStatus").length;
    obs.drop();
    obs.press(true);
    for (const until = Date.now() + 8000; obs.requests("GetRecordStatus").length === asked;) {
      assert.ok(Date.now() < until, "the page is back and asks");
      await page.waitForTimeout(20); // a poll: the question goes to the stand-in OBS, never on the page
    }
    await page.locator(".file-input").setInputFiles(file("second"));
    await stays(page, "first");
    await light(page, "recording");
    await stays(page, "first");
    obs.press(false);
    await shows(page, "second");
    ok("after a lost connection the script stays until OBS has said whether it records by now");
    await end();
  }

  { // The page reloaded while OBS records, and OBS slow to say so.
    const { page, obs, show, end } = await start();
    await record(page);
    obs.answer = (type) => (type === "GetRecordStatus" ? { late: 2500 } : null);
    await page.reload();
    await shows(page, "first");
    await page.locator(".file-input").setInputFiles(file("second"));
    assert.match((await show("lex")).error || "", /try again/i, "the agent is refused until OBS has said how it is");
    await stays(page, "first");
    assert.equal(await page.locator('.rec-light[data-state="recording"]').count(), 0, "OBS has not answered yet");
    await light(page, "recording");
    await stays(page, "first");
    await stop(page);
    await shows(page, "second");
    ok("after a reload during a take the script stays, also before OBS has said that it records");
    await end();
  }

  { // The page reloaded with the OBS link on and OBS not running.
    const { page, obs, show, end } = await start();
    await obs.stop();
    const packed = await encodeScript(scriptOf("linked"));
    for (const [name, open] of [
      ["linked", () => page.evaluate((s) => { location.hash = `#s=${s}`; }, packed)],
      ["second", () => page.locator(".file-input").setInputFiles(file("second"))],
      ["agent's", async () => {
        const answer = await show("lex");
        if (answer.error) { await light(page, "trouble"); await page.waitForTimeout(500); await show("lex"); } // the agent tries again, as it is told
      }],
    ]) {
      await page.reload();
      await page.locator(".script [data-k]").first().waitFor();
      await open();
      await shows(page, name);
    }
    ok("with OBS linked but not running, a link, a file and the agent's script open after a reload");
    await end();
  }

  { // A recording begun in OBS itself, or in another window.
    const { page, obs, show, end } = await start();
    obs.sayStarting();
    await page.waitForTimeout(100); // the word has no sign on the page
    await page.locator(".file-input").setInputFiles(file("second"));
    assert.match((await show("lex")).error || "", /try again/i);
    await stays(page, "first");
    obs.press(true);
    await light(page, "recording");
    await stays(page, "first");
    obs.press(false);
    await shows(page, "second");
    ok("a recording begun in OBS itself keeps the script from the moment OBS says it is starting");
    await end();
  }

  { // A take left at one OBS address, and the link moved to another.
    const { page, obs, end } = await start();
    const other = await startObsStandin();
    const turnObs = () => page.evaluate(() => document.querySelector("#obs-pop .obs").click());
    const moveTo = async ({ port }) => {
      await turnObs();
      await page.evaluate((p) => localStorage.setItem("prompter-obs-address", `127.0.0.1:${p}`), port);
      await turnObs();
      await page.locator('.obs[data-state="on"]').waitFor({ state: "attached", timeout: 8000 });
    };
    await record(page);
    await moveTo(other);
    await page.locator("#saves-btn").evaluate((el) => el.click());
    const row = page.locator("#files-pop .f", { has: page.locator(".star") }).first();
    assert.match(await row.textContent(), /Not confirmed by OBS/, "the other OBS cannot say how that take is");
    assert.equal(await row.locator(".star").isDisabled(), false);
    await page.locator(".file-input").setInputFiles(file("second"));
    await shows(page, "second");
    await moveTo(obs);
    await light(page, "recording");
    await page.locator(".file-input").setInputFiles(file("first"));
    await stays(page, "second");
    obs.press(false);
    await shows(page, "first");
    await page.locator("#saves-btn").evaluate((el) => { if (!document.querySelector("#files-pop:popover-open")) el.click(); });
    assert.doesNotMatch(await row.textContent(), /OBS/, "its own OBS said it stopped");
    ok("a take left at another OBS address is not confirmed, never 'still writing' for ever, and settles once its own OBS answers");
    await end();
    await other.stop();
  }

  { // The take list, after OBS was turned off during a take.
    const { page, obs, end } = await start();
    const turnObs = () => page.evaluate(() => document.querySelector("#obs-pop .obs").click());
    const take = page.locator("#files-pop .star").first();
    await record(page);
    await turnObs();
    await page.locator("#saves-btn").evaluate((el) => el.click());
    await page.locator("#files-pop:popover-open").waitFor();
    assert.equal(await take.isDisabled(), true, "nobody said OBS stopped");
    await turnObs();
    await light(page, "recording");
    assert.equal(await take.isDisabled(), true, "OBS still records it");
    obs.press(false);
    await page.locator("#files-pop .star:enabled").first().waitFor({ timeout: 5000 });
    assert.equal(await page.getByText("OBS still writing").count(), 0);
    ok("a take left recording when OBS was turned off can get its star once OBS is back and has stopped");
    await end();
  }

  { // The person's agent, on a stand-in relay.
    const { page, show, end } = await start();
    const preset = () => page.evaluate(() => localStorage.getItem("prompter-preset"));
    const before = await preset();
    await record(page);
    const refused = await show("lex");
    await stays(page, "first");
    assert.match(refused.error, /take[\s\S]*try again/i, "the agent hears why, and that it can try again later");
    assert.equal(await preset(), before, "the preset stays too");
    await stop(page);
    assert.equal((await show("lex")).result?.opened, true, "after the take it opens");
    await shows(page, "agent's");
    assert.equal(await preset(), "lex");
    ok("an agent's script during a take is refused with 'try again', and opens after it");
    await end();
  }

  return { checks, screenshots: [] };
}
