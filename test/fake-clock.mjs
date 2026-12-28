// The fake clock of the CamFrame link's and the relay link's tests.

/** Lets everything already promised run. */
export const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => { setImmediate(done); }); };

/** Timers and a clock that move only when the test calls `advance(ms)`. */
export function fakeClock(start = 1_000_000) {
  let now = start;
  let ids = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { timers.set(++ids, { fn, at: now + ms, every }); return ids; };
  return {
    now: () => now,
    clock: {
      setTimeout: (fn, ms) => add(fn, ms, 0),
      clearTimeout: (id) => { timers.delete(id); },
      setInterval: (fn, ms) => add(fn, ms, ms),
      clearInterval: (id) => { timers.delete(id); },
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        await flush();
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, t] = due;
        now = t.at;
        if (t.every) t.at += t.every; else timers.delete(id);
        t.fn();
      }
      now = end;
      await flush();
    },
  };
}
