// F-rec-02, Star a take: the Files popover without and with the OBS add-on, and the star after a take. A stand-in OBS.
import { startObsStandin } from "../obs-standin.mjs";
import { OBS_PORT } from "../specs-ports.mjs";
import { obsUntil, openPasted, scrollToSection } from "../suite-kit.mjs";

const PART = "One calm line.\nAnother calm line.\nThe last calm line.\n";

export default async function run({ browser, base, device, shot }) {
  const obs = await startObsStandin({ port: OBS_PORT });
  let addOn;
  try {
    const context = await browser.newContext({ ...device, reducedMotion: "reduce" });
    await context.addInitScript(() => localStorage.setItem("prompter-obs", "on"));
    const page = await context.newPage();
    await openPasted(page, base, `# Garden tips\n\n### **INTRO · 00:00**\n\n${PART}\n### **1 · THE SOIL · 00:30**\n\n${PART}`);
    const light = page.locator(".rec-light"), files = page.locator("#files-pop:popover-open");
    const openFiles = async () => { await light.hover(); await page.locator("#saves-btn").click(); await files.waitFor(); };
    await page.locator('.rec-light[data-state="idle"]').waitFor();
    await openFiles();
    await page.locator(".obs-mark-addon:not([hidden])").waitFor();
    await page.locator(".obs-mark-addon").scrollIntoViewIfNeeded();
    await shot(page, "add-on-missing");
    await page.locator('.obs-mark label:has(input[value="on"])').click();
    // The add-on writes a new time into the profile on each look.
    let look = 1;
    addOn = setInterval(() => { obs.profile["TechiesPrompter/AddOn"] = String(look++); }, 200);
    await page.evaluate(() => { document.querySelector("#files-pop").hidePopover(); document.activeElement?.blur(); });
    await scrollToSection(page, 1);
    await page.locator(".rec-light .rec-tag", { hasText: "S1 · T1" }).waitFor(); // the take goes to the scene the light names
    await page.keyboard.press("r");
    await obsUntil(() => obs.record.active, "OBS records");
    await page.locator('.rec-light[data-state="recording"]').waitFor();
    await page.keyboard.press("r");
    await page.locator('.rec-light[data-state="idle"]').waitFor();
    await light.hover();
    await page.locator(".rec-star[data-best]").waitFor();
    await shot(page, "starred-take");
    await openFiles();
    await page.locator(".obs-mark-addon[hidden]").waitFor({ state: "attached" });
    await shot(page, "add-on-running");
  } finally {
    clearInterval(addOn);
    await obs.stop?.();
  }
}
