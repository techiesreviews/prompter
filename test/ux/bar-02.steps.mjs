// F-bar-02, Quiet reading controls: the start screen, Paste, the menu, a tip, a missed link and the waiting window.
import { besideStudio } from "../browser/studio.mjs";
import { dock, openPasted, scrollToSection } from "../suite-kit.mjs";

const SCRIPT = "### **INTRO · 00:00**\n\nHere is a calm first line.\nAnd a second one.\n\n### **1 · THE PAGE · 00:30**\n\n- Example page: https://example.com/\n\nThis line has a page.\nIt opens on the main screen.\n";

export default async function run({ browser, base, device, phone, shot }) {
  const { page: menuPage } = await besideStudio({ browser, base, device })({ active: "" });
  await shot(menuPage, "start");
  await menuPage.locator('.empty [data-action="demo"]').click();
  await menuPage.locator("techies-suite .trigger").click();
  await menuPage.locator("techies-suite .video-select").waitFor();
  await shot(menuPage, "no-video-selected");

  const context = await browser.newContext({ ...device, reducedMotion: "reduce" });
  await context.route("https://example.com/", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Example page</h1>" }));
  await context.addInitScript(() => {
    localStorage.setItem("prompter-camframe", "on");
    window.getScreenDetails = () => new Promise(() => {}); // the permission question stays open
  });
  const page = await context.newPage();
  await page.goto(base);
  await page.locator('.empty [data-action="paste"]').click();
  await page.locator("#paste-text").waitFor();
  await page.waitForTimeout(1500); // fixed wait on purpose: the CamFrame link looks for CamFrame first
  await shot(page, "paste");
  await openPasted(page, base, SCRIPT);
  if (!phone) {
    await (await dock(page, ".next")).hover();
    await page.waitForTimeout(600); // fixed wait on purpose: a tip shows after a short rest
    await shot(page, "tip");
  }
  await scrollToSection(page, 1);
  await page.waitForTimeout(1200); // fixed wait on purpose: a page opens only once the scroll has settled
  await shot(page, "link-without-main-screen");

  // The page's window closes at once, so that page is held back; then the main screen opens.
  const [first] = await Promise.all([context.waitForEvent("page"), page.locator(".links .link").first().click()]);
  await first.waitForURL("https://example.com/");
  await first.close();
  await page.locator(".cut-note").waitFor();
  await shot(page, "cut-off");
  await (await dock(page, "#screen-btn")).click();
  const [waiting] = await Promise.all([context.waitForEvent("page"), page.locator("#screen-pop .screen").click()]);
  await waiting.locator("[data-note]").waitFor();
  await shot(waiting, "waiting-window");
}
