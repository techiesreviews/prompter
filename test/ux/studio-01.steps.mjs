// F-studio-01, Choose a video: a refused choice, the next one that works, and Studio Helper starting again.
import { besideStudio } from "../browser/studio.mjs";

export default async function run({ browser, base, device, shot }) {
  const { page, studio, save, restart } = await besideStudio({ browser, base, device })();
  const shows = (words) => page.locator(".script [data-k]", { hasText: words }).first().waitFor();
  const menu = page.locator("techies-suite .trigger");
  await shows("video one");
  await menu.click();
  studio.refuse = true;
  await page.locator("techies-suite .video-select").selectOption("b");
  await page.locator("techies-suite .video-note").filter({ hasText: "could not open" }).waitFor();
  await shot(page, "refused");
  studio.refuse = false;
  await page.locator("techies-suite .video-select").selectOption("b");
  await shows("video two");
  await shot(page, "chosen");
  await menu.click();
  restart("a");
  await shows("video one");
  save("a", "### **INTRO · 00:00**\n\nThis line was saved after the restart.\n");
  await shows("saved after the restart");
  await shot(page, "after-restart");
}
