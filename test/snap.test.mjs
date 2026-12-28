import { test } from "node:test";
import assert from "node:assert/strict";
import { SNAP_NUDGE_GAP, snapNearest, snapScroller, snapSpring, snapStops, snapStopsNear, snapWheel } from "../src/snap.mjs";

// A window that scrolls where it is told (held inside 0..max, as a browser does), and frames and a clock
// the test runs by hand: each frame is 16 ms on.
function fakePage({ stops, y = 0, max = 2000, reduced = false, lines = [100, 140, 180, 220, 260, 300, 340, 380, 420, 460, 500, 540, 580, 620, 660, 700, 740] } = {}) {
  const page = { t: 0, queue: [], ends: 0, reduced, lines };
  page.view = { scrollY: y, scrollTo(_x, top) { this.scrollY = Math.max(0, Math.min(max, top)); } };
  page.snap = snapScroller({
    view: page.view,
    frame: (fn) => page.queue.push(fn),
    cancel: (id) => { if (id) page.queue.length = 0; },
    now: () => page.t,
    reduced: () => page.reduced,
    stops: stops ?? (() => snapStops(page.lines, max)),
    max: () => max,
    onEnd: () => { page.ends++; },
  });
  page.run = (frames = 200) => {
    const path = [];
    for (let i = 0; i < frames && page.queue.length; i++) {
      page.t += 16;
      page.queue.shift()();
      path.push(page.view.scrollY);
    }
    return path;
  };
  return page;
}

test("the spring lands on its target from rest without swinging back, and starts gently", () => {
  let s = { pos: 0, vel: 0 };
  const path = [];
  for (let i = 0; i < 100; i++) {
    s = snapSpring(s, 40, 0.016);
    path.push(s.pos);
    if (s.done) break;
  }
  assert.ok(path.at(-1) > 39.5 && path.at(-1) <= 40, "lands within half a pixel");
  assert.ok(path.every((p, i) => i === 0 || p >= path[i - 1]), "never moves back");
  assert.ok(path[0] < 4, "the first frame moves only a little: a gentle start");
  assert.ok(path.length < 30, "lands in well under half a second");
});

test("the spring keeps its speed when the target moves on mid-glide, and holds a skipped frame to 50 ms", () => {
  const mid = snapSpring({ pos: 20, vel: 600 }, 80, 0.016);
  const fromRest = snapSpring({ pos: 20, vel: 0 }, 80, 0.016);
  assert.ok(mid.vel > fromRest.vel && mid.pos > fromRest.pos);
  assert.deepEqual(snapSpring({ pos: 0, vel: 0 }, 40, 5), snapSpring({ pos: 0, vel: 0 }, 40, 0.05));
});

test("a wheel's first sign is one line, a calm click is always one line", () => {
  let r = snapWheel(null, 100, 1000, 40);
  assert.equal(r.n, 1);
  r = snapWheel(r.g, 100, 1150, 40); // the next click, 150 ms on
  assert.equal(r.n, 1);
  assert.equal(r.g.acc, 0, "nothing left over to make the next click two lines");
  r = snapWheel(r.g, -100, 1200, 40);
  assert.deepEqual([r.n, r.dir], [1, -1], "turning back is a new nudge");
  r = snapWheel(r.g, -100, 1200 + SNAP_NUDGE_GAP + 1, 40);
  assert.equal(r.n, 1, "a pause starts a new nudge");
  assert.equal(snapWheel(r.g, 0, 1500, 40).n, 0);
});

test("a trackpad's small signs cost about two lines of scrolling per line when slow, less when fast", () => {
  const lines = (signs, gap, size) => {
    let r = snapWheel(null, size, 0, 40);
    let n = r.n;
    for (let i = 1; i <= signs; i++) { r = snapWheel(r.g, size, i * gap, 40); n += r.n; }
    return n;
  };
  const slow = lines(30, 16, 4); // 120 px at a quarter px/ms
  const fast = lines(30, 8, 30); // 900 px at nearly 4 px/ms
  assert.ok(slow >= 1 && slow <= 3, `slow: ${slow}`);
  assert.ok(fast >= 20, `fast: ${fast}`);
});

test("the stops: the page's top and each line's, inside the page, sorted, close ones once", () => {
  assert.deepEqual(snapStops([300, 101, 100, -20, 2500], 2000), [0, 100, 300, 2000]);
  assert.equal(snapNearest([0, 100, 300], 180), 1);
  assert.equal(snapNearest([0, 100, 300], 250), 2);
  assert.equal(snapNearest([0, 100, 200], 150), 1, "the first of two as near");
});

test("a step glides exactly one line and lands on it", () => {
  const p = fakePage({ y: 140 });
  p.snap.step(1);
  assert.ok(p.snap.gliding);
  const path = p.run();
  assert.equal(p.view.scrollY, 180);
  assert.ok(path[0] > 140 && path[0] < 145, "a gentle start, never a frame back");
  assert.ok(path.every((y, i) => i === 0 || y >= path[i - 1]));
  assert.equal(p.snap.gliding, false);
  assert.equal(p.ends, 1);
});

test("a nudge mid-glide carries on from the line the glide heads for", () => {
  const p = fakePage({ y: 140 });
  p.snap.step(1);
  p.run(3);
  p.snap.step(1);
  p.run();
  assert.equal(p.view.scrollY, 220, "two lines on, not one from wherever it was");
});

test("a flick of several lines lands exactly on a line; up and the page's ends hold", () => {
  const p = fakePage({ y: 140 });
  p.snap.step(1, 6);
  p.run();
  assert.equal(p.view.scrollY, 380);
  p.snap.step(-1);
  p.run();
  assert.equal(p.view.scrollY, 340);
  p.snap.step(-1, 99);
  p.run();
  assert.equal(p.view.scrollY, 0, "the top of the page");
  p.snap.step(1, 999);
  p.run();
  assert.equal(p.view.scrollY, 740, "the last line");
});

test("between two lines (a section jump), a step goes to the next line that way", () => {
  const p = fakePage({ y: 175 });
  p.snap.step(1);
  p.run();
  assert.equal(p.view.scrollY, 180, "the line just below, though it was the nearest");
  p.view.scrollY = 145;
  p.snap.step(-1);
  p.run();
  assert.equal(p.view.scrollY, 140, "the line just above, though it was the nearest");
  p.view.scrollY = 145;
  p.snap.step(1, 3);
  p.run();
  assert.equal(p.view.scrollY, 260, "three lines down counts the next one as the first");
});

test("with reduced motion every move is an instant jump by the same lines", () => {
  const p = fakePage({ y: 140, reduced: true });
  p.snap.step(1);
  assert.equal(p.view.scrollY, 180);
  assert.equal(p.queue.length, 0, "no frames");
  assert.equal(p.snap.gliding, false, "no glide is left running");
  p.snap.step(1, 6);
  assert.equal(p.view.scrollY, 420);
  assert.equal(p.snap.gliding, false);
  p.view.scrollY = 430;
  p.snap.settle();
  assert.equal(p.view.scrollY, 420);
  assert.equal(p.queue.length, 0, "a settle asks for no frames either");
  assert.equal(p.snap.gliding, false);
});

test("settle: the nearest line eases onto the reading line, and nothing moves when it is there", () => {
  const p = fakePage({ y: 205 });
  p.snap.settle();
  const path = p.run();
  assert.equal(p.view.scrollY, 220);
  assert.ok(path.length <= 30);
  p.snap.settle();
  assert.equal(p.queue.length, 0);
  p.view.scrollY = 221;
  p.snap.settle();
  assert.equal(p.queue.length, 0, "within a pixel and a half is there");
});

test("anything else that moves the page mid-glide wins, and stop drops the glide where it is", () => {
  const p = fakePage({ y: 140 });
  p.snap.step(1, 6);
  p.run(2);
  p.view.scrollY = 1200; // a section jump
  p.run();
  assert.equal(p.view.scrollY, 1200);
  assert.equal(p.snap.gliding, false);
  p.snap.step(1);
  p.run(2);
  const at = p.view.scrollY;
  p.snap.stop();
  assert.equal(p.snap.gliding, false);
  assert.equal(p.queue.length, 0);
  assert.equal(p.view.scrollY, at);
});

test("a step with no lines does nothing", () => {
  const p = fakePage({ y: 0, lines: [] });
  p.snap.step(1);
  assert.equal(p.view.scrollY, 0, "only the top of the page to stop at");
  assert.equal(p.snap.gliding, false);
});

test("nearby stops match the whole page through wraps, reversals and layout changes", () => {
  let rows;
  const full = fakePage({ stops: () => snapStops(rows.flat(), 2000) });
  const near = fakePage({ stops: (at, n) => snapStopsNear(rows.length, i => rows[i], at, n, 2000) });
  for (const height of [19.25, 37, 12]) {
    rows = Array.from({ length: 180 }, (_, i) => {
      const y = Math.floor(i / 3) * height * 2 - 20;
      return [[], [y, y + height], [y + height, y + height + 1]][i % 3];
    });
    for (const y of [0, 1, 200, 400.5, 1076, 1999, 2000]) {
      for (const page of [full, near]) page.view.scrollY = y;
      for (const moves of [[], [1], [-1], [6, 3, -4], [-7, 2], [400], [-400]]) {
        for (const page of [full, near]) {
          if (!moves.length) page.snap.settle();
          for (const move of moves) {
            page.snap.step(Math.sign(move), Math.abs(move));
            page.run(2);
          }
          page.run();
        }
        assert.equal(near.view.scrollY, full.view.scrollY);
      }
    }
  }
});

test("settling and stepping skip long runs of hidden lines in the middle and at both edges", () => {
  const rows = Array.from({ length: 180 }, (_, i) =>
    i < 20 || (i >= 60 && i <= 95) || i >= 160 ? [] : [10 * i]);
  const full = () => snapStops(rows.flat(), 2000);
  const near = (at, n) => snapStopsNear(rows.length, i => rows[i], at, n, 2000);
  for (const y of [0, 199, 590, 774, 775, 776, 960, 1590, 2000]) {
    for (const dir of [-1, 0, 1]) {
      const land = (stops) => {
        const page = fakePage({ stops, y, reduced: true });
        if (dir) page.snap.step(dir);
        else page.snap.settle();
        return page.view.scrollY;
      };
      assert.equal(land(near), land(full), `from ${y}, direction ${dir}`);
    }
  }
});

test("a shared row continues past the last measured line and rounds a pixel higher", () => {
  const tops = [280, 321, 321, 321, 321, 320, 360];
  const stops = (at, n) => snapStopsNear(tops.length, i => [tops[i]], at, n, 2000);
  const p = fakePage({ stops, y: 280, reduced: true });
  p.snap.step(1);
  assert.equal(p.view.scrollY, 320);
  p.view.scrollY = 300.5; // Closer to 320 than 280, but a tie if we only saw 321.
  p.snap.settle();
  assert.equal(p.view.scrollY, 320);
});

test("a nudge after a wrap changes mid-glide counts from the target in pixels", () => {
  const rows = [[100], [140], [180], [220], [260]];
  const p = fakePage({ y: 140, stops: (at, n) => snapStopsNear(rows.length, i => rows[i], at, n, 2000) });
  p.snap.step(1);
  p.run(2);
  assert.ok(p.snap.gliding);
  rows[0] = [60, 100]; // One more row before the target at 180.
  p.snap.step(1);
  p.run();
  assert.equal(p.view.scrollY, 220);
});

test("one step in a long script measures only a few lines", () => {
  let reads = 0;
  const stops = snapStopsNear(10000, i => {
    reads++;
    return [40 * i];
  }, 200000, 1, 400000);
  assert.ok(stops.includes(199960) && stops.includes(200040));
  assert.ok(reads <= 24, reads);
});
