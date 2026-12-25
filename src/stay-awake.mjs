// Keeps the screen on while someone reads. Inlined into the page by scripts/build.mjs
// (no imports; `export function`/`export const` only).

/** After this long without a scroll, a key or a touch, the screen may switch off again. */
export const AWAKE_IDLE_MS = 20 * 60 * 1000;
/** Wait this long after a refusal (a phone that saves battery refuses, for one) before asking again. */
export const AWAKE_RETRY_MS = 60 * 1000;

/**
 * `ask()` gives the browser's wake lock. `reading()` is true while a script shows in a visible page, and
 * `busy()` while something runs by itself (Follow my voice, auto-scroll, a recording), which needs no touch.
 * Call `used()` when the reader does something, and `check()` when `reading` or `busy` may have changed.
 */
export function keepAwake({ ask, reading, busy, now = Date.now }) {
  let lock = null;
  let asking = false;
  let lastUse = -Infinity;
  let refusedAt = -Infinity;
  let wasBusy = false;

  function wanted() {
    const isBusy = busy();
    if (isBusy || wasBusy) lastUse = now(); // so the idle time starts when it stops, not at the last touch before it
    wasBusy = isBusy;
    return reading() && now() - lastUse < AWAKE_IDLE_MS;
  }

  function letGo() {
    const old = lock;
    lock = null;
    old?.release().catch(() => {}); // It is gone already, and that is what was asked.
  }

  async function check() {
    if (!wanted()) return letGo();
    if (lock || asking || now() - refusedAt < AWAKE_RETRY_MS) return;
    asking = true;
    try {
      const got = await ask();
      lock = got;
      // The browser takes the lock away itself when the page is hidden.
      got.addEventListener("release", () => { if (lock === got) lock = null; });
    } catch {
      refusedAt = now(); // The screen follows the device's own setting until the next try.
    } finally {
      asking = false;
    }
    if (lock && !wanted()) letGo(); // The script closed while the browser was answering.
  }

  return {
    check,
    used() {
      lastUse = now();
      return check();
    },
  };
}
