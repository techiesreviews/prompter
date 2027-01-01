// The open script's own state, in one object made fresh each time a script opens and dropped when another
// opens (or the start screen shows), so nothing from the script before is still there: its sections, the
// section and link at the reading line, the link waiting to go on the main screen, the voice's place and
// the links it opened, the camera cues, the Text only switches. The page reads and writes that object; it keeps no loose copy.
// One exception: Studio saving the open script again hands over what is on the main screen (openScript in app.js).
// scripts/build.mjs inlines this file into the page after src/own-words.mjs and drops the import lines
// below, so keep it free of any other import and use only `export function`/`export const` forms.
import { voiceStart } from "./follow.mjs";
import { ownWordsState } from "./own-words.mjs";

/**
 * Everything that belongs to one open script, fresh. `text` is its Markdown, `saved` its save day
 * (YYYY-MM-DD, or null when not known), `sections` what parse() made of it, `name` the name of the file it
 * was loaded from, without .md ("" when it came another way; the takes' folder is named after it, TOOLS-499). The rest starts empty and
 * fills while it is read:
 * - `active`: the section at the reading line (-1 before the first look);
 * - `anchor`, `anchorKey`: the link above the reading line ({ s, l } and "s:l", see linkAt), and
 *   `settleTimer`, its wait before it goes on the main screen, and `anchorDue`, the scroll place where
 *   turning Text only on or off carried a later link above the reading line without sending it (it goes
 *   on the main screen at the reader's next move away from there; null when none);
 * - `shownUrl`: the page this script last put on the main screen;
 * - `ownShown`: the pages this script opened in a window of their own (sites that cut the main screen
 *   off), so none opens a second one by itself, and `ownUrl`, the last of them, marked as showing until
 *   the next page goes to the main screen;
 * - `voiceLines` (speechWords of each spoken line, by data-k), `voiceSections` (the section number of each
 *   spoken line, by data-k, so a jump into another section takes a longer run) and `voice` (Follow my voice's state, see
 *   voiceStart and voiceStep: where the voice is, the speech results already followed, the link the voice
 *   last opened by its label and the speech result it was heard in);
 * - `ownWords` (the [Your words: …] reminders and the current stop, see ownWordsState);
 * - `cues` (the camera cues by data-cue) and `cueAbove` (those above the reading line; null until the
 *   first look, which sends nothing);
 * - `switches` (Text only: what the hidden lines do, in reading order, see switchesOf), `passed` (how many of
 *   them reached the reading line) and `missedKey` (the page that belongs on the main screen now but could
 *   not go there: no main screen, cut off, or held back; "" when none);
 * - `prepared`: the pre-open run's word on each page it opened (by the address the main screen loads):
 *   "opening" while it loads, "ready" once it had its time, "failed" when it could not open; `prepWhy`
 *   holds a failed page's reason in plain words ("Pop-ups blocked: allow pop-ups for this site", "The helper did not answer", ...);
 * - `pushOwed`: opened from the start screen, its link is still owed a new history entry (so Back returns
 *   there); a script opened before that link lands takes the entry over;
 * - `spots` (the spotlights by data-spot: { start, end, words }, the spoken lines, by data-k, they stay on
 *   for; see activeSpot), `spotOn` (the one at the reading line, -1 when none), `spotTimer` (its wait
 *   before it goes on) and `spotLit` (the words now spotlit on the main screen, their page and the turn
 *   they went on in, { url, words, turn }; null when none).
 */
export function scriptState({ text = "", saved = null, sections = [], name = "", studioId = "", shownUrl = "", ownShown = new Set(), ownUrl = "" } = {}) {
  return {
    text,
    saved,
    sections,
    name,
    studioId,
    active: -1,
    anchor: null,
    anchorKey: "",
    settleTimer: 0,
    anchorDue: null,
    shownUrl,
    ownShown,
    ownUrl,
    voiceLines: [],
    voiceSections: [],
    voice: voiceStart(-1),
    ownWords: ownWordsState(),
    cues: [],
    cueAbove: null,
    switches: [],
    passed: 0,
    missedKey: "",
    prepared: new Map(),
    prepWhy: new Map(),
    pushOwed: false,
    spots: [],
    spotOn: -1,
    spotLit: null,
    spotTimer: 0,
  };
}

/** How long Studio Helper, on this computer, has for each answer. */
export const ANSWER_MS = 10_000;
/** How long a file, a folder or a link has: a file may first have to come from the cloud. */
export const FILE_MS = 30_000;

/**
 * A `fetch` for Studio Helper that breaks off a call after ANSWER_MS, also halfway its answer, so it ends as a lost
 * connection does. Asking for news (/api/events/poll) may take the time it asks for on top: the helper waits that long.
 */
export function studioFetch(send, { setTimeout: later } = globalThis) {
  return (url, options = {}) => {
    const { signal } = options;
    const stop = new AbortController();
    const end = () => stop.abort(signal.reason);
    if (signal?.aborted) end(); else signal?.addEventListener("abort", end, { once: true });
    const waits = String(url).endsWith("/api/events/poll") ? JSON.parse(options.body).timeoutMs : 0;
    // Never cleared, as the answer's own text may still be on its way: breaking off a call that is over does nothing.
    later(() => {
      signal?.removeEventListener("abort", end);
      stop.abort(new Error("Studio Helper did not answer."));
    }, waits + ANSWER_MS);
    return send(url, { ...options, signal: stop.signal });
  };
}
/** The only way from this page to Studio Helper: for the scripts, and for the menu (scripts/build.mjs). */
export const studioSend = studioFetch((...call) => globalThis.fetch(...call));

/**
 * The page's one open script. `clock` ({ setTimeout, clearTimeout }) is the browser's, or a stand-in in tests.
 * Read: `now`, the open script's state (an empty one on the start screen). Do: `open({ text, saved,
 * sections })` replaces it with a fresh state and returns that; `close()` replaces it with an empty one (the
 * start screen); `current(state)` says whether a state is still the open one, so a late answer for a script
 * that has gone (its link packed, say) changes nothing;
 * `settle(fn, ms)` runs `fn` after `ms` unless a newer settle, `unsettle()` or another script comes first.
 *
 * `ask()`, called before a script is fetched (a link unpacked, a file read, a video chosen), gives that request.
 * Calling it says whether it is the newest that can still open, `request.out()` whether it may still open at all. Each request ends in one of three ways:
 *   - its script opens: `open(fields, { request })`, or `request.done()` when that script is already there. The
 *     requests before it are dropped;
 *   - it opens nothing: `request.undo()`, and the one before it is the newest again;
 *   - it is dropped: a newer one opened, or a script or the start screen came with no request of its own.
 * `turn(request, busy)` waits until the request may open and says so, or false when it is dropped. It waits while
 * a newer request may still open, while `held()` (a take keeps the open script, see takeHold), and while `busy()`.
 * Call `idle()` when one of those two may have ended. `asking` says whether any request is out.
 * `quiet`, for open and close, drops no request: Studio saved the script, or a link could not be opened.
 * `left`: the person went to the start screen, so nothing from before may open there by itself. Not so on the page's own first one.
 * `inTime(work, ms)` ends as `work` does, or fails after `ms`. Everything a request fetches goes through it, or through
 * `limit` when several tries share one time, so a fetch that never answers ends its request as a failed one does.
 */
export function openScripts({ clock = globalThis, held = () => false } = {}) {
  // Plain calls: a browser's timers refuse to run on any other object.
  const { setTimeout: later, clearTimeout: cancel } = clock;
  let now = scriptState();
  let asked = 0; // the last place given out
  let past = 0; // the newest place whose turn has gone: something asked for there or later has opened
  let requests = []; // those that may still open, oldest first
  let waiters = [];
  let leftAt = null; // the empty state that came with leaving for the start screen

  /** Every waiting turn looks again. */
  function idle() {
    const go = waiters;
    waiters = [];
    for (const next of go) next();
  }

  function keep(which) {
    requests = requests.filter(which);
    idle();
  }

  /** A place in the order for something that may be asked for later: nothing waits for it. */
  const place = () => ++asked;

  /** `n`: a place taken before. The request is over at once when something newer has opened since. */
  function ask(n = place()) {
    const request = () => requests.at(-1) === request;
    request.n = n;
    request.out = () => requests.includes(request);
    request.done = () => { past = Math.max(past, n); keep((other) => other.n > n); };
    request.undo = () => keep((other) => other !== request);
    if (n > past) requests = [...requests, request].sort((a, b) => a.n - b.n);
    return request;
  }

  const mayOpen = (request, busy) => request() && !held() && !busy();
  async function turn(request, busy = () => false) {
    while (request.out() && !mayOpen(request, busy)) await new Promise((go) => { waiters.push(go); });
    return request.out();
  }

  function replace(next, { quiet = false, request = null } = {}) {
    cancel(now.settleTimer);
    now = next;
    if (request) request.done(); else if (!quiet) { past = asked; keep(() => false); }
    return now;
  }

  function close(how) {
    // The page's own first start screen is no leaving. Once left, Back again or a link that cannot open changes nothing.
    const left = now === leftAt || (!how?.quiet && (Boolean(now.text) || asked > 0));
    const empty = replace(scriptState(), how);
    if (left) leftAt = empty;
    return empty;
  }

  function limit(ms) {
    let timer;
    const over = new Promise((_, fail) => { timer = later(() => fail(new Error("No answer.")), ms); });
    return { race: (work) => Promise.race([work, over]), end: () => cancel(timer) };
  }

  function inTime(work, ms) {
    const { race, end } = limit(ms);
    return race(work).finally(end);
  }

  function settle(fn, ms) {
    const script = now;
    cancel(script.settleTimer);
    script.settleTimer = later(() => { if (script === now) fn(); }, ms);
  }

  return {
    get now() { return now; },
    open: (fields, how) => replace(scriptState(fields), how),
    close,
    get left() { return now === leftAt; },
    limit,
    inTime,
    current: (script) => script === now,
    place,
    ask,
    held,
    turn,
    idle,
    get asking() { return requests.length > 0; },
    settle,
    unsettle: () => { cancel(now.settleTimer); },
  };
}

/** How long a take OBS does not confirm keeps the open script. */
export const DOUBT_MS = 10 * 60_000;

/**
 * Whether a take keeps the open script on the prompter. `runs()`: a take is under way or may be (takeRuns in
 * src/obs.mjs); `sure()`: OBS says so now; `open()`: a script is open (the start screen has nothing to keep);
 * `reading()`: the page scrolls or follows the voice. While OBS says it records, the script stays. A take
 * OBS does not confirm (out of reach, no answer, never begun) keeps it for DOUBT_MS, and longer only while
 * the reader reads, so a script that waits always opens in the end. `asking()`: the link was just turned on or came back, and
 * OBS has not said yet whether it records; that ends by itself within seconds, whatever OBS does. Call `look()` at each change of the OBS
 * link; `free()` is called when the doubt has lasted that long.
 */
export function takeHold({ runs, sure, open, reading, free, asking = () => false, clock = globalThis }) {
  const { setTimeout: later, clearTimeout: cancel } = clock;
  let timer = 0;
  let over = false; // the doubt has lasted DOUBT_MS
  function look() {
    if (runs() && !sure()) {
      timer ||= later(() => { over = true; free(); }, DOUBT_MS);
    } else {
      cancel(timer);
      timer = 0;
      over = false;
    }
  }
  return { look, holds: () => open() && (asking() || (runs() && (sure() || reading() || !over))) };
}

/** For each old line, the index of the new line that stands in its place (-1 when there are no new lines).
 *  A line that is gone goes to the reworded line in the same spot, else to the nearest line still there. */
export function matchLines(before, after) {
  if (!after.length) return before.map(() => -1);
  const to = before.map(() => -1);
  let start = 0;
  let endA = before.length;
  let endB = after.length;
  while (start < endA && start < endB && before[start] === after[start]) { to[start] = start; start++; }
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) to[--endA] = --endB;
  const rows = endA - start;
  const cols = endB - start;
  if (rows && cols && rows * cols <= 4e6) { // the longest run of lines both have, in order
    const width = cols + 1;
    const best = new Uint32Array((rows + 1) * width);
    for (let a = rows - 1; a >= 0; a--) {
      for (let b = cols - 1; b >= 0; b--) {
        best[a * width + b] = before[start + a] === after[start + b]
          ? best[(a + 1) * width + b + 1] + 1
          : Math.max(best[(a + 1) * width + b], best[a * width + b + 1]);
      }
    }
    for (let a = 0, b = 0; a < rows && b < cols;) {
      if (before[start + a] === after[start + b]) to[start + a++] = start + b++;
      else if (best[(a + 1) * width + b] >= best[a * width + b + 1]) a++;
      else b++;
    }
  }
  for (let k = 0; k < before.length;) {
    if (to[k] >= 0) { k++; continue; }
    let next = k;
    while (next < before.length && to[next] < 0) next++;
    const low = k ? to[k - 1] : -1;
    const high = next < before.length ? to[next] : after.length;
    const reworded = high - low === next - k + 1;
    const first = k;
    for (; k < next; k++) {
      if (reworded) to[k] = low + 1 + k - first;
      else if (low < 0 && high === after.length) to[k] = Math.min(k, after.length - 1);
      else if (high < after.length && (low < 0 || next - k <= k - first + 1)) to[k] = high;
      else to[k] = low;
    }
  }
  return to;
}

// Both sources return null for a missing role. Never substitute script.md for an empty prompter.
export function videoScript(read) {
  return read("prompter").then((text) => text ?? read("script"));
}

/**
 * Follows the video Studio has. One rule: what a person opens or picks here wins. Only that gets a turn
 * (openScripts). Studio's own messages get none, as they can come late or out of order and do not say which pick
 * they answer: they only name the video to show when nothing opened by hand is on screen or on its way.
 * `busy()`: the page scrolls, or a take keeps the script. `open(text, id, request)`: with a request for a pick.
 * `opens(text)`: whether a script can open at all; one that cannot counts as no script.
 */
export function linkStudio(suite, client, scripts, busy, open, opens = () => true) {
  let target = ""; // the Studio video to show; "" after Back to the start screen
  let told = ""; // the video Studio last said it has, or was last picked here
  let heard = ""; // the video Studio itself last said it has
  let taken = ""; // the told video that was dealt with: shown, or a script opened by hand came instead
  let due = false; // the target, or its newest text, is not on screen yet
  let pick; // the place of the newest pick in the menu here
  let chosen = null; // the request of a pick that was saved, and its video (`id`)
  let seen = null; // the last script state looked at, so Continue and a reload are followed too
  let shows = 0; // counts the tries to show the target, so an older read that ends late changes nothing
  let reading = false;

  const limits = new Map(); // the time each video has left to answer: a newer event does not give it more

  async function read(id) {
    if (!limits.has(id)) limits.set(id, scripts.limit(ANSWER_MS));
    const limit = limits.get(id);
    limit.out = (limit.out ?? 0) + 1;
    const forget = () => { if (limits.get(id) === limit) limits.delete(id); };
    let ended = false;
    const work = videoScript(async (role) => (await client.readRole(id, role))?.text)
      .then((text) => { limit.answered = true; return text; })
      .finally(() => {
        ended = true;
        if (--limit.out) return; // a read still out keeps the clock
        limit.end();
        if (limit.answered || !limit.over) forget();
      });
    try {
      const text = await limit.race(work);
      return text && opens(text) ? text : null;
    } catch {
      // Out of time: news of the video, or a late answer, lets it try again.
      if (!ended) { if (limit.answered) forget(); else limit.over = true; }
      return null; // safe to drop: no answer counts as no script, and a reconnect tries again
    }
  }

  /** News of this video, or of Studio itself: one that did not answer in time may try again. */
  function again(id) {
    for (const [video, { over }] of limits) if (over && (!id || video === id)) limits.delete(video);
  }

  const ready = (turn) => !busy() && (turn ? turn() : !scripts.asking);

  /** Another script came on screen without this link: what Studio sent for the one before is gone. */
  function follow() {
    if (scripts.now === seen) return;
    const before = seen;
    seen = scripts.now;
    if (chosen?.out()) return;
    if (!seen.text && !before?.text && !scripts.left) return;
    due = Boolean(seen.studioId); // a link can hold an older text than Studio
    if (due && told !== taken) return; // Studio has switched since: that video comes next
    target = seen.studioId;
    taken = told;
  }

  /** Shows the target once it may. Else `due` stays, and idle() tries again. */
  async function show() {
    const mine = ++shows;
    reading = false;
    follow();
    const turn = chosen?.out() ? chosen : null;
    const over = scripts.now;
    if (!turn && over.text && !over.studioId) { due = false; taken = told; } // opened by hand: it stays
    if (!due || !ready(turn)) return;
    reading = true;
    const news = told;
    let id = turn ? turn.id : target;
    let text = id && await read(id);
    // A pick that can open makes way for the video Studio has switched to since. Nothing to open without a pick:
    // the script on screen stays, and may have been saved.
    const other = turn ? text && target : !text && over.studioId;
    if (other && other !== id) {
      const its = await read(other);
      if (its) [id, text] = [other, its];
    }
    if (mine !== shows) return;
    reading = false;
    if (over !== scripts.now || !ready(turn)) { show(); return; }
    if (!text && turn) { turn.undo(); show(); return; } // what was asked for before it may open
    due = false;
    taken = news;
    if (!text) return;
    if (over.studioId === id && over.text === text) { turn?.done(); return; }
    const opened = open(text, id, turn ?? undefined);
    seen = scripts.now;
    turn?.undo(); // should opening go wrong: no request may stay
    opened?.catch?.(() => {}); // safe to drop: the script on screen stays, and the next save or switch tries again
  }

  /** Call when the reader may have become free, or a request has ended. */
  function idle() {
    follow();
    if (due && !reading) show();
  }

  /** Studio is found to have this video, after a lost connection or a refused pick. That alone is no switch. */
  function find(id) {
    follow();
    again();
    // After Back only a video that is new to Studio opens, not the one it had before a pick here it never heard of.
    if (id && id !== told && !(scripts.left && id === heard)) target = id;
    if (id) told = heard = id;
    due = true;
    show();
  }

  /** Studio has this video now. */
  function aim(id) {
    if (!id) return;
    follow();
    again(id);
    target = told = id;
    taken = "";
    due = true;
    show();
  }

  // Only the first ready is a startup request. After a lost connection, saves may have been missed.
  let started = false;
  let batch = null; // the list the menu just read, while it passes on the events that came with it
  suite.addEventListener("techies:helperready", ({ detail }) => {
    batch = detail;
    // Suite sends ready inside the list refresh, then sends the whole batch when its await resumes.
    // Queue the cleanup behind that continuation. The next poll can succeed without another ready.
    queueMicrotask(() => queueMicrotask(() => {
      if (batch === detail) batch = null;
    }));
    if (started && !detail.reconnected) return;
    const id = detail.activeId || "";
    if (!started && !detail.reconnected) {
      follow();
      told = taken = heard = id; // nobody chose it just now
      if (!target && !scripts.now.text && !scripts.left) target = id;
    }
    started = true;
    find(id);
  });

  // Take the place before the menu saves the pick, even when it answers immediately offline.
  suite.shadowRoot?.querySelector(".video-select")?.addEventListener("change", () => { pick = scripts.place(); }, true);
  // The menu answers for its newest pick only, and never for one from before a restart.
  suite.addEventListener("techies:videoselect", ({ detail }) => {
    const request = scripts.ask(pick);
    if (!detail.id) { request.undo(); return; }
    chosen?.undo();
    chosen = Object.assign(request, { id: detail.id });
    aim(detail.id);
  });
  suite.addEventListener("techies:videorefused", ({ detail }) => find(detail.restoredId));
  suite.addEventListener("techies:helperevent", ({ detail: event }) => {
    const id = event.videoId;
    if (event.type === "active-changed") {
      // The list is newer than the switches that came with it. Only the video it names matters, and after a
      // lost connection these can be old ones.
      if (!id || (batch && id !== batch.activeId)) return;
      if (batch?.reconnected) { find(id); return; }
      heard = id;
      aim(id);
      return;
    }
    follow();
    if (event.type === "file-changed" && id && [target, chosen?.id, scripts.now.studioId].includes(id) &&
        (event.role === "prompter" || (!event.role && /(^|[\\/])prompter\.md$/.test(event.relPath)))) {
      again(id);
      due = true;
      show();
    }
  });

  return { idle() { scripts.idle(); idle(); } };
}
