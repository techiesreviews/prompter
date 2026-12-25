// Waits for the real condition instead of a fixed time, shared by the browser suites.

/** Until the transitions and animations that end (not the looping ones, like a pulsing dot, nor paused
 * ones) have ended: on the element `sel`, or on the whole page; 5 s at most. Two frames first, so a change
 * the page makes on its next frame has started its transition. */
export const transitionsDone = (page, sel = null) => page.evaluate(async (sel) => {
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const all = sel ? document.querySelector(sel)?.getAnimations() ?? [] : document.getAnimations();
  const ending = all.filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity);
  await Promise.race([Promise.all(ending.map((a) => a.finished.catch(() => {}) /* a cancelled animation has ended too */)), new Promise((done) => setTimeout(done, 5000))]);
}, sel);

/** Until the page has stood still for `ms` (it stopped scrolling), looked at on every frame; 5 s at most. */
export const scrollStill = (page, ms = 120) => page.evaluate((ms) => new Promise((done) => {
  let y = scrollY;
  let since = performance.now();
  const end = since + 5000;
  const look = (now) => {
    if (scrollY !== y) { y = scrollY; since = now; }
    if (now - since >= ms || now > end) done();
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}), ms);
