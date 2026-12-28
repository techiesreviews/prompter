import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { AWAKE_IDLE_MS, AWAKE_RETRY_MS, keepAwake } from "../src/stay-awake.mjs";
import { INLINED } from "../scripts/build.mjs";

function setup() {
  const s = { now: 1_000_000, reading: true, busy: false, asked: 0, refuse: false, locks: [] };
  const newLock = () => {
    const lock = new EventTarget();
    lock.on = true;
    lock.release = async () => { lock.on = false; lock.dispatchEvent(new Event("release")); };
    s.locks.push(lock);
    return lock;
  };
  s.ask = async () => {
    s.asked++;
    if (s.refuse) throw new DOMException("low battery", "NotAllowedError");
    return newLock();
  };
  s.awake = keepAwake({ ask: () => s.ask(), reading: () => s.reading, busy: () => s.busy, now: () => s.now });
  s.on = () => s.locks.filter((l) => l.on).length;
  s.newLock = newLock;
  return s;
}

test("the page inlines it", () => assert.ok(INLINED.includes("src/stay-awake.mjs")));

test("the screen stays on while a script is read, with one lock however much the reader scrolls", async () => {
  const s = setup();
  await Promise.all([s.awake.used(), s.awake.used(), s.awake.used()]);
  await s.awake.used();
  assert.deepEqual([s.asked, s.on()], [1, 1]);
});

test("no script on the page: the screen is left alone", async () => {
  const s = setup();
  s.reading = false;
  await s.awake.used();
  assert.equal(s.asked, 0);
});

test("a script left open lets the screen switch off after a while, and reading on keeps it on again", async () => {
  const s = setup();
  await s.awake.used();
  s.now += AWAKE_IDLE_MS - 1;
  await s.awake.check();
  assert.equal(s.on(), 1);
  s.now += 1;
  await s.awake.check();
  assert.equal(s.on(), 0);
  await s.awake.used();
  assert.equal(s.on(), 1);
});

test("voice or recording keeps the screen on without a touch", async () => {
  const s = setup();
  await s.awake.used();
  s.busy = true;
  s.now += AWAKE_IDLE_MS * 3;
  await s.awake.check();
  assert.equal(s.on(), 1);
});

// Run the page's actual auto-scroll and wake-lock wiring with a small scroll area.
// The page object supplies the globals for tick, runAuto and the wake-lock listener.
// The hand-scroll browser suite checks that scrollBy at the bottom sends no scroll event.
function scrollingPage(stop) {
  const s = setup();
  const window = new EventTarget();
  window.scrollY = 0;
  window.scrollBy = (_, dy) => {
    const next = Math.min(100, window.scrollY + dy);
    if (next === window.scrollY) return;
    window.scrollY = next;
    window.dispatchEvent(new Event("scroll"));
  };
  const ownWords = { up: -1 };
  const page = {
    window, document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    root: {}, MutationObserver: class { observe() {} }, isEmpty: () => false,
    navigator: { wakeLock: { request: s.ask } }, keepAwake: options => keepAwake({ ...options, now: () => s.now }),
    setInterval(check) { s.check = check; },
    autoOn: true, voiceOn: false, obs: { recording: false }, askShowing: false,
    speed: 50, lastFrame: 0, autoFrame: 0, setAutoTip() {}, snap: { gliding: false },
    requestAnimationFrame(fn) { s.frame = fn; return 1; }, cancelAnimationFrame() { s.frame = null; },
    scripts: { now: { ownWords } }, reading: { look: () => ({}), topFor: () => 50 },
    stopAhead: () => stop === "question" ? 0 : -1, ownStopEl() {},
    showOwn(n) { ownWords.up = n; page.runAuto(); },
  };
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const auto = app.match(/^function tick\(ts\) \{[\s\S]*?^function runAuto\(\) \{[\s\S]*?^\}/m)?.[0];
  const awake = app.match(/^if \(navigator\.wakeLock\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(auto && awake, "check where src/app.js defines tick, runAuto and the wake-lock listener");
  runInNewContext(`${auto}\n${awake}`, page);
  page.runAuto();
  s.frame(1000);
  s.now += 10 * 60_000;
  s.frame(2000);
  if (stop === "cue") {
    page.askShowing = true;
    page.runAuto();
  }
  if (stop === "bottom") s.frame(3000);
  assert.equal(window.scrollY, stop === "bottom" ? 100 : 50);
  assert.equal(Boolean(s.frame), stop === "bottom");
  assert.equal(page.autoOn, true);
  return s;
}

for (const stop of ["bottom", "question", "cue"]) {
  test(`auto-scroll at the ${stop}: count idle time from the last real movement`, async () => {
    const s = scrollingPage(stop);
    await s.check();
    s.now += 19 * 60_000;
    s.frame?.(4000);
    await s.check();
    assert.equal(s.on(), 1, "still on 19 minutes after movement");
    // Reproduce the 21-minute end-of-script case and check the exact boundary at both pauses.
    s.now += stop === "bottom" ? 2 * 60_000 : 60_000;
    s.frame?.(5000);
    await s.check();
    assert.equal(s.on(), 0, "released once idle for 20 minutes");
  });
}

test("after a long recording the reader gets the full time again before the screen may switch off", async () => {
  const s = setup();
  s.busy = true;
  await s.awake.used();
  s.now += AWAKE_IDLE_MS * 3;
  await s.awake.check();
  s.busy = false;
  await s.awake.check(); // the page looks every second
  s.now += AWAKE_IDLE_MS - 1;
  await s.awake.check();
  assert.equal(s.on(), 1);
  s.now += 1;
  await s.awake.check();
  assert.equal(s.on(), 0);
});

test("the full time starts when the recording stops, not at the last look before it", async () => {
  const s = setup();
  s.busy = true;
  await s.awake.used();
  s.now += 30_000; // nothing looked meanwhile
  s.busy = false;
  await s.awake.check();
  s.now += AWAKE_IDLE_MS - 1;
  await s.awake.check();
  assert.equal(s.on(), 1);
});

test("the browser took the lock away with the page hidden: it is asked again on the way back", async () => {
  const s = setup();
  await s.awake.used();
  s.reading = false;
  await s.locks[0].release();
  await s.awake.check();
  s.reading = true;
  await s.awake.check();
  assert.deepEqual([s.asked, s.on()], [2, 1]);
});

test("the script closes while the browser is still answering: the lock goes back", async () => {
  const s = setup();
  let answer;
  s.ask = () => new Promise((resolve) => { answer = () => resolve(s.newLock()); });
  const asking = s.awake.used();
  s.reading = false;
  answer();
  await asking;
  assert.equal(s.on(), 0);
});

test("a lock granted while hidden goes back and the reader gets a fresh one on return", async () => {
  const s = setup();
  const pending = Promise.withResolvers();
  const ask = s.ask;
  s.ask = async () => {
    await pending.promise;
    return ask();
  };
  const asking = s.awake.used();
  s.reading = false;
  await s.awake.used();
  pending.resolve();
  await asking;
  assert.deepEqual([s.asked, s.on()], [1, 0]);
  s.reading = true;
  await s.awake.used();
  assert.deepEqual([s.asked, s.on()], [2, 1]);
});

for (const quickReturn of [false, true]) {
  test(`a request interrupted by hiding is refused ${quickReturn ? "after" : "before"} the reader returns`, async () => {
    const s = setup();
    const next = s.ask;
    const pending = Promise.withResolvers();
    s.ask = () => pending.promise;
    const asking = s.awake.used();
    s.reading = false;
    await s.awake.used();
    s.ask = next;
    if (quickReturn) {
      s.reading = true;
      await s.awake.used();
    }
    pending.reject(new DOMException("hidden", "NotAllowedError"));
    await asking;
    if (!quickReturn) {
      assert.equal(s.on(), 0);
      s.reading = true;
      await s.awake.used();
    }
    assert.equal(s.on(), 1, "no minute-long wait for a visible script");
  });
}

test("a refusal is no error, and is not asked again with every scroll", async () => {
  const s = setup();
  s.refuse = true;
  await s.awake.used();
  await s.awake.used();
  s.reading = false;
  await s.awake.used();
  s.reading = true;
  s.now += AWAKE_RETRY_MS - 1;
  await s.awake.used();
  assert.equal(s.asked, 1);
  s.refuse = false;
  s.now += 1;
  await s.awake.used();
  assert.equal(s.on(), 1);
});
