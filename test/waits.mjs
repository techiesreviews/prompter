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
