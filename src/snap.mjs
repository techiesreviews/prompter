// Snap to the line (TOOLS-491 step 5): the only way the script scrolls by hand. A wheel click, an arrow
// key or a small swipe glides exactly one line onto the reading line, with a gentle start; a nudge
// while it glides carries on from there; a quick flick moves several lines and still lands on one.
// A touch or the scrollbar scrolls as usual, and when it stops the nearest line settles onto the
// reading line. With reduced motion every move is an instant jump, by the same number of lines.
// Inlined into the page by scripts/build.mjs (no imports; `export function`/`export const` only).

/** How stiff the glide is: a critically damped spring, about a quarter second to land. */
export const SNAP_OMEGA = 24;
/** A wheel sign this long after the one before starts a new nudge (ms). */
export const SNAP_NUDGE_GAP = 200;
/** A stopped touch or scrollbar settles onto the nearest line this long after its last scroll (ms). */
export const SNAP_SETTLE_MS = 140;

/**
 * One step of the critically damped spring that carries the page to `to`: `s` is { pos, vel } (px,
 * px/s), `dt` seconds (held to 50 ms, so a frame the browser skipped does not jump). It never swings
 * back past `to` from rest, and keeps its speed when `to` changes mid-glide. `done` once it is
 * within half a pixel and nearly still.
 */
export function snapSpring(s, to, dt) {
  dt = Math.min(0.05, Math.max(0, dt));
  const e0 = s.pos - to;
  const c = s.vel + SNAP_OMEGA * e0;
  const ex = Math.exp(-SNAP_OMEGA * dt);
  const e = (e0 + c * dt) * ex;
  const vel = (s.vel - SNAP_OMEGA * c * dt) * ex;
  return { pos: to + e, vel, done: Math.abs(e) < 0.5 && Math.abs(vel) < 20 };
}

/**
 * How many lines one wheel sign moves, and the wheel's state after it. `g` is the state ({ t, dir,
 * acc, speed }, or null at first), `dy` the sign's move in px (down positive), `now` ms, `lineH` the
 * line height in px. The first sign of a nudge is one line. Keep going and the lines come faster
 * the faster the wheel turns: slow costs about two lines of scrolling per line, fast less than one.
 * A calm mouse-wheel click is always one line: what is left over from the click before never turns
 * it into two.
 */
export function snapWheel(g, dy, now, lineH) {
  const dir = Math.sign(dy);
  const mag = Math.abs(dy);
  if (!dir) return { g, n: 0, dir: 0 };
  const dt = g ? now - g.t : Infinity;
  if (dt > SNAP_NUDGE_GAP || dir !== g.dir) return { g: { t: now, dir, acc: 0, speed: 0 }, n: 1, dir };
  const v = mag / Math.max(8, dt);
  const next = { t: now, dir, acc: g.acc, speed: g.speed ? 0.5 * g.speed + 0.5 * v : v };
  if (mag >= 40 && dt >= 100) return { g: { ...next, acc: 0 }, n: 1, dir };
  next.acc += mag;
  const cost = lineH * (next.speed < 0.4 ? 2.2 : next.speed < 1 ? 1.5 : next.speed < 2 ? 1.1 : 0.8);
  const n = Math.floor(next.acc / cost);
  next.acc -= n * cost;
  return { g: next, n, dir };
}

/**
 * The scroll tops the page can stop at: the top of the page, then each line's (`tops`, px, any
 * order), held inside 0..`max`, sorted, and one of any two closer than 2 px.
 */
export function snapStops(tops, max) {
  const held = [0, ...tops].map((t) => Math.max(0, Math.min(max, Math.round(t)))).sort((a, b) => a - b);
  return held.filter((t, i) => i === 0 || t - held[i - 1] >= 2);
}

/**
 * Return the sorted stops in 0..max needed to settle at `at` or move up to `n` steps from it.
 * The `count` spoken lines run from top to bottom. rowsOf(i) gives line i's scroll positions
 * in pixels, in reading order, or [] if hidden. Measure again on each call because the layout
 * can change between nudges.
 */
export function snapStopsNear(count, rowsOf, at, n, max) {
  const measured = new Map();
  function rows(i) {
    if (!measured.has(i)) measured.set(i, rowsOf(i));
    return measured.get(i);
  }
  let lo = 0, hi = count;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    let i = mid;
    while (i < hi && !rows(i).length) i++;
    if (i < hi && Math.round(rows(i)[0]) <= at) lo = i + 1;
    else hi = mid;
  }

  // Keep n stops plus one spare on either side. An unseen line can share the outer
  // row and round a pixel higher. On the left, also discount the page top that
  // snapStops always adds, even if we started measuring halfway down the page.
  for (let radius = n + 3; ; radius *= 2) {
    const start = Math.max(0, lo - radius);
    const end = Math.min(count, lo + radius);
    const tops = [];
    for (let i = start; i < end; i++) tops.push(...rows(i));
    const list = snapStops(tops, max);
    const nearest = snapNearest(list, at);
    if ((start === 0 || nearest >= n + 2) && (end === count || list.length - nearest > n + 1)) return list;
  }
}

/** The index of the stop in `stops` nearest to `y` (the first of two as near). */
export function snapNearest(stops, y) {
  let best = 0;
  for (let i = 1; i < stops.length; i++) if (Math.abs(stops[i] - y) < Math.abs(stops[best] - y)) best = i;
  return best;
}

/**
 * The glide itself. `view` is the window (scrollY, scrollTo(x, y)), `frame`/`cancel` queue and drop an
 * animation frame, `now()` is ms, `reduced()` says whether motion is reduced, `stops(at, n)` gives the
 * scroll tops within n steps of at and `max()` how far the page scrolls. `onEnd()` runs when a
 * glide lands or is dropped. Anything else that moves the page during a glide (a section jump, the
 * voice, the scrollbar) wins: the glide sees the page is not where it left it and stops.
 */
export function snapScroller({ view, frame, cancel, now, reduced, stops, max, onEnd = () => {} }) {
  let spring = null; // { pos, vel, last, to, set } while gliding by spring
  let ease = null; // { from, dist, t0, dur, set } while settling
  let target = null; // the stop the glide heads for, so a nudge mid-glide counts on from there
  let raf = 0;
  const clamp = (y) => Math.max(0, Math.min(max(), Math.round(y)));
  const put = (y) => { view.scrollTo(0, y); return clamp(y); };
  const moved = (set) => Math.abs(view.scrollY - set) > 2;
  function end(land) {
    cancel(raf);
    raf = 0;
    const was = spring || ease;
    if (land !== undefined) put(land);
    spring = ease = target = null;
    if (was) onEnd();
  }
  function tick() {
    raf = 0;
    const t = now();
    if (spring) {
      // A smooth scroll it stopped reports where it really stopped a frame late: the glide starts from there.
      if (spring.fresh) Object.assign(spring, { fresh: false, pos: view.scrollY, set: Math.round(view.scrollY) });
      else if (moved(spring.set)) { end(); return; }
      const s = snapSpring(spring, spring.to, (t - spring.last) / 1000);
      if (s.done) { end(spring.to); return; }
      Object.assign(spring, { pos: s.pos, vel: s.vel, last: t, set: put(s.pos) });
    } else if (ease) {
      if (moved(ease.set)) { end(); return; }
      const k = Math.min(1, (t - ease.t0) / ease.dur);
      if (k >= 1) { end(ease.from + ease.dist); return; }
      ease.set = put(ease.from + ease.dist * (1 - Math.pow(1 - k, 3)));
    } else return;
    raf = frame(tick);
  }
  /** Glides to scroll top `y` by spring, keeping the speed of a glide already going. */
  function springTo(y) {
    y = clamp(y);
    if (!spring && Math.abs(y - view.scrollY) < 0.5) return;
    if (reduced()) { end(); view.scrollTo(0, y); return; }
    if (ease) { cancel(raf); raf = 0; ease = null; }
    // A smooth scroll still going (the voice's own move) stops where it is, so the glide starts from there.
    if (!spring) { view.scrollTo(0, view.scrollY); spring = { pos: view.scrollY, vel: 0, last: now(), set: Math.round(view.scrollY), fresh: true }; }
    spring.to = y;
    if (!raf) raf = frame(tick);
  }
  return {
    get gliding() { return !!(spring || ease); },
    /**
     * Moves `n` lines down (`dir` 1) or up (-1) from the line the glide heads for, or the line at the
     * reading line. Between two lines (after a section jump, a resize), the next line that way is the first.
     */
    step(dir, n = 1) {
      if (!n) return;
      const y = view.scrollY;
      const list = stops(target ?? y, n);
      if (!list.length) return;
      let base = snapNearest(list, target ?? y);
      if (target === null && Math.abs(list[base] - y) > 1.5) {
        const after = list.findIndex((s) => s > y);
        base = dir > 0 ? (after < 0 ? list.length : after) - 1 : after < 0 ? list.length : after;
      }
      const next = Math.max(0, Math.min(list.length - 1, base + dir * n));
      springTo(list[next]);
      target = spring ? list[next] : null;
    },
    /** The nearest line settles onto the reading line, a short ease-out glide (none if it is there). */
    settle() {
      if (spring || ease) return;
      const list = stops(view.scrollY, 1);
      if (!list.length) return;
      const y = clamp(list[snapNearest(list, view.scrollY)]);
      const dist = y - view.scrollY;
      if (Math.abs(dist) <= 1.5) return;
      if (reduced()) { view.scrollTo(0, y); return; }
      ease = { from: view.scrollY, dist, t0: now(), dur: Math.min(420, 180 + Math.sqrt(Math.abs(dist)) * 6), set: Math.round(view.scrollY) };
      raf = frame(tick);
    },
    /** Drops the glide where it is (a touch, a section jump). */
    stop() { end(); },
  };
}
