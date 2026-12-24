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
  File.prototype.text = async function () { if (this.name.startsWith("slow")) await go; return text.call(this); };
};

export async function run({ browser, base }) {
  const checks = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };

  /** A page with script A open and the OBS link on. */
  const start = async (ready = async () => {}) => {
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
    await ready(page);
    await page.goto(base);
    await page.locator(".file-input").setInputFiles(file("first"));
    await shows(page, "first");
    await page.locator('.obs[data-state="on"]').waitFor({ state: "attached", timeout: 8000 });
    return { obs, page, async end() { await context.close(); await obs.stop(); } };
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
    let socket;
    const answers = [];
    const { page, end } = await start((p) => p.routeWebSocket("**/api/relay", (ws) => { socket = ws; ws.onMessage((m) => { const got = JSON.parse(m); if (got.type === "result") answers.push(got); }); }));
    const show = async (preset) => {
      const n = answers.length;
      socket.send(JSON.stringify({ type: "call", id: String(n), tool: "show_script", args: { markdown: scriptOf("agent's"), title: "From the agent", preset } }));
      for (const until = Date.now() + 5000; answers.length === n;) {
        assert.ok(Date.now() < until, "the agent gets an answer");
        await page.waitForTimeout(20); // a poll: the answer goes to the stand-in relay, never on the page
      }
      return answers[n];
    };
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
