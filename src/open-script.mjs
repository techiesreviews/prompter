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
 * Call `idle()` when one of those two may have ended. While `request.unsure` is true it keeps its place but holds nothing up:
 * nobody may ever say how it ends. `asking` says whether any other request is out.
 * `quiet`, for open and close, drops no request: Studio saved the script, or a link could not be opened.
 */
export function openScripts({ clock = globalThis, held = () => false } = {}) {
  // Plain calls: a browser's timers refuse to run on any other object.
  const { setTimeout: later, clearTimeout: cancel } = clock;
  let now = scriptState();
  let asked = 0; // counts the requests
  let requests = []; // those that may still open, oldest first
  let waiters = [];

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

  function ask() {
    const n = ++asked;
    const request = () => requests.findLast((other) => !other.unsure) === request;
    request.unsure = false;
    request.n = n;
    request.out = () => requests.includes(request);
    request.done = () => keep((other) => other.n > n);
    request.undo = () => keep((other) => other !== request);
    requests.push(request);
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
    if (request) request.done(); else if (!quiet) keep(() => false);
    return now;
  }

  function settle(fn, ms) {
    const script = now;
    cancel(script.settleTimer);
    script.settleTimer = later(() => { if (script === now) fn(); }, ms);
  }

  return {
    get now() { return now; },
    open: (fields, how) => replace(scriptState(fields), how),
    close: (how) => replace(scriptState(), how),
    current: (script) => script === now,
    ask,
    held,
    turn,
    idle,
    get asking() { return requests.some((request) => !request.unsure); },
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
 * Follows the video chosen in Studio. A video the person chooses is a request like a file or a link. What Studio
 * sends by itself (a save, the video it has active at the start or finds after a lost connection) asks for nothing:
 * it waits until every request has ended, and opens only when the script it was for is still there.
 * One rule for messages that come late or out of order: the reader follows the video Studio has now, and only a new
 * choice gets a turn. A video picked in the menu here has its turn from the click, and only the menu's answer uses it.
 * Until then it holds nothing up, as the menu does not always answer. What Studio says about a video already picked or
 * found here (`known`) is no new choice, however late it comes.
 * `busy()`: the page scrolls, or a take keeps the script. `open(text, id, request)`: with no request for a save.
 */
export function linkStudio(suite, client, scripts, busy, open) {
  let active = ""; // the Studio video followed here
  let told = ""; // the video Studio last said it has, which may be another than the one opened by hand here
  let pending = null; // what Studio sent by itself while it could not open: { id, over: the script open then }
  let reading = null; // what Studio sent by itself and is being read now: { id, turn: its number in loads }
  let loads = 0; // counts what Studio sent by itself, so an older read that ends late changes nothing
  let seen = null; // the last script state looked at, so Continue and a reload are followed too
  let choices = []; // the videos chosen that may still open, oldest first: { id, request, here: picked on this page }
  let known = []; // the videos picked here, or found by the menu, that Studio may still tell of: { id, again: told once }
  let saving = null; // the newest pick, until the menu answers: { id, request, told: Studio has said that it has it }

  const read = (id) => videoScript(async (role) => (await client.readRole(id, role))?.text);
  const shown = (id, text) => scripts.now.studioId === id && scripts.now.text === text;
  const fits = (id, over) => scripts.now === over || scripts.now.studioId === id || (!scripts.now.text && !over.text);
  const waiting = () => choices.findLast((choice) => choice.request.out());

  function follow() {
    if (scripts.now === seen) return;
    seen = scripts.now;
    if (seen.studioId && !waiting()) active = seen.studioId;
  }

  /** A chosen video that still waits makes way for the one Studio has now, on the same turn. */
  function aim(choice, id) {
    if (choice.id === id) return;
    Object.assign(choice, { id, here: false });
    loads++; // what it was reading is for the other video
  }

  /** `turn`: the request of a pick made on this page. A choice made in Studio asks for a new one. */
  async function choose(id, turn = null) {
    const request = turn ?? scripts.ask();
    if (!id) { request.undo(); idle(); return; }
    active = id;
    const newer = waiting();
    if (newer?.request.n > request.n) { aim(newer, id); request.undo(); return; }
    const choice = { id, request, here: Boolean(turn) };
    choices.push(choice);
    let there = false;
    try {
      // Read once it may open, and again when it had to wait or was saved meanwhile: always the newest text.
      while (await scripts.turn(request, busy)) {
        const from = loads;
        const text = await read(choice.id);
        if (from === loads && !text) break;
        if (!request() || busy() || from !== loads) continue;
        there = shown(choice.id, text);
        if (there) request.done(); else await open(text, choice.id, request);
        break;
      }
    } catch {
      // The local helper may have gone away. Keep the current script.
    }
    choices = choices.filter((other) => other !== choice);
    if (there) {
      // Already on screen, so no new script says that it is the one followed now: nothing sent for another opens.
      active = choice.id;
      loads++;
      reading = null;
      if (pending?.id !== choice.id) pending = null;
    } else if (active === choice.id) active = waiting()?.id ?? active;
    request.undo(); // it opened nothing: what was asked for before it may
    idle();
  }

  async function load(id) {
    if (!id) return;
    const mine = ++loads;
    const over = scripts.now;
    if (busy() || scripts.asking) { pending = { id, over }; return; }
    pending = null;
    reading = { id, turn: mine };
    try {
      const text = await read(id).catch(() => null); // no answer is as good as no script
      if (mine !== loads || !fits(id, over)) return;
      if (!text) {
        // Nothing there. The script on screen may have been saved before this one, and this one took its place.
        if (scripts.now.studioId && scripts.now.studioId !== id) load(scripts.now.studioId);
        return;
      }
      if (busy() || scripts.asking) { pending = { id, over }; return; }
      if (!shown(id, text)) await open(text, id);
    } catch {
      // It could not be opened. Keep the current script.
    } finally {
      if (reading?.turn === mine) reading = null;
    }
  }

  /** Call when the reader may have become free, or a request has ended: opens what Studio sent meanwhile. */
  function idle() {
    if (!pending || busy() || scripts.asking) return;
    const { id, over } = pending;
    pending = null;
    if (fits(id, over)) load(id);
  }

  /** The video Studio has, which is no new choice: a file keeps its turn, and a script opened by hand stays. */
  function followSaved(id) {
    if (!id) { idle(); return; }
    follow(); // look at the script on screen first, so it does not count as newer than this video later
    told = id;
    const choice = waiting();
    if (choice) aim(choice, active = id);
    else if (scripts.now.studioId || !scripts.now.text) load(active = id);
    else idle();
  }

  /** The menu looked up which video Studio has. Studio may still tell of the switch itself. */
  function found(id) {
    if (id !== told && !known.some((one) => one.id === id)) known.push({ id });
    followSaved(id);
  }

  /** The newest pick is over: its turn goes to what was asked for before it. */
  function drop() {
    const pick = saving;
    saving = null;
    pick?.request.undo();
  }

  /** Studio tells of a switch: whether it is to a video picked or found here, oldest first. */
  function recognise(id) {
    const at = known.findIndex((one) => one.id === id);
    const one = known[at];
    // It may be an earlier switch to the same video. So the entry stays for one more, until Studio tells of a later
    // pick or makes a choice of its own.
    known = known.filter((other, i) => !(other.again && (!one || i <= at)));
    if (one) one.again = true;
    return one;
  }

  // A pick made here that waits for a take stays, whatever the menu finds after a restart in that take, except the
  // pick made after it.
  const stays = (id) => batch?.reconnected && busy() && waiting()?.here && saving?.id !== id;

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
    if (detail.reconnected) {
      // The menu discards replies from the previous helper. A pick that Studio told of and still has needs none.
      if (saving?.told && saving.id === detail.activeId) finish(detail.activeId);
    }
    follow();
    // It may have been saved while this page was closed or cut off. A change waiting for the take to end stays.
    // The video followed is another than the one on screen when it could not be read before.
    if (detail.reconnected && detail.activeId && detail.activeId !== told && !stays(detail.activeId)) found(detail.activeId);
    else if (scripts.now.studioId) load(pending?.id ?? active);
    else if (!started && !scripts.now.text && !active) load(active = detail.activeId);
    told = detail.activeId || told;
    started = true;
  });
  // Capture the change before the menu saves it, even when it answers immediately offline.
  function reserve(id) {
    batch = null;
    drop();
    saving = { id, request: scripts.ask(), told: false };
    saving.request.unsure = true;
    known.push(saving);
    follow();
  }
  const picker = suite.shadowRoot?.querySelector(".video-select");
  picker?.addEventListener("change", () => reserve(picker.value), true);

  /** The newest pick stands: it opens on its own turn. */
  function finish(id) {
    if (!saving || saving.id !== id) return;
    const { request } = saving;
    saving = null;
    told = id;
    request.unsure = false;
    if (request.out()) choose(id, request); else followSaved(id);
  }
  suite.addEventListener("techies:videoselect", ({ detail }) => {
    if (!picker) reserve(detail.id);
    if (saving) finish(detail.id); else followSaved(detail.id); // its turn went back when Studio told of another video
  });
  suite.addEventListener("techies:videorefused", ({ detail }) => {
    if (!saving || saving.id !== detail.id) return;
    drop();
    found(detail.restoredId);
  });

  function switched(id, numbered) {
    // What the menu says after a restart is not Studio telling it.
    const pick = !numbered && batch?.reconnected ? null : recognise(id);
    // The list is newer than the switches that came with it. Only the video it names matters.
    const old = batch && id !== batch.activeId;
    const other = saving?.told && saving.id !== id;
    if (pick && pick === saving) saving.told = true;
    if (other || (old && saving?.told)) drop(); // Studio has gone on to another video
    if (old || stays(id)) return;
    if (!numbered && saving && saving.id !== id) { // Studio numbers its switches. The menu looked this one up after a failed save.
      drop();
      found(id);
      return;
    }
    told = id;
    if (id === active) return;
    if (pick || batch?.reconnected) followSaved(id);
    else if (scripts.now.studioId || !scripts.now.text || waiting()) choose(id);
  }
  suite.addEventListener("techies:helperevent", ({ detail: event }) => {
    const id = event.videoId;
    follow();
    if (event.type === "active-changed") switched(id, event.seq !== undefined);
    else if (scripts.now.text && !scripts.now.studioId) return;
    else if (event.type === "file-changed" && id && (id === active || id === scripts.now.studioId) &&
        (event.role === "prompter" || (!event.role && /(^|[\\/])prompter\.md$/.test(event.relPath)))) {
      // The script on screen saved, while another video found by Studio waits or is being read: that one goes first.
      const next = pending?.id ?? reading?.id ?? id;
      if (next === id || id === active) load(id);
    }
  });

  return { idle() { scripts.idle(); idle(); } };
}
