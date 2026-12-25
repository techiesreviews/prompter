import assert from "node:assert/strict";
import { test } from "node:test";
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

test("a voice, auto-scroll or recording that runs keeps it on without a touch", async () => {
  const s = setup();
  await s.awake.used();
  s.busy = true;
  s.now += AWAKE_IDLE_MS * 3;
  await s.awake.check();
  assert.equal(s.on(), 1);
});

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

test("a refusal is no error, and is not asked again with every scroll", async () => {
  const s = setup();
  s.refuse = true;
  await s.awake.used();
  await s.awake.used();
  assert.equal(s.asked, 1);
  s.refuse = false;
  s.now += AWAKE_RETRY_MS;
  await s.awake.used();
  assert.equal(s.on(), 1);
});
