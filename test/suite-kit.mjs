// What more than one browser suite (test/browser/) uses. It sits outside that folder because every file
// in there is run as a suite; a change here runs every suite (scripts/agents/specs-affected.mjs).
import assert from "node:assert/strict";
import { join } from "node:path";

/** A run's own lists of passed checks and screenshots; screenshots are named `<prefix>-<name>.png` in `out`. */
export function recorder(out, prefix) {
  const checks = [];
  const screenshots = [];
  return {
    checks, screenshots,
    ok(line) { checks.push(line); console.log(`ok ${line}`); },
    async shot(page, name) {
      const file = join(out, `${prefix}-${name}.png`);
      await page.screenshot({ path: file });
      screenshots.push(file);
    },
  };
}

export const until = (page, fn, arg, timeout = 6000) => page.waitForFunction(fn, arg, { timeout });

/** Until `fn()` holds on the stand-in OBS's side (in this process), which catches up a moment after the page's. */
export async function obsUntil(fn, what, timeout = 3000) {
  for (const end = Date.now() + timeout; !fn();) {
    assert.ok(Date.now() < end, what);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Opens `text` through the start screen's paste window. */
export async function openPasted(page, base, text) {
  await page.goto(base);
  await page.locator('.empty [data-action="paste"]').click();
  await page.locator("#paste-text").fill(text);
  await page.locator('[data-action="open-paste"]').click();
  await page.locator(".section").first().waitFor();
}

/** Scrolls so section `i` starts at the reading line, wherever that line is (dragged or the default 34%). */
export const scrollToSection = (page, i) => page.evaluate((n) => {
  const el = document.querySelectorAll(".section")[n];
  window.scrollTo(0, el.offsetTop - document.querySelector(".reading-line").getBoundingClientRect().top + 2);
}, i);

/** A control bar button. The bar tucks away after scrolling down; a mouse near the bottom edge brings it back. */
export async function dock(page, sel) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width / 2, height - 30);
  await page.locator(`.dock[data-tucked="false"], .dock:not([data-tucked])`).waitFor();
  await page.waitForTimeout(300); // fixed wait on purpose: the bar slides in for 260 ms after its state says it is out
  return page.locator(`.dock ${sel}`);
}

/** For `locator.evaluate`: what a press on a part of a range field lands on in its middle, and whether its right edge is the value. */
export const sliderHit = (el) => {
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const edge = document.elementFromPoint(r.right - 2, r.top + r.height / 2);
  return [hit.closest(".range-value") ? "value" : hit.id, edge.closest(".range-value") !== null];
};

/** The spoken line that has reached the reading line (the last whose top is at most 4 px under it, as the page counts). */
export const spokenAtLine = (page) => page.evaluate(() => {
  const y = document.querySelector(".reading-line").getBoundingClientRect().top;
  return [...document.querySelectorAll(".script [data-k]")].findLast((el) => el.getBoundingClientRect().top <= y + 4)?.textContent ?? null;
});

/** Until the page stops scrolling. */
export async function waitForScrollStop(page) {
  for (let last = NaN, n = 0; n < 40; n++) {
    await page.waitForTimeout(120); // fixed wait on purpose: this is the poll itself, between two looks at the scroll position
    const y = await page.evaluate(() => scrollY);
    if (y === last) return;
    last = y;
  }
}

/**
 * One message from a scripted agent to /mcp with its token; `body()` makes each try's own. The suites' many
 * agents share one address, so /mcp's rate limit may answer 429: wait as it says, up to three times.
 */
export async function agentPost(base, token, body) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify(body()) });
    if (res.status !== 429 || tries === 3) return res;
    await new Promise((done) => setTimeout(done, (Number(res.headers.get("retry-after")) || 5) * 1000 + 200));
  }
}
