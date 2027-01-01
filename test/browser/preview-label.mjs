// TOOLS-601: the test address says Preview and its version on the start screen's last line, in the style of
// the lines above it, and nowhere once a script is open. The live page shows no such line.
import assert from "node:assert/strict";
import { join } from "node:path";
import { build } from "../../scripts/build.mjs";

const VERSION = "0123456789abcdef0123456789abcdef01234567";

export async function run({ browser, base, out }) {
  const checks = [];
  const screenshots = [];
  const ok = (line) => { checks.push(line); console.log(`ok ${line}`); };
  const { html } = build(join(out, "preview-label-build"), { host: "preview-prompter.techies.tools", version: VERSION });

  for (const [name, viewport] of [["desktop", { width: 1366, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    const shot = async (what) => {
      const file = join(out, `preview-label-${what}-${name}.png`);
      await page.screenshot({ path: file });
      screenshots.push(file);
    };
    await page.goto(base);
    await page.locator(".empty .card").waitFor();
    assert.equal(await page.locator("[data-version]").count(), 0);
    ok(`${name}: the live page has no Preview line`);

    await page.route(base, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
    await page.goto(base);
    const label = page.locator("[data-version]");
    await label.waitFor();
    assert.equal(await label.textContent(), "Preview 0123456");
    const looks = await page.locator(".card-foot p").evaluateAll((lines) => lines.map((p) => {
      const { color, fontSize, fontWeight } = getComputedStyle(p);
      return `${color} ${fontSize} ${fontWeight}`;
    }));
    assert.equal(looks.length, 2);
    assert.equal(new Set(looks).size, 1, looks.join(" | "));
    await shot("start");
    ok(`${name}: the start screen ends with Preview and the version, as quiet as the privacy line above it`);

    await page.locator('.empty [data-action="demo"]').click();
    await page.locator(".section").first().waitFor();
    assert.equal(await label.isVisible(), false);
    await shot("script");
    ok(`${name}: it is gone once a script is open`);
    await page.close();
  }
  return { checks, screenshots };
}
