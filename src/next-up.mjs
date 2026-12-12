// What happens next, for the Text only reading choice (TOOLS-491). Text only hides the lines that
// are not spoken: camera cues, link lines and reminders. Their switches still happen by themselves
// at the next spoken line, and a quiet strip beside the text lists them: the one that just happened
// and the next few, each with a kind word (Camera, Page, You) and its words. A page that could not
// go on the main screen says Missed there, with a button that opens it by hand.
// scripts/build.mjs inlines this file into the page after src/core.mjs and src/camframe.mjs and drops
// the import lines below, so import only from those and use only `export function`/`export const` forms.
import { spotRest } from "./core.mjs";
import { cueRest, cueWords } from "./camframe.mjs";

/** How many switches still to come the strip lists after the one that just happened. */
export const NEXT_UP = 3;

/** The kind word each switch shows in the strip. */
export const SWITCH_KINDS = { camera: "Camera", page: "Page", you: "You" };

/**
 * The switches a hidden line makes, in reading order: a link (`link`, number `l` in section `s`)
 * puts its page on the main screen; a camera cue moves the camera, and any other words on its line
 * ("Share screen.") are for the reader's own hands (You), as is a reminder. `key` ("s:l") names a
 * page the way the main screen's link does (see linkAt).
 */
export function switchesOf(item, s, l = -1) {
  if (item.type === "link") return [{ kind: "page", text: item.label, s, l, key: `${s}:${l}` }];
  // A [Your words: …] reminder is never hidden, so it is not in the strip.
  if (item.type !== "note" || item.own) return [];
  // A spotlight happens by itself on the main screen, so only the reminder's other words are for the reader.
  const text = item.spot ? spotRest(item.text) : item.text;
  if (!item.cue) return text ? [{ kind: "you", text }] : [];
  const rest = cueRest(text);
  return [{ kind: "camera", text: cueWords(item.cue), cue: item.cue }, ...(rest ? [{ kind: "you", text: rest }] : [])];
}

/**
 * The strip's rows: the switch that last reached the reading line (`passed` of `switches` have) as
 * `done`, then the next NEXT_UP as `next`. A page that could not go on the main screen (its `key` is
 * `missedKey`, the page that belongs there now) shows `missed` instead, also when a later camera
 * cue or reminder is the one that just happened; then it comes first. Each row is its switch with
 * `at` (its number) and `state`.
 */
export function nextUpRows(switches, passed, missedKey = "") {
  const rows = [];
  const missedAt = missedKey ? switches.findLastIndex((sw, i) => i < passed && sw.key === missedKey) : -1;
  if (missedAt >= 0 && missedAt < passed - 1) rows.push({ ...switches[missedAt], at: missedAt, state: "missed" });
  if (passed > 0) rows.push({ ...switches[passed - 1], at: passed - 1, state: passed - 1 === missedAt ? "missed" : "done" });
  for (let i = passed; i < Math.min(switches.length, passed + NEXT_UP); i++) rows.push({ ...switches[i], at: i, state: "next" });
  return rows;
}

/** How long the pages' own windows stay open while they all load at once, for a usual script (up to 3 pages). */
export const PREOPEN_MS = 3000;
/** The longest the pages' own windows stay open, however many pages load together. */
export const PREOPEN_MAX_MS = 10000;

/** How long the windows of `n` pages loading at the same time stay open: a quarter second more for each page past three. */
export function prepWait(n) {
  return Math.min(PREOPEN_MAX_MS, PREOPEN_MS + 250 * Math.max(0, n - 3));
}

/**
 * The words for a run that opens `of` pages: while it runs, when some did not open, and when all are
 * open. One page reads as "the page". The status line adds the full stop; the main screen's own line
 * says only how many failed.
 */
export function prepWords(of, failed, running) {
  const pages = (n) => `${n} ${n === 1 ? "page" : "pages"}`;
  if (running) return `Opening ${pages(of)}…`;
  if (failed) return of === 1 ? "The page did not open" : `${failed} of ${pages(of)} did not open`;
  return of === 1 ? "The page is open" : `All ${of} open`;
}

/**
 * Before recording: every page the script opens, once each, in reading order. `toUrl` turns a link's
 * address into the one the main screen really loads (a YouTube link plays in the page's own player
 * view), so two links to one page are one row. Each is `{ label, url, where, count, s, l }`: the first
 * link's label and place, `where` its site and path for the eye, `count` how often the script shows it.
 */
export function pagesToOpen(sections, toUrl = (url) => url) {
  const pages = new Map();
  sections.forEach((section, s) => section.links.forEach((link, l) => {
    const url = toUrl(link.url);
    const page = pages.get(url);
    if (page) { page.count++; return; }
    let where = link.url;
    try {
      const u = new URL(link.url);
      where = u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, ""));
    } catch { /* shown as written */ }
    pages.set(url, { label: link.label, url, where, count: 1, s, l });
  }));
  return [...pages.values()];
}
