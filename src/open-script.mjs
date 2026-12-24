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

/**
 * The page's one open script. `clock` ({ setTimeout, clearTimeout }) is the browser's, or a stand-in in tests.
 * Read: `now`, the open script's state (an empty one on the start screen). Do: `open({ text, saved,
 * sections })` replaces it with a fresh state and returns that; `close()` replaces it with an empty one (the
 * start screen); `current(state)` says whether a state is still the open one, so a late answer for a script
 * that has gone (its link packed, say) changes nothing; `ask()`, called before a script is fetched (a link
 * unpacked, a file read, a video chosen), returns a check that says whether that request is still the newest: false once
 * another request, another script or the start screen came after it, so only the newest request ever opens;
 * its `undo()` gives the turn back to the request before it, when this one opens nothing;
 * `mark()` returns the same check for something the person did not ask for (Studio saved, say): it cancels no
 * request, nor does a script opened with `quiet`;
 * `settle(fn, ms)` runs `fn` after `ms` unless a newer settle, `unsettle()` or another script comes first.
 * `held()` says whether the open script must stay (a take, see takeHold): a script that comes then asks for
 * its `turn()`, which waits until `idle()` finds nothing held and says whether it is still the one wanted.
 * `waiting` says whether such a script waits.
 */
export function openScripts({ clock = globalThis, held = () => false } = {}) {
  // Plain calls: a browser's timers refuse to run on any other object.
  const { setTimeout: later, clearTimeout: cancel } = clock;
  let now = scriptState();
  let asked = 0; // counts requests to open and every open or close, so an older request knows it was overtaken

  function ask() {
    const n = ++asked;
    const newest = () => n === asked;
    newest.undo = () => { if (newest()) asked--; };
    return newest;
  }

  function mark() {
    const n = asked;
    return () => n === asked;
  }

  let wanted = () => false; // whether the script that waits last is still the newest asked for
  let waiters = [];
  async function turn() {
    const newest = ask();
    wanted = newest;
    while (newest() && held()) await new Promise((go) => { waiters.push(go); });
    return newest();
  }

  /** Call when the open script may have become free to go: the script that waits opens. */
  function idle() {
    if (held()) return;
    const go = waiters;
    waiters = [];
    for (const next of go) next();
  }

  function replace(next, quiet = false) {
    if (!quiet) asked++;
    cancel(now.settleTimer);
    now = next;
    return now;
  }

  function settle(fn, ms) {
    const script = now;
    cancel(script.settleTimer);
    script.settleTimer = later(() => { if (script === now) fn(); }, ms);
  }

  return {
    get now() { return now; },
    open: (fields, { quiet = false } = {}) => replace(scriptState(fields), quiet),
    close: () => replace(scriptState()),
    current: (script) => script === now,
    ask,
    mark,
    held,
    turn,
    idle,
    get waiting() { return wanted(); },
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
 * the reader reads, so a script that waits always opens in the end. `asking()`: the link was just turned on and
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

export function linkStudio(suite, client, scripts, busy, open) {
  let active = ""; // the Studio video followed here
  let pending = null; // a change that came while the reader was busy: { id, over: the script open then, newest }
  let loads = 0; // counts the reads here, so an older one that ends late changes nothing
  let seen = null; // the last script state looked at, so Continue and a reload are followed too

  function follow() {
    if (scripts.now === seen) return;
    seen = scripts.now;
    if (seen.studioId) active = seen.studioId;
  }

  // A video the person chose cancels what was asked for before it; what Studio sends by itself cancels nothing.
  const choose = (id) => load(id, scripts.ask());
  async function load(id, newest = scripts.mark()) {
    if (!id) return;
    if (busy()) { pending = { id, over: scripts.now, newest }; return; }
    pending = null;
    active = id;
    const mine = ++loads;
    try {
      const text = await videoScript(async (role) => (await client.readRole(id, role))?.text);
      if (!text || mine !== loads || !newest()) return;
      if (busy()) { pending ??= { id, over: scripts.now, newest }; return; }
      if (scripts.now.studioId === id && scripts.now.text === text) return;
      await open(text, id);
    } catch {
      // The local helper may have gone away. Keep the current script.
    }
  }

  // The switcher repeats ready before every batch of changes. Only the first is a startup request, and one
  // after a lost connection (`reconnected`) means saves may have been missed.
  let started = false;
  let found = null; // the video Studio had active after a lost connection: told next as chosen, but nobody chose it just now
  suite.addEventListener("techies:helperready", ({ detail }) => {
    if (started && !detail.reconnected) return;
    if (detail.reconnected) {
      found = detail.activeId;
      queueMicrotask(() => { found = null; });
    }
    follow();
    // It may have been saved while this page was closed or cut off. A change waiting for the take to end stays.
    if (scripts.now.studioId) load(pending?.id ?? scripts.now.studioId);
    else if (!started && !scripts.now.text && !active) load(detail.activeId);
    started = true;
  });
  suite.addEventListener("techies:videoselect", ({ detail }) => { follow(); choose(detail.id); });
  suite.addEventListener("techies:helperevent", ({ detail: event }) => {
    if (scripts.now.text && !scripts.now.studioId) return;
    follow();
    const wanted = pending?.id ?? active;
    if (event.type === "active-changed") {
      if (event.videoId === wanted) return; // the echo of what was chosen on this page
      if (event.videoId === found) load(found); else choose(event.videoId);
    } else if (event.type === "file-changed" && wanted && event.videoId === wanted &&
        (event.role === "prompter" || (!event.role && /(^|[\\/])prompter\.md$/.test(event.relPath)))) {
      load(wanted);
    }
  });

  return {
    /** Call when the reader may have become free: opens what Studio changed during the take. */
    idle() {
      if (!pending || busy()) return;
      const { id, over, newest } = pending;
      const { now } = scripts;
      if (scripts.waiting || (now === over && !newest())) return; // a script asked for by hand opens first, if it can
      pending = null;
      if (now === over || now.studioId === id || (!now.text && !over.text)) load(id);
    },
  };
}
