// Page logic. scripts/build.mjs inlines the modules in its INLINED list above this file inside one
// function, so their exports are in scope here without imports.

// The main-screen window shows a YouTube video full size via this same page.
if (location.hash.startsWith("#player=")) {
  const q = new URLSearchParams(location.hash.slice(1));
  const start = Number(q.get("start")) || 0;
  document.body.innerHTML = "";
  document.body.style.cssText = "margin:0;background:#000;overflow:hidden";
  document.querySelector("style").remove();
  const f = document.createElement("iframe");
  f.src = `https://www.youtube.com/embed/${encodeURIComponent(q.get("player"))}?start=${start}&rel=0`;
  f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  f.allowFullscreen = true;
  f.referrerPolicy = "strict-origin-when-cross-origin";
  f.style.cssText = "border:0;width:100vw;height:100vh;display:block";
  document.body.append(f);
  document.title = "Main screen · video";
  window.addEventListener("hashchange", () => location.reload());
  return;
}

// Inter and Roboto Mono (SIL Open Font License 1.1, fonts/OFL.txt) come from
// /fonts/ when the page is served. An offline copy opened from a file uses the
// system fonts, so it never asks for a file that is not there.
if (/^https?:$/.test(location.protocol)) {
  const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
  const face = (family, file, weight) =>
    `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url("/fonts/${file}") format("woff2");unicode-range:${LATIN}}`;
  const fonts = document.createElement("style");
  fonts.textContent = face("Inter", "inter-latin.woff2", "400 800") + face("Roboto Mono", "roboto-mono-latin.woff2", "400 500");
  document.head.append(fonts);
}

const $ = (sel) => document.querySelector(sel);
const root = document.documentElement;
const main = $(".script");
const statusEl = $(".status");
const clockBtn = $(".clock");
const clockTime = $(".clock-time");
const connectBtn = $("#screen-toggle"); // in the main screen's popover
const closeBtn = $("#screen-close"); // beside Connected in that popover, only without the helper
const screenBtn = $("#screen-btn"); // the bar's Main screen button: a dot when on, another colour once a page did not open
const openBtn = $(".open-btn");
const autoBtn = $(".auto");
const voiceBtn = $("#voice-btn"); // the bar's Follow my voice button
const voicePop = $("#voice-pop"); // asked once, the first time it is turned on
const alertEl = $(".note-row.alert");
const hintEl = $(".screen-hint");
const cutEl = $(".cut-note");
const pasteDialog = $(".paste-dialog");
const fileInput = $(".file-input");
const continueBtn = $(".continue");
const continueTitle = $(".continue-title");
const continueSaved = $(".continue-saved");
const saveNote = $(".save-note");
const widthSteps = document.querySelectorAll("[data-width-step]");
const layoutInputs = document.querySelectorAll('input[name="layout"]');
const showInputs = document.querySelectorAll('input[name="show"]');
const toastEl = $(".toast");
const toastText = $(".toast-text");
const obsDot = $(".obs-dot"); // the link to OBS, beside the record light: opens OBS's popover
const obsPop = $("#obs-pop");
const camframeBtn = $("#files-pop .camframe"); // in the files popover, under "Saves to" (TOOLS-541)
const camframeBarBtn = $("#camframe-btn"); // the bar's CamFrame button, after Follow my voice (TOOLS-552)
const obsBtn = $("#obs-pop .obs");
const obsAddr = $(".obs-addr"); // the OBS address row in OBS's popover: OBS on another computer or port (TOOLS-541)
const obsAddressBox = $("#obs-address");
const obsAddressHint = $("#obs-address-hint");
const obsPass = $(".obs-pass"); // the OBS password row in OBS's popover
const obsPassword = $(".obs-password");
const markRow = $(".obs-mark"); // the 0- mark's folder (TOOLS-500), in the files popover
const filesPop = $("#files-pop"); // where the takes are saved: the folder, the takes per scene, best-takes.md (TOOLS-499)
const filesList = $("#files");
const mdEl = $("#md");
const fpPath = $("#fp-path");
const folderInput = $("#folder-name");
const nameSrc = $("#name-src");
const nameReset = $("#name-reset");
const savesV = $("#saves-v"); // "Saves to" under the record light
const savesSrc = $("#saves-src");
const markInputs = document.querySelectorAll('input[name="best-mark"]');
const markFolderEl = $(".obs-mark-folder");
const markAddOn = $(".obs-mark-addon"); // "Add the OBS add-on …", only while OBS says the add-on does not run
const recWrap = $(".rec"); // the record light and the star, top centre; with OBS off only its dot (data-off) and Saves to under it; data-camframe while CamFrame is on
const recOn = () => !recWrap.hasAttribute("data-off");
// Whether the group takes room at the top: with OBS on, or without hover with OBS off while CamFrame is on. Without
// hover Saves to always shows under OBS's dot with OBS off, the way to CamFrame's switch, but it takes room only while
// CamFrame is on, so a reader who uses neither keeps the whole screen (TOOLS-541).
const noHover = matchMedia("(hover: none)");
const recRoom = () => recOn() || (recWrap.hasAttribute("data-camframe") && noHover.matches);
// Whether something shows at the top centre: the record light, or without hover Saves to with OBS off. The pill and
// the speech note keep clear of it whenever it shows, as they would print over it (only the reading line may go under it).
const recShown = () => recOn() || noHover.matches;
// With OBS off, CamFrame's row comes first in the files popover, as it is then what Saves to is opened for (TOOLS-541).
const placeCamframeRow = () => {
  const rows = $("#files-pop .camframe-rows");
  if (recOn()) filesPop.append(rows); else filesPop.prepend(rows);
};
placeCamframeRow(); // the page starts with OBS off
const recLight = $(".rec-light");
const recTag = $(".rec-tag");
const recTime = $(".rec-time");
const recStar = $(".rec-star");
const recRail = $(".rec-rail"); // the scene rail at the left edge
const scenesPage = $(".scenes-page"); // All scenes: every scene with its takes (TOOLS-498)
const scenesList = $(".scenes-list");
const pasteStatus = $(".paste-status"); // the same for the paste window, which is modal too
const WINDOW_NAME = "prompter-main-screen";
const SETTLE_MS = 700; // wait this long on a section before changing the main screen
const LAST_KEY = STORED.lastScript;
const LAST_SAVED_KEY = STORED.lastSaved; // the day the last script was saved (YYYY-MM-DD), "" when not known
const LINE = SETTINGS.line; // the reading line, as a share of the window height from the top
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

// Some viewers (for example a sandboxed file preview) refuse storage; never let that stop the page.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }, // false: not kept (full or blocked)
  del(k) { try { localStorage.removeItem(k); } catch { /* not available */ } },
};
// The settings (SETTINGS in src/settings.mjs): read and saved through their one table.
const prefs = settingsStore(store, { phone: window.innerWidth < 640 });
RETIRED.forEach((k) => store.del(k)); // a retired setting's old choice is not left behind on the device
// The recordings folder the browser was once allowed into for the 0- mark was kept in its own database, not in
// localStorage; the OBS add-on renames now (TOOLS-500, ADR 0011), so the database and its folder handle go too.
RETIRED_DATABASES.forEach((k) => { try { indexedDB.deleteDatabase(k); } catch { /* storage refused: nothing to delete */ } });

// The open script's own state (openScripts in src/open-script.mjs): its text and save date, sections, the
// section and link at the reading line, the voice's place, the cues. Made fresh on each open, so nothing
// from the script before carries over; the start screen holds an empty one.
const scripts = openScripts({ clock: window, held: () => hold.holds() });
let notKept = null; // the title of the last script opened when it could not be kept on this device ("" if none), else null
let preset = prefs.read("preset");
let mainWin = null;
// The browser helper (TOOLS-491 step 3, src/helper.mjs): when the small extension is installed in this
// browser, it keeps the main screen window, with a real tab per page that the Prompter brings to the
// front at its line, so a page opened once (the Playground) never loads again. Without it, nothing here
// changes: one window that loads each page in turn (mainWin above). It says it is here at load.
let helperScreen = false; // the helper's main screen window is open
let helperOpening = false; // Connect waits for the placement answer and the helper's window
let helperSeq = 0; // only the newest ask's answer changes what shows
const helper = helperLink({
  post: (m) => window.postMessage(m, "/"), // this tab only
  clock: window,
  onChange: () => setConnected(connectBtn.dataset.on), // the button's words follow the helper
  onScreen: () => helperGone(),
  onSites: () => askSites(),
});
// The spotlight's site question is up on the main screen (TOOLS-491 step 5): its page waits until it is answered.
let spotAsking = false;
const SITES_WAIT_MS = 60_000; // how long the script waits for its answer (askSites)
let sitesHeld = false; // a page came while the question was up
let sitesTimer = 0;
let sitesRelease = null; // ends the question that is up (askSites' release)
let sitesOff = false; // this take already took the question off the main screen (takeSites)
window.addEventListener("message", (e) => { if (e.source === window && e.origin === location.origin) helper.receive(e.data); });
helper.hello();
let hintShown = false;
let hintTimer = 0;
let clockStart = 0;
let autoOn = false; // auto-scroll is on: what Play shows, also while the scrolling waits for the Producer's cue box
let speed = prefs.read("speed");
let lastFrame = 0;
let autoFrame = 0; // the next animation frame of the scrolling, 0 while it does not run
let voiceOn = false;
let voiceLocal = false; // this browser recognises speech on this device (no network needed)
let voiceAsking = null; // the question whether it can, while it is asked
let resumeAuto = false;
// False until the person first does something on the page after it loads: until then a scroll
// (the browser putting a reloaded page back where it was, maybe after the first look) only moves
// the starting point and sends nothing. Only a page load resets it, so a script opened later
// (by the agent, say, while auto-scroll runs) sends its cues as usual.
let cueArmed = false;
// CamFrame link (camframeLink in src/camframe.mjs): off unless turned on in the files popover (under "Saves to"); the page only draws it.
const camframe = camframeLink({ fetch, clock: window, visible: () => document.visibilityState === "visible", changed: () => drawCamframe() });
// The OBS link (obsLink in src/obs.mjs): off unless turned on in its popover. The record light starts and
// stops a take in OBS, named after the scene at the reading line. The password and the OBS address stay on
// this device; an empty or unusable address is OBS on this computer (127.0.0.1:4455).
const obsHere = () => obsAddress(store.get(STORED.obsAddress)) || obsAddress("");
// Chrome's local network permission for OBS's address: "denied" once the person (or a policy) said no, else ""
// (watchObsAccess). OBS not found while it is denied reads as the browser blocking it.
let obsAccessNow = "";
let studio = null; // Studio's link (linkStudio), made at the end of this file
const obs = obsLink({ url: obsHere().url, clock: window, changed: () => { drawRecord(); sayTake(); if (prepRun && takeRuns(obs)) endPrep(); takeSites(); hold.look(); scriptFree(); }, began: (name) => countTake(name), ended: (name, recorded) => takeEnded(name, recorded) });
// A take keeps the script on the prompter (takeHold in src/open-script.mjs): a script that comes meanwhile waits.
const hold = takeHold({
  runs: () => takeRuns(obs),
  sure: () => obs.state === "on" && obs.recording && !obs.stopping,
  open: () => !isEmpty(),
  reading: () => autoOn || voiceOn,
  asking: () => obs.asking,
  free: () => scriptFree(),
  clock: window,
});
/** A file, link or folder that opens nothing: what was asked for before it may open after all. */
function gaveUp(request) {
  request.undo();
  scriptFree();
}
/** The open script may be free to go: what waited for that opens (a file, a link, Studio's change). */
function scriptFree() {
  if (studio) studio.idle(); else scripts.idle(); // Studio's looks at every waiting script first
}
// A take started here (its name in OBS) → { say, take, video, base, counted }, for its name while it records.
const takeOf = new Map();
let picked = {}; // the take picked on the rail, by scene folder; a new take or a new script clears it
let recTimer = 0; // the timer's tick while OBS records
let obsTold = ""; // the OBS link's state last read out ("on", or a trouble), so "connected" is read out once after each
let obsJustSaid = ""; // that read-out, while still in the same moment: a take ending then is read out with it, never over it
// The line under the Camera cues list: the words last read out, and the read-out still due.
const layoutsSay = { said: "", timer: 0 };

const isEmpty = () => root.dataset.view === "empty";
const plainAddress = () => location.pathname + location.search;

/**
 * Show a script. `fromLink` keeps the current address (a #s= link, #demo or
 * an embedded copy); otherwise the address gets the script's #s= link, as a
 * new history entry when it replaces the start screen (so Back returns there).
 * `remember` keeps it as this browser's last script, with the day it was saved (`saved`, YYYY-MM-DD: from the
 * link, the file or the agent; null when not known) for the start screen. `preset` goes with the script.
 * During a take the script waits for its end, unless the person put it in `byHand`; a newer one takes its
 * place. `request`: what scripts.ask() gave before the script was fetched. While a newer one is still being
 * fetched this one waits, and opens when that one opens nothing. `quiet`: Studio saved it, nobody asked for it.
 * Returns false if empty.
 */
async function openScript(text, { fromLink = false, remember = true, label = "", saved = null, name = "", studioId = "", preset: itsPreset, byHand = false, quiet = false, request = null } = {}) {
  const parsed = parse(text);
  if (!parsed.length) return false;
  if (!byHand && !quiet) {
    request ??= scripts.ask();
    if (scripts.held() && request.out()) setStatus(obs.asking && !takeRuns(obs) ? "The new script opens once OBS has said that it does not record." : "The new script opens when the take has ended.");
    if ((scripts.held() || !request()) && !(await scripts.turn(request))) return true;
  }
  if (itsPreset !== undefined) preset = prefs.save("preset", itsPreset);
  if (voiceOn) stopVoice();
  // Opened from the start screen, or over a script whose link (and its new history entry) is still being packed.
  const fromStart = isEmpty() || scripts.now.pushOwed;
  // The same script opened again with no file name (the agent's fixed version, a paste, also from the start
  // screen or after another script): it keeps the name it had, so its takes' folder and its takes stay. Known
  // from the script open now, the name kept with its takes, or the last script this browser kept. A file name
  // that names no video (prompter.md, videoName) counts as none, so it never replaces the title its agent gave.
  const video = videoKey(parsed.map((s) => s.title));
  const given = videoName(name);
  const lastText = given ? "" : store.get(LAST_KEY);
  const before = studioId && !isEmpty() && scripts.now.studioId === studioId ? scripts.now : null; // Studio saved this script again
  const known = given ? "" : before?.name || (!isEmpty() && video === videoHere() && scripts.now.name) || nameOf(takesBook(), video)
    || (lastText && videoKey(parse(lastText).map((s) => s.title)) === video ? store.get(STORED.lastName) || "" : "");
  dropPrep();
  dropSpot();
  // Saved again, the page on the main screen stays as it is.
  const onScreen = before && { shownUrl: before.shownUrl, ownShown: before.ownShown, ownUrl: before.ownUrl };
  const script = scripts.open({ text, studioId, saved: savedDate(saved), sections: parsed, name: given || videoName(known), ...onScreen }, { quiet, request });
  showRetakes();
  drawScreen(); // the Main screen popover lists this script's pages
  if (remember) {
    // The date goes first, so Continue never shows one script with another's date: not kept, Continue stays with
    // the script and date it had; kept but its date not, Continue shows no date.
    const oldDate = store.get(LAST_SAVED_KEY);
    const oldName = store.get(STORED.lastName);
    const oldStudio = store.get(STORED.lastStudio);
    store.del(LAST_SAVED_KEY);
    store.del(STORED.lastName);
    store.del(STORED.lastStudio);
    const kept = store.set(LAST_KEY, text);
    notKept = kept ? null : firstPart(text); // named as Continue names a remembered script
    if (kept) {
      store.set(LAST_SAVED_KEY, script.saved || "");
      if (script.name) store.set(STORED.lastName, script.name); // the takes' folder stays the same on Continue
      if (studioId) store.set(STORED.lastStudio, studioId); // Studio's later saves still come through after a reload
    } else {
      if (oldDate !== null) store.set(LAST_SAVED_KEY, oldDate);
      if (oldName !== null) store.set(STORED.lastName, oldName);
      if (oldStudio !== null) store.set(STORED.lastStudio, oldStudio);
    }
  }
  root.dataset.view = "script";
  $(".empty").hidden = true;
  if (before) redrawSaved(before);
  else {
    window.scrollTo(0, 0);
    render();
    drawOwn();
  }
  runAuto();
  setStatus(label);
  queueMicrotask(() => studio?.idle()); // a change from Studio that waited for this script to open
  sendFavourites();
  drawAsk(); // a cue that showed by itself over the start screen waits behind the pill now
  if (helperScreen) askSites(true); // a script opened while connected: the main screen asks about its new sites too
  // A link that waited while a newer one failed is no longer the one in the address.
  if (!(typeof fromLink === "function" ? fromLink() : fromLink)) {
    script.pushOwed = fromStart;
    let url;
    try {
      url = `#s=${await encodeScript(text)}${linkExtras(preset, script.saved, script.name)}`;
    } catch {
      // The link is a convenience; the prompter works without it. But the address must not keep another script's link.
      url = plainAddress();
    }
    // Packing takes a moment: a script (or the start screen) that came in the meantime keeps the address.
    if (!scripts.current(script)) return true;
    script.pushOwed = false;
    if (fromStart) history.pushState(null, "", url); else history.replaceState(null, "", url);
  }
  return true;
}

// The demo's takes save in their own folder (TOOLS-499), never beside a real video's.
const DEMO_NAME = "Prompter demo";

function openDemo() {
  if (location.hash !== "#demo") history[isEmpty() ? "pushState" : "replaceState"](null, "", "#demo");
  return openScript(DEMO_SCRIPT, { fromLink: true, remember: false, name: DEMO_NAME });
}

// Studio saved the open script again: the line at the reading line stays there, a question that waits stays up,
// and the retake marks stay on their lines.
function redrawSaved(before) {
  const script = scripts.now;
  const sources = () => [...main.querySelectorAll("[data-k]")].map((el) => Number(el.dataset.source));
  const words = (lines) => lines.map((line) => line.join(" "));
  const oldSources = sources();
  let to = [];
  anchorQuiet = true;
  try {
    keepPlace(() => {
      render();
      to = matchLines(words(before.voiceLines), words(script.voiceLines));
      const own = before.ownWords;
      const next = own.stops[own.up]?.next;
      Object.assign(script.ownWords, sameStop(own, script.ownWords.stops, to.slice(next).find((k) => k >= 0) ?? script.voiceLines.length));
      script.ownWords.ended = own.ended;
      drawOwn();
      if (script.shownUrl || script.ownUrl) markShown();
    }, { redraw: true, lineOf: (k) => to[k] });
  } finally { anchorQuiet = false; }
  if (ownUp()) refitOwn();
  if (script.anchorDue !== null) script.anchorDue = window.scrollY;

  const key = videoKey([before.text]);
  const book = retakeBook();
  if (!book.some((mark) => mark?.script === key)) return;
  const newSources = sources();
  for (const mark of book) {
    if (mark?.script !== key) continue;
    mark.script = videoKey([script.text]);
    // The mark's `text` and `word` stay: they are what was said in that take, also when the line was reworded.
    const k = to[oldSources.indexOf(mark.line)];
    if (newSources[k] === undefined) continue;
    mark.line = newSources[k];
    mark.section = script.sections[script.voiceSections[k]].title;
  }
  saveRetakes(book);
  showRetakes();
}

/** The start screen: open, paste, ask your AI or try the demo. Opens nothing by itself. `quiet`: a link could not
 *  be opened, so a script that is still being fetched may open over it. */
function showStart({ quiet = false } = {}) {
  stopTake();
  if (voiceOn) stopVoice();
  setAuto(false);
  hidePopovers();
  dropPrep();
  dropSpot();
  // A drag of the reading line ends here; the line goes back to where it was.
  if (lineDrag && handle.hasPointerCapture(lineDrag.id)) handle.releasePointerCapture(lineDrag.id);
  scripts.close({ quiet });
  main.innerHTML = "";
  drawOwn();
  camframe.dropCue();
  hideToast();
  hideHint();
  setStatus("");
  if (location.hash) history.replaceState(null, "", plainAddress());
  const title = firstPart(store.get(LAST_KEY)); // a remembered script is named by its first part
  const saved = savedDate(store.get(LAST_SAVED_KEY));
  continueBtn.hidden = !title;
  continueTitle.textContent = `Continue: ${title}`;
  continueSaved.hidden = !saved;
  continueSaved.textContent = saved ? `Saved ${formatSavedDate(saved)}` : "";
  if (saved) continueSaved.dateTime = saved; else continueSaved.removeAttribute("datetime");
  // Named, so it is never taken for the script Continue offers (a newer copy with the same name is "your latest").
  saveNote.hidden = notKept === null;
  saveNote.textContent = !notKept ? "Couldn’t save this script on this device"
    : notKept === title ? `Couldn’t save your latest “${notKept}” on this device` : `Couldn’t save “${notKept}” on this device`;
  if (notKept === null) continueBtn.removeAttribute("aria-describedby");
  else { continueBtn.setAttribute("aria-describedby", "save-note"); setStatus(saveNote.textContent); }
  root.dataset.view = "empty";
  $(".empty").hidden = false;
  window.scrollTo(0, 0);
  drawNext();
  drawAsk(); // no script: a waiting cue shows by itself
}

async function route() {
  showAlert("");
  const hash = location.hash;
  if (hash.startsWith("#s=") || hash.includes("&s=")) {
    const { data, preset: p, saved, name } = readHash(hash);
    // Unpacking takes a moment: a newer link (Back, then Forward), script or start screen that comes first wins.
    const request = scripts.ask();
    const inTake = scripts.held();
    const noScript = (why) => {
      const newest = request();
      // A link that opens nothing never ends a take: the script stays.
      if (newest && !inTake && !scripts.held()) showStart({ quiet: true });
      if (newest) showAlert(why);
      gaveUp(request);
    };
    let text;
    try { text = await decodeScript(data || ""); } catch (error) {
      noScript(`This link could not be opened: ${error.message}`);
      return;
    }
    // After a reload the address holds the script this browser kept last: one from Studio still follows Studio.
    const studioId = text === store.get(LAST_KEY) ? store.get(STORED.lastStudio) || "" : "";
    // Only a link that opens a script brings its preset; a link without &p= was made for the default one.
    const how = { label: "Opened from link", saved, name, studioId, preset: p, request };
    if (!(await openScript(text, { fromLink: () => location.hash === hash, ...how }))) {
      noScript("This link has no sections. Each section starts with a title line like: ### **INTRO · 00:00**");
    }
    return;
  }
  if (hash === "#demo") { await openDemo(); return; }
  if (hash === "#camera-demo") { history.replaceState(null, "", "#demo"); await openDemo(); return; } // the old address: the one demo
  const embedded = $("#script-md").textContent;
  if (parse(embedded).length) {
    await openScript(embedded, { fromLink: true, remember: false });
    return;
  }
  showStart();
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const OPENS_AT_LINE = "opens on the main screen when it reaches the reading line";
// Links stay quiet: a small row at the top of the section, a small marker for
// a link on its own line mid-section, and words with a faint underline for a
// link inside a line. The address is only in the tooltip.
const ARROW = `<span class="arrow" aria-hidden="true">↗</span>`;
const hostLabel = (l) => esc(hostOf(l.url) || l.url);
const mark = (l, i, j, space = "") =>
  `<button class="mark blk${space}" type="button" data-s="${i}" data-l="${j}" title="${hostLabel(l)} · ${OPENS_AT_LINE}">${ARROW}<span>${esc(l.label)}</span></button>`;
const textLink = (l, i, j) =>
  `<a class="inlink" href="${esc(l.url)}" rel="noopener noreferrer" data-s="${i}" data-l="${j}"${textOnly() ? ` data-sw="${swNumber(switchesOf(l, i, j))}"` : ""} title="${hostLabel(l)} · ${OPENS_AT_LINE}">${esc(l.label)}</a>`;

/** A line's text, plain (also a Next:/Now: line), with links written inside it in place. */
function lineHtml(it, i) {
  const t = it.text;
  let html = "";
  let at = 0;
  for (const span of it.spans || []) {
    html += esc(t.slice(at, span.from)) + textLink(scripts.now.sections[i].links[span.l], i, span.l);
    at = span.to;
  }
  return html + esc(t.slice(at));
}

// A camera cue line, whether or not the CamFrame link is on: a camera mark and
// what the camera will do, then the line's other words ("Share screen.").
const CAMERA_ICON = `<svg class="cue-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/></svg>`;
function cueHtml(it, space) {
  const rest = cueRest(spotRest(it.text));
  return `<p class="note cue blk${space}" data-cue="${scripts.now.cues.push(it.cue) - 1}">${CAMERA_ICON}<span class="cue-what">Camera: ${esc(cueWords(it.cue))}</span>${rest ? `<span class="cue-rest"> · ${esc(rest)}</span>` : ""}</p>`;
}

// A spotlight line (TOOLS-491 step 5): a zoom mark and "Spotlight:" with the words the main screen's
// page zooms in on, then the line's other words; on a line with a camera cue, under the cue (its other
// words are there). Its state (Blocked, Missed) shows at its end, on the line itself.
const ZOOM_ICON = `<svg class="cue-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg>`;
function spotHtml(it, space, n) {
  const rest = it.cue ? "" : spotRest(it.text);
  const demo = scripts.now.text === DEMO_SCRIPT;
  const words = demo ? `"${it.spot.words}"` : it.spot.words;
  const practice = demo ? ' <button class="btn" type="button" data-action="try-quote">Try a missing quote</button>' : "";
  return `<p class="note spot blk${it.cue ? "" : space}" data-spot="${n}">${ZOOM_ICON}<span class="cue-what">Spotlight:</span> <span>${esc(words)}</span>${rest ? `<span class="cue-rest"> · ${esc(rest)}</span>` : ""} <span class="spot-state"></span>${practice}</p>`;
}

// The script reads in paragraphs, as blocksOf (core) groups its lines. In the Lines layout a row
// ends after a comma, a full stop or the like, never in the middle of a sentence (lineJoins); in
// the Paragraphs layout the rows flow together (CSS). Each script line keeps its own place (data-k)
// for Follow my voice.

// Text only (TOOLS-491): the hidden lines' switches, numbered in reading order (data-sw), so the
// strip knows how many have reached the reading line. A hidden line's place is an empty mark just
// before the next spoken line (nested when several wait, so each comes right before it): a camera
// cue's mark carries its data-cue, a link line's its data-s and data-l (class link-at).
const textOnly = () => root.dataset.textOnly === "on";
const swNumber = (list) => {
  const sw = scripts.now.switches;
  sw.push(...list);
  return sw.length - list.length;
};
function hiddenMarks(hidden, i) {
  let open = "";
  let close = "";
  for (const it of hidden) {
    const sws = it.type === "mark" ? switchesOf(it.l, i, it.j) : switchesOf(it, i);
    sws.forEach((sw) => {
      const n = swNumber([sw]);
      const at = sw.kind === "camera" ? `sw-at" data-cue="${scripts.now.cues.push(sw.cue) - 1}`
        : sw.kind === "page" ? `sw-at link-at" data-s="${sw.s}" data-l="${sw.l}` : "sw-at";
      open += `<span class="${at}" data-sw="${n}">`;
      close += "</span>";
    });
  }
  return open + close;
}

// Follow my voice marks the words already heard in the line being read (CSS ::highlight(said), faded like read lines), from
// the start of its paragraph or point, so the next word to say stands out. Marking draws no new elements;
// where the browser has no CSS highlights, nothing is marked. `voiceWord` is the next word to hear in the
// line marked as being read (its place in the line's speechWords).
const saidMark = globalThis.Highlight && globalThis.CSS?.highlights ? new Highlight() : null;
if (saidMark) CSS.highlights.set("said", saidMark);
let voiceWord = 0;

// The text node and offset `at` characters into `el`'s text (`end`: the end of a node rather than the start of the next).
function textPoint(el, at, end = false) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (at < node.length || (end && at === node.length)) return [node, at];
    at -= node.length;
  }
  return null;
}

// Where word `n` of the spoken line `el` is in its text ([start, end]); a word the text does not show
// takes the one before it, and a place past the last word the last one. Null when none is found.
function wordSpan(el, n) {
  const spans = wordSpans(el.textContent, scripts.now.voiceLines[el.dataset.k] || []);
  for (let i = Math.min(n, spans.length - 1); i >= 0; i--) if (spans[i]) return spans[i];
  return null;
}

// Word `n` of the spoken line `el` as a range (its row is where the page brings it), or null.
function wordRange(el, n) {
  const span = wordSpan(el, n);
  const from = span && textPoint(el, span[0]);
  const to = span && textPoint(el, span[1], true);
  if (!from || !to) return null;
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(...to);
  return range;
}

// Marks as heard everything of `el`'s paragraph or point before word `word` of `el`; no `el`: nothing.
function markSaid(el, word) {
  if (!saidMark) return;
  saidMark.clear();
  if (!el) return;
  const range = document.createRange();
  range.setStart(el.closest("p") || el, 0);
  const span = word > 0 ? wordSpan(el, word - 1) : null;
  const to = span && textPoint(el, span[1], true);
  if (to) range.setEnd(...to); else range.setEndBefore(el);
  if (!range.collapsed) saidMark.add(range);
}

/**
 * Draws the script just opened: its state (scripts.now) is fresh, and gets its spoken lines, cues and
 * Text only switches here. `redraw`: drawn again in place (Text only turned on or off), so the page
 * looks at the reading line only once the place is back (keepPlace).
 */
function render({ redraw = false } = {}) {
  const { sections, voiceLines, voiceSections, spots } = scripts.now;
  const hide = textOnly();
  // A spotlight is on while the reading line is in the spoken block right after its line (a paragraph or
  // a run of points; see activeSpot), also in Text only, where its line is hidden. One with no spoken
  // block after it in its section never goes on.
  let waiting = [];
  const spotOf = (it) => {
    if (!it.spot) return -1;
    const n = spots.push({ start: voiceLines.length, end: voiceLines.length - 1, words: it.spot.words }) - 1;
    waiting.push(n);
    return n;
  };
  const spotsEnd = () => { for (const n of waiting) spots[n].end = voiceLines.length - 1; waiting = []; };
  saidMark?.clear(); // its words are drawn again
  main.innerHTML = sections.map((s, i) => {
    // Text only: no top link row; the first top link still goes on the main screen at the section start.
    const top = hide && s.links[0] && !s.links[0].inline ? ` data-sw="${swNumber(switchesOf(s.links[0], i, 0))}"` : "";
    const links = s.links.length && !hide
      ? `<div class="links">${s.links.map((l, j) =>
          `<button class="link" type="button" data-s="${i}" data-l="${j}" title="${hostLabel(l)}${j < 9 ? ` · key ${j + 1}` : ""}"${j < 9 ? ` aria-label="${esc(l.label)}, key ${j + 1}" aria-keyshortcuts="${j + 1}"` : ""}>${ARROW}<span>${esc(l.label)}</span>${j < 9 ? `<span class="key">${j + 1}</span>` : ""}</button>`).join("")}</div>`
      : "";
    // Items in order, with each own-line inline link's marker just before
    // items[at]. Links inside a line are drawn in that line's text.
    const marksAt = (n) => s.links.flatMap((l, j) => (l.inline && !l.inText && l.at === n ? [{ type: "mark", l, j }] : []));
    const rest = s.items.flatMap((it, n) => [...marksAt(n), it]).concat(marksAt(s.items.length));
    // Drawn in page order, so the spoken lines (data-k) and cues are numbered top to bottom.
    const unit = (it, cls) => `<span class="${cls}" data-source="${it.line}" data-k="${(voiceSections.push(i), voiceLines.push(speechWords(it.text))) - 1}">${lineHtml(it, i)}</span>`;
    // The paragraph's last row leads into points under it (`lead`): only the lines on that row are bold.
    const rows = (its, lead, marks) => {
      const joins = lineJoins(its.map((it) => it.text));
      const lastRow = lead ? joins.findLastIndex((j) => j.row) + 1 : its.length; // its first line
      const html = its.map((it, n) => {
        const j = joins[n];
        const after = !j ? "" : j.row ? `</span>${j.space}<span class="row">` : j.space;
        return unit(it, n >= lastRow ? `${it.type} lead` : it.type) + after;
      });
      return `<span class="row">${marks}${html.join("")}</span>`;
    };
    waiting = [];
    const items = blocksOf(rest, hide).map(({ kind, items: its, space, lead, hidden }) => {
      const it = its[0];
      hidden.forEach(spotOf);
      const marks = hidden.length ? hiddenMarks(hidden, i) : ""; // before the block's spoken lines, so numbered first
      if (kind === "end") return `<div class="sw-end">${marks}</div>`;
      if (kind === "mark") return mark(it.l, i, it.j, space);
      if (kind === "note") {
        // Old QL lines stay silent in their original place, without a box or a stop.
        if (it.type === "ql") return `<p class="blk${space}">${marks}${esc(it.text)}</p>`;
        if (it.own) {
          const { stops } = scripts.now.ownWords;
          const last = stops.at(-1);
          if (last?.next === voiceLines.length) last.texts.push({ text: it.own, section: i }); else stops.push({ next: voiceLines.length, texts: [{ text: it.own, section: i }] });
          return `<p class="own blk${space}" data-own="${stops.length - 1}">${marks}${esc(it.own)}</p>`;
        }
        const n = spotOf(it);
        const spot = n >= 0 ? spotHtml(it, space, n) : "";
        return it.cue ? cueHtml(it, space) + spot : spot || `<p class="note blk${space}">${esc(it.text)}</p>`;
      }
      const html = kind === "points"
        ? `<div class="points blk${space}">${its.map((b, n) => `<p class="bullet">${n ? "" : marks}${unit(b, "point")}</p>`).join("")}</div>`
        : `<p class="para blk${space}">${rows(its, lead, marks)}</p>`;
      spotsEnd();
      return html;
    }).join("");
    return `<section class="section" data-i="${i}"${top}><h2 class="title"><span>${esc(s.title)}</span><span class="time">${esc(s.time)}</span></h2>${links}${items}</section>`;
  }).join("");
  if (redraw) return;
  camframe.dropCue();
  picked = {};
  updateActive();
  drawRecord();
}

// The popovers (light dismiss, Escape) open beside the button that opened them: above a bar button,
// below the record light. Where the browser has CSS anchor positioning it places them all (TOOLS-556);
// elsewhere place() puts them there by hand, and again when the window changes size.
// Follow my voice's question has no button of its own: openNear() names the one it shows by.
const anchored = CSS.supports?.("position-area: block-start span-all") ?? false;
const invokerOf = (pop) => document.querySelector(`[popovertarget="${pop.id}"]`);
let invoker = null; // the last button that opened a popover
document.addEventListener("click", (e) => { const b = e.target.closest?.("[popovertarget]"); if (b) invoker = b; }, true);

function place(pop, at) {
  if (!at) return;
  const r = at.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
  let top = r.bottom + 8;
  if (top + ph > vh - 12 && r.top - 8 - ph > 12) top = r.top - 8 - ph;
  top = Math.max(12, Math.min(top, vh - ph - 12));
  let left = r.right - pw;
  if (at.closest(".dock, .rec")) left = r.left + r.width / 2 - pw / 2;
  left = Math.max(16, Math.min(left, vw - pw - 16));
  pop.style.inset = "auto";
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;
  const ox = Math.max(0, Math.min(r.left + r.width / 2 - left, pw));
  pop.style.transformOrigin = `${ox}px ${top >= r.bottom ? 0 : ph}px`; // it grows out of its button
}

// Which way it slides in, set before it shows: up out of the bar, down from the top.
function popNudge(pop, at) {
  if (!at) return;
  const dock = Boolean(at.closest(".dock"));
  pop.style.setProperty("--pop-dy", dock ? "4px" : "-4px");
  pop.style.transformOrigin = dock ? "center bottom" : "";
}

function openNear(id, at) {
  const pop = document.getElementById(id);
  pop.anchorButton = at;
  if (!pop.matches(":popover-open")) pop.showPopover();
}

function hidePopovers() {
  document.querySelectorAll(".pop, .cam-tip").forEach((pop) => { if (pop.matches(":popover-open")) pop.hidePopover(); });
}

for (const pop of document.querySelectorAll(".pop")) {
  pop.addEventListener("beforetoggle", (e) => {
    const open = e.newState === "open";
    const button = pop.anchorButton || (open ? invoker : pop.shownBy) || invokerOf(pop);
    if (open) pop.shownBy = button;
    if (open) hideCamframeTip();
    button?.setAttribute("aria-expanded", String(open));
    if (open && !anchored) popNudge(pop, button);
  });
  pop.addEventListener("toggle", (e) => {
    if (e.newState === "open") {
      pop.anchorButton = null;
      if (pop === filesPop) drawFiles();
      if (!anchored) place(pop, pop.shownBy);
      if (pop === filesPop) scrollFilesTo();
      return;
    }
    // Closed with Escape, by an item or by a click outside: focus goes back to its button.
    // That focus only holds the bar when it is keyboard focus.
    const button = pop.shownBy;
    if (button?.isConnected && (pop.contains(document.activeElement) || document.activeElement === document.body)) button.focus({ preventScroll: true });
    // The CamFrame tip held back while this popover was open shows now if the pointer or focus is still on its button (at once for keyboard focus, as usual).
    if (camframeTipWanted()) showCamframeTip(camframeBarBtn.matches(":focus-visible") ? 0 : CAMFRAME_TIP_SHOW_MS);
  });
}
if (!anchored) window.addEventListener("resize", () => {
  for (const pop of document.querySelectorAll(".pop:popover-open, .cam-tip:popover-open")) place(pop, pop.shownBy);
});

function showDialog(dialog) {
  hidePopovers();
  dialog.showModal();
}

// The Producer's cues (TOOLS-464; their queue is suggestionQueue in src/suggestions.mjs): what the agent
// pushes while it is connected to the person's Producer and to this tab, newest first, at most three.
// A pill in the kind's colour at the end of the reading line says one is waiting; a tap or Enter opens it
// in a box over the dimmed script (by itself when no script is open: a live show). In the box, ← → and
// Page Up/Down move between the waiting ones (what a clicker sends), Enter uses one and Esc skips it.
// While the box shows, auto-scroll and Follow my voice wait, then go on from the same place.
// It shows only while that agent is connected here and its pushes keep coming, so it is never a dead control.
const ask = suggestionQueue();
const askPill = $(".ask-pill");
const askBox = $(".ask-box");
const askVeil = $(".ask-veil");
const askText = $(".ask-text");
const askDots = $(".ask-dots");
const askWhere = $(".ask-where");
const ASK_KINDS = {
  question: ["?", "Question"],
  next: ["?", "Question"],
  steer: ["↩", "Steer back"],
  point: ["★", "Talking point"],
  audience: ["@", "Audience"],
};
let askTimer = 0;
let askShowing = false; // the box is on screen
let askSaid = ""; // the cue last read out, so moving to another reads that one
let askNewest = ""; // the newest cue the pill showed, so a new one nudges it
let retakeSpeech = null;
let voiceHeard = []; // this session's results as last heard, for voiceAt: words heard before the reader moves the place are never followed
let voiceHold = VOICE_FREE; // what this session heard while the box showed, and until the next pause after (voiceHeld in src/follow.mjs): never followed

const askLive = () => live && liveLink.state === "on" && ask.shown();

function drawAsk() {
  const show = askLive();
  clearTimeout(askTimer);
  // Hidden again by itself once the pushes stop.
  if (show) askTimer = setTimeout(drawAsk, ask.staleIn() + 50);
  else ask.close(false); // gone quiet: not set aside, so the next push shows a live show's box again
  const items = show ? ask.items : [];
  const box = show && ask.boxOpen(isEmpty());
  askPill.hidden = !show || box;
  if (items.length) {
    const [mark, name] = ASK_KINDS[items[0].kind];
    const more = items.length - 1;
    askPill.dataset.kind = items[0].kind;
    askPill.querySelector(".ask-pill-mark").textContent = mark;
    askPill.querySelector(".ask-pill-name").textContent = name;
    askPill.querySelector(".ask-more").textContent = more ? `+${more}` : "";
    askPill.setAttribute("aria-label", `${name} from the Producer${more ? `, ${more} more waiting` : ""}. Open it`);
    if (items[0].text !== askNewest && !askPill.hidden) {
      askPill.removeAttribute("data-fresh");
      void askPill.offsetWidth; // the nudge plays again
      askPill.setAttribute("data-fresh", "");
      setStatus(`${name} from the Producer`);
    }
  }
  askNewest = items[0]?.text ?? "";
  placePill();
  const was = askShowing;
  askShowing = box;
  askBox.hidden = !box;
  askVeil.hidden = !box;
  drawCutNote(); // not over the box: it comes back when the box closes
  if (box) {
    const cur = ask.current;
    const name = ASK_KINDS[cur.kind][1];
    askBox.dataset.kind = cur.kind;
    askBox.setAttribute("aria-label", `${name} from the Producer`);
    askText.textContent = cur.text;
    askDots.replaceChildren(...(items.length > 1 ? items.map((_, i) => {
      const dot = document.createElement("span");
      dot.toggleAttribute("data-on", i === ask.at);
      return dot;
    }) : []));
    askWhere.textContent = items.length > 1 ? `${ask.at + 1} of ${items.length}` : "";
    if (cur.text !== askSaid) {
      askText.scrollTop = 0; // another cue starts at its top; a push that keeps this one keeps the place in it
      setStatus(`${name}: ${cur.text}${items.length > 1 ? `. ${ask.at + 1} of ${items.length}` : ""}`);
    }
    askSaid = cur.text;
  } else askSaid = "";
  // What the veil covers takes no focus or click while the box shows (Tab stays on the box, the control bar
  // and the record light; the scene rail is under the veil).
  for (const covered of [$(".empty"), main, $(".reading-line"), $(".next-up"), recRail, ...edges]) covered.inert = box;
  if (box && !was) {
    hideHint(); // it sits above the dock and would cover the box's Skip and Use on a phone
    runAuto(); // the scrolling waits while the box shows; Play keeps showing whether auto-scroll is on
    // The box takes the focus however it opened (a live show's by itself too), so Enter means Use and not
    // the button that had it (Disconnect MCP, say).
    askBox.focus({ preventScroll: true });
  } else if (!box && was) {
    runAuto(); // auto-scroll, when it is on, goes on
    voiceCatchUp(); // and so does Follow my voice, when a line heard before the box opened still waits
    // Focus in the box goes off (not to the pill: no ring on it), so Space means auto-scroll again and Enter opens the pill.
    if (askBox.contains(document.activeElement)) document.activeElement.blur();
  }
}

// The pill sits at the end of the reading line where there is room right of the text column, else just
// above the line (over text already read), or low on the right above the control bar when the line is
// dragged too high for that (over text still far off), so it never covers the line being read. On the start screen (a live show set aside) it waits in the top
// corner, clear of the start card.
function placePill() {
  const line = reading.y;
  const top = recShown() && !recWrap.hidden ? recWrap.getBoundingClientRect().bottom + 8 : 8; // above the line, never under the record light or Saves to
  if (!askPill.hidden) {
    const right = main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingInlineEnd);
    const room = document.documentElement.clientWidth - right;
    const above = line - 10 - askPill.offsetHeight;
    askPill.dataset.place = isEmpty() ? "corner" : room >= askPill.offsetWidth + 16 + 12 ? "line" : above >= top ? "above" : "low";
  }
  // The Reconnecting to speech note sits above the line (and above the pill there); with no room for it
  // there, under the record light or off the top, it goes low on the right, above the control bar.
  toastEl.toggleAttribute("data-low", line - noteLift() - toastEl.offsetHeight < top);
  placeNext(); // the pill's new place can move Text only's card
}
new ResizeObserver(placePill).observe(main);
window.addEventListener("resize", placePill); // the column keeps its width while the window narrows

function askOpen() {
  ask.open();
  drawAsk();
}
function askUse() { if (ask.use()) drawAsk(); }
function askSkip() { if (ask.skip()) drawAsk(); }

// The box's keys, before the page's own: a clicker's Page Up/Down and the arrows move between the waiting
// cues instead of the sections. Returns true when it took the key.
function askKey(e) {
  if (!askShowing && askPill.hidden) return false;
  // CamFrame's download tip is a popover too, but only a hint: the box keeps its keys while it shows (its own Esc
  // listener closes the tip first).
  if (document.querySelector("dialog[open], :popover-open:not(.cam-tip)") || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.target.closest?.("textarea, select, input, .pop")) return false;
  const k = e.key;
  const onButton = Boolean(e.target.closest?.("button, a"));
  if (!askShowing) {
    if (k !== "Enter" || onButton) return false;
    e.preventDefault();
    askOpen();
    return true;
  }
  // R still starts and stops a take while the box shows (the page's key handler below): a take recording
  // must never wait on a cue.
  if ((k === "r" || k === "R") && obs.on) return false;
  if (k === "Escape") askSkip();
  else if (k === "ArrowRight" || k === "PageDown") { ask.move(1); drawAsk(); }
  else if (k === "ArrowLeft" || k === "PageUp") { ask.move(-1); drawAsk(); }
  else if (k === "ArrowDown" || k === "ArrowUp") askText.scrollBy({ top: (k === "ArrowDown" ? 0.8 : -0.8) * askText.clientHeight }); // a long cue
  else if (k === "Enter" || k === " ") {
    if (e.target.closest?.(".ask-box button")) return true; // Use and Skip press as buttons do
    if (k === "Enter" && onButton) return true; // a button the person moved to with Tab presses
    // Space on a focused button of the control bar means auto-scroll, as it does without the box (the page's key
    // handler below): Play shows the change and the scrolling still waits for the box.
    if (k === " " && e.target.closest?.(".dock button")) return false;
    // Space on the record light or its star, reached by keyboard, presses it as a button (the scene rail is
    // under the veil and takes no focus while the box shows).
    if (k === " " && e.target.closest?.(".rec")) return true;
    if (k === "Enter") askUse();
  } else return true; // the page's own keys (digits, Space, size…) wait while the box shows; the browser's, like Tab, still work
  e.preventDefault();
  return true;
}

askPill.addEventListener("click", askOpen);
// A tap beside the box closes it; the cue waits behind the pill. In a live show that sets it aside, so the
// start screen can be used; the pill (or a new cue) brings it back.
askVeil.addEventListener("click", () => { ask.close(); drawAsk(); });

// The live relay link itself (token, socket, backoff, keepalive, tool calls) is relayLink in src/relay-link.mjs;
// the code below gives it the page's two tools and draws its state. An offline copy (file://) has no relay:
// its Copy MCP copies the open server's message, which answers with a link instead.
const live = /^https?:$/.test(location.protocol);
let cueToken = null; // the token the cues came through
const liveLink = relayLink({
  WebSocket,
  fetch,
  clock: window,
  store,
  url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${RELAY_PATH}`,
  tools: {
    get_open_script: () => ({ result: isEmpty() ? { open: false } : { open: true, markdown: scripts.now.text, preset } }),
    async show_script(args) {
      // Opened like a #s= link: its preset, and kept as this browser's last script.
      const text = typeof args.markdown === "string" ? args.markdown : "";
      if (text.length > MAX_SCRIPT_CHARS) return { error: `The script is longer than ${MAX_SCRIPT_CHARS} characters.` };
      const found = parse(text).length;
      if (!found) return { error: "No sections found. Each section starts with a title line like: ### **INTRO · 00:00**" };
      if (scripts.held()) return { error: "Not opened: OBS is recording, starting or stopping a take, or has not said yet whether it is. The script on the prompter stays until the take has ended. Try again in a moment, or after the take." };
      preset = prefs.save("preset", args.preset);
      showAlert("");
      // The video's title (TOOLS-499) names its takes' folder, as a file's name would.
      await openScript(text, { label: `Opened from ${agentName(liveLink.info?.name)}`, saved: args.saved, name: typeof args.title === "string" ? args.title : "" });
      return { result: { opened: true, sections: found } }; // this script's, even if another opened while it was packed
    },
    push_suggestions(args) {
      const input = readSuggestions(args);
      if (input.error) return { error: input.error };
      const { used, skipped } = ask.push(input.items, askShowing);
      drawAsk();
      return { result: { shown: askLive(), used, skipped } }; // shown: something waits for the host
    },
    clear_suggestions() {
      const { used, skipped } = ask.clear();
      drawAsk();
      return { result: { used, skipped } };
    },
  },
  changed: () => {
    // Disconnect MCP (or the token's end) also ends the cues: nobody is left to hear what was used. So does a
    // new token (a Producer link that replaced the old one quietly): the old agent's cues go with it.
    if (liveLink.state === "off" || liveLink.token !== cueToken) ask.clear();
    cueToken = liveLink.token;
    renderAgent();
    drawAsk();
    tellProducer();
  },
});

// Opened from the Producer (one click sets up both): it tells the Producer page that opened this tab how
// the link is (never the token), so it can say "Connected: Producer + Prompter", and its Disconnect ends
// this tab's link too. Only that page, at its own address, hears it or is heard.
let producerOpener = null;
let toldProducer = "";
// A tab the Producer opened to link (`#producer`) says ready to that page and takes the token only from its
// answer, once: never from the address, where a link anyone can send would tie this tab to their agent.
let producerWaiting = false;
function tellProducer() {
  if (producerWaiting) return; // an older link this tab still had is none of that Producer's business until its token comes
  if (!producerOpener && liveLink.producer && window.opener) producerOpener = window.opener;
  if (!producerOpener) return;
  const state = liveLink.state;
  if (state === toldProducer) return;
  toldProducer = state;
  for (const origin of PRODUCER_ORIGINS) {
    try { producerOpener.postMessage({ type: PRODUCER_MESSAGES.link, state }, origin); } catch { /* closed */ }
  }
  if (state === "off") producerOpener = null; // the link ended: the next one starts fresh
}
window.addEventListener("message", (e) => {
  if (!PRODUCER_ORIGINS.includes(e.origin) || !e.source || e.source !== window.opener) return;
  const type = e.data?.type;
  if (type === PRODUCER_MESSAGES.disconnect) producerWaiting = false; // Disconnect both before the token came: none is taken after
  if (type === PRODUCER_MESSAGES.token && producerWaiting) {
    const token = producerToken(e.data.token);
    if (token) {
      producerWaiting = false;
      liveLink.adopt(token);
    }
  } else if (type === PRODUCER_MESSAGES.disconnect && liveLink.producer && liveLink.state !== "off") liveLink.disconnect();
});
// "Copied" with a check for two seconds after a copy.
const copied = { on: false, timer: 0 };
const prefetchToken = () => { if (live) liveLink.prefetchToken(); };

// The action reads Wait for MCP, Waiting for MCP, Disconnect MCP or Use this tab (Copy MCP offline);
// "Copied" with a check for two seconds after a copy. The Open button shows a dot and names the state.
function renderAgent() {
  const s = liveLink.state;
  const name = agentName(liveLink.info?.name);
  for (const act of document.querySelectorAll(".mcp-action")) {
    act.dataset.state = live ? s : "offline";
    act.toggleAttribute("data-copied", copied.on);
    act.toggleAttribute("data-failed", liveLink.failed && s === "off");
    const label = copied.on ? "Copied"
      : !live ? "Copy MCP"
      : s === "on" ? "Disconnect MCP"
      : s === "elsewhere" ? "Use this tab"
      : s === "waiting" ? "Waiting for MCP"
      : liveLink.failed ? "No connection, try again" : "Wait for MCP";
    // Only a changed label is written: the label is a polite live region.
    const el = act.querySelector(".mcp-label");
    if (el.textContent !== label) el.textContent = label;
  }
  const linked = liveLink.producer && (s === "on" || s === "waiting") ? ", linked to your Producer" : "";
  const where = (s === "on" ? ` · MCP connected to ${name}` : s === "waiting" ? " · waiting for MCP" : s === "elsewhere" ? " · MCP open in another tab" : "") + linked;
  if (s === "on" || s === "waiting") openBtn.dataset.dot = s; else delete openBtn.dataset.dot;
  openBtn.setAttribute("aria-label", `Open${where}`);
  openBtn.dataset.tip = `Open a script${where}`;
}

async function copyPrompt(button, text) {
  const box = button.parentElement.querySelector(".mcp-prompt");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // No clipboard here: show the message, selected, to copy by hand.
    box.value = text;
    box.hidden = false;
    box.focus();
    box.select();
    return;
  }
  box.hidden = true;
  copied.on = true;
  renderAgent();
  clearTimeout(copied.timer);
  copied.timer = setTimeout(() => { copied.on = false; renderAgent(); }, 2000);
}

async function pressMcp(button) {
  if (!live) { copyPrompt(button, openPrompt(`${SITE}/mcp`, preset)); return; }
  if (liveLink.state === "on") { liveLink.disconnect(); return; }
  if (liveLink.state === "elsewhere") { liveLink.useHere(); return; }
  const token = await liveLink.waitForAgent((busy) => { if (busy) button.setAttribute("aria-busy", "true"); else button.removeAttribute("aria-busy"); });
  if (token) copyPrompt(button, connectionPrompt(`${location.origin}/mcp`, token, preset));
}

$("#open-menu").addEventListener("toggle", (e) => {
  if (e.newState === "open") prefetchToken();
  else $("#open-menu .mcp-prompt").hidden = true;
});
const startMcp = $(".empty .mcp-action");
for (const type of ["pointerenter", "focus", "pointerdown"]) startMcp.addEventListener(type, prefetchToken);
// The Producer opened this tab to link it (`#producer`): the mark comes off the address at once, and the tab
// says ready to the page that opened it, at the Producer's addresses only; its token comes back by message.
const fromProducer = /^#producer\b/.test(location.hash);
if (fromProducer) history.replaceState(null, "", plainAddress());
if (live) liveLink.start();
if (live && fromProducer && window.opener) {
  producerWaiting = true;
  for (const origin of PRODUCER_ORIGINS) {
    try { window.opener.postMessage({ type: PRODUCER_MESSAGES.ready }, origin); } catch { /* closed */ }
  }
}
renderAgent();
tellProducer();

// The reading line is dragged anywhere along it (or moved with the keys when focused) to camera height and
// remembered on this device as a share of the window height. It is set on
// :root as --line in px; the page's CSS and `reading` (src/reading-line.mjs: what is at
// the line, bring this to the line) use that one value.
const handle = $(".line-handle");
const LINE_STEPS = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }; // percent
const TAP_SLOP = 8; // px a finger or pen may drift and still tap
const CLICK_SLOP = 2; // the same for a mouse, so it can still move the line a few px
const LINE_KEYS = [...Object.keys(LINE_STEPS), "Home", "End"];
const SCROLL_KEYS = ["ArrowUp", "ArrowDown", "Home", "End"]; // scrolling keys: up and down snap a line, Home and End the browser's own jump
let lineFrac = LINE.fallback;
// Scrolling asks for a look; the frame's one look moves the section, its link and the cues, and
// Follow my voice when a wheel, touch or scroll end asked for it.
const reading = readingLine({
  script: main,
  view: window,
  frame: requestAnimationFrame,
  onLook(at, { voice }) {
    updateActive(at);
    if (voice && voiceOn && !voiceScrolling) voiceFromReadingLine(at);
  },
  // The row, not just the letters: lines sharing a row count as on it in the room above and under the letters too.
  rowTop(el) {
    const first = rowBoxes(el)[0];
    return first ? first.top : el.getBoundingClientRect().top;
  },
  rowBottom(el) {
    const last = rowBoxes(el).at(-1);
    return last ? last.top + last.height : el.getBoundingClientRect().bottom;
  },
});
// Snap to the line (src/snap.mjs): scrolling by hand stops with a line's letters on the reading line,
// where reading.topFor puts them. The stops are the top of the page and each row of each spoken line
// (headings are not read, so not stopped at). A glide that lands ends the reader's scroll by hand at
// once, so Follow my voice goes on from the line it landed on.
const snap = snapScroller({
  view: window,
  frame: requestAnimationFrame,
  cancel: cancelAnimationFrame,
  now: () => performance.now(),
  reduced: () => reducedMotion.matches,
  stops() {
    const at = window.scrollY - reading.y + LINE_INSET;
    return snapStops([...main.querySelectorAll("[data-k]")].flatMap((el) => rowBoxes(el).map((r) => r.letters + at)), snapMax());
  },
  max: snapMax,
  onEnd() { if (!snapTouching) handEnd(); },
});
function snapMax() {
  const view = document.scrollingElement;
  return view.scrollHeight - view.clientHeight;
}
function snapLineH() {
  const el = main.querySelector("[data-k]") || main;
  return parseFloat(getComputedStyle(el).lineHeight) || curSize() * 1.65;
}
let snapWheelState = null; // the wheel's nudge so far (snapWheel)
// A touch or the scrollbar scrolls as usual; once it is let go and the page stops, the nearest line settles.
let snapArmed = false;
let snapSettleTimer = 0;
let snapTouching = false;
let snapTouchMoved = false;
function snapArm() {
  snapArmed = true;
  clearTimeout(snapSettleTimer);
  snapSettleTimer = setTimeout(snapSettleNow, SNAP_SETTLE_MS);
}
function snapDisarm() {
  snapArmed = false;
  clearTimeout(snapSettleTimer);
}
function snapSettleNow() {
  if (snapTouching || handHeld) return; // still held: the settle comes when it is let go
  snapDisarm();
  // The voice's own move, the reading line being dragged and auto-scroll place the page themselves.
  if (voiceScrolling || lineDrag || autoFrame || ownUp()) return;
  snap.settle();
}
let lineDrag = null; // { id, offset, from, start, slop, moved, dismissed } while a pointer drags the handle
let dragFrame = 0;
let dragY = 0;
let lastTap = -Infinity; // two taps (or clicks) on the handle without a move reset the line

// The window height without the phone's address bar: it stays the same when the
// bar hides or shows while scrolling, so the line and the script do not jump.
const viewHeight = () => document.documentElement.clientHeight || window.innerHeight;

/**
 * Put the line at `frac` of the window height. With `keepText` the script
 * stays where it is on screen while the line moves (the page scrolls by the
 * change in its top space), except at the very top and the very end, where
 * the page cannot scroll further and the text follows the line.
 */
function setLine(frac, keepText = false) {
  lineFrac = settingValue("line", frac);
  // Never under the record light: dragged above it (a phone held sideways), the line waits just below it.
  // (--rec-room, the room the light takes at the top with a notch's safe area; read from the style, as the light is not laid out on the start screen)
  const limit = ownLineLimit();
  root.toggleAttribute("data-long-question", limit <= viewHeight() * LINE.min);
  const y = Math.max(Math.min(Math.round(viewHeight() * lineFrac), limit), !recRoom() ? 0 : Math.ceil(parseFloat(getComputedStyle(root).getPropertyValue("--rec-room")) || 0));
  const delta = reading.place(y);
  root.style.setProperty("--line", `${y}px`);
  placePill(); // dragged high, the pill goes low (and Text only's card on a phone goes above the control bar)
  const pct = Math.round((y / viewHeight()) * 100); // where the line is drawn, also when the record light holds it lower
  handle.setAttribute("aria-valuenow", String(pct));
  handle.setAttribute("aria-valuetext", `${pct}% from the top`);
  if (keepText && delta) {
    window.scrollBy(0, delta);
    lastScrollY = window.scrollY; // not a scroll by the reader: the bar stays
  }
}

/** Move the line for the reader: the section, its link and Follow my voice follow it. */
function moveLine(frac, save = false) {
  setLine(frac, true);
  if (save) prefs.save("line", lineFrac);
  followLine();
}

// Mouse, pen and touch drag it the same way; the page does not scroll under a finger (touch-action: none).
handle.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  // Prevent focus moving to the slider. A focused rail still needs to close.
  if (ownUp() && recRail.contains(document.activeElement)) document.activeElement.blur();
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  lineDrag = { id: e.pointerId, offset: e.clientY - reading.y, from: e.clientY, start: lineFrac, slop: e.pointerType === "mouse" ? CLICK_SLOP : TAP_SLOP, moved: false, dismissed: dismissingPanel };
  handle.dataset.dragging = "true";
});
// The line lies over the script: a link under it still opens with a click or tap.
const linkUnder = (e) => document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest(".link, .mark, .inlink")).find(Boolean);
handle.addEventListener("pointermove", (e) => {
  if (!lineDrag) { handle.classList.toggle("over-link", Boolean(linkUnder(e))); return; }
  if (lineDrag.id !== e.pointerId) return;
  // The line stays put until the pointer has really moved, so a tap never nudges it.
  if (!lineDrag.moved && Math.abs(e.clientY - lineDrag.from) < lineDrag.slop) return;
  lineDrag.moved = true;
  dragY = e.clientY - lineDrag.offset;
  if (!dragFrame) dragFrame = requestAnimationFrame(() => { dragFrame = 0; moveLine(dragY / viewHeight()); });
});
function endLineDrag(e) {
  if (lineDrag?.id !== e.pointerId) return;
  cancelAnimationFrame(dragFrame);
  dragFrame = 0;
  const { offset, start, moved, dismissed } = lineDrag;
  lineDrag = null;
  delete handle.dataset.dragging;
  if (e.type === "pointerup" && moved) { lastTap = -Infinity; moveLine((e.clientY - offset) / viewHeight(), true); return; }
  if (e.type === "pointerup" && ownUp() && dismissed) return;
  const link = e.type === "pointerup" && linkUnder(e);
  if (link) { lastTap = -Infinity; moveLine(start, true); link.click(); return; }
  // A tap or click keeps the line where it was, unless it is the second one in
  // a row. A cancelled touch (the system took it over) puts it back too.
  if (e.type === "pointerup" && ownUp()) { goOnOwn(); return; }
  const reset = e.type === "pointerup" && e.timeStamp - lastTap < 400;
  lastTap = reset || e.type !== "pointerup" ? -Infinity : e.timeStamp;
  moveLine(reset ? LINE.fallback : start, true);
}
handle.addEventListener("pointerup", endLineDrag);
handle.addEventListener("pointercancel", endLineDrag);
handle.addEventListener("lostpointercapture", endLineDrag); // showStart lets go of it mid-drag
handle.addEventListener("keydown", (e) => {
  if (!LINE_KEYS.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  const pct = Number(handle.getAttribute("aria-valuenow")); // from where the line is drawn (the record light may hold it lower)
  // Compare whole pixels. Rounding them again to percentages can make an unconstrained line look held.
  const requested = Math.round(viewHeight() * lineFrac);
  if (LINE_STEPS[e.key] < 0 && (reading.y > requested || pct <= LINE.min * 100)) return;
  if (LINE_STEPS[e.key] > 0 && reading.y < requested) return;
  moveLine(e.key === "Home" ? LINE.min : e.key === "End" ? LINE.max : (pct + LINE_STEPS[e.key]) / 100, true);
});

/** The place under the reading line moved (the line, a section jump, line height, paragraph spacing, layout): all that follows it, from one look. */
function followLine() {
  const at = reading.look();
  updateActive(at); // the page may not have scrolled (at the top), so no scroll event will do it
  if (voiceOn) voiceFromReadingLine(at);
}

function updateActive(look = reading.look()) {
  updateCues(look);
  const script = scripts.now;
  if (script.switches.length) script.passed = look.passed;
  const idx = look.section;
  if (idx !== script.active) {
    script.active = idx;
    main.querySelectorAll(".section").forEach((el, i) => el.classList.toggle("active", i === idx));
    updateClock();
    drawRecord();
  }
  // The most recent link above the reading line goes on the main screen once
  // the reader settles there, so fast scrolling does not flash every link.
  const at = linkAt(script.sections, idx, look.link);
  const key = at ? `${at.s}:${at.l}` : "";
  if (key !== script.anchorKey) {
    const was = script.anchor;
    script.anchor = at;
    script.anchorKey = key;
    script.anchorDue = null;
    // Text only turned on or off moves the link lines and sends nothing by itself. A later link it
    // carried above the line was never crossed: it goes on the main screen at the reader's next move.
    if (anchorQuiet) {
      scripts.unsettle();
      if (at && (!was || at.s > was.s || (at.s === was.s && at.l > was.l))) script.anchorDue = window.scrollY;
    } else if (at) scripts.settle(() => showLink(at.s, at.l, false), SETTLE_MS); else scripts.unsettle();
  } else if (at && script.anchorDue !== null && !anchorQuiet && Math.abs(window.scrollY - script.anchorDue) > 1) {
    script.anchorDue = null;
    scripts.settle(() => showLink(at.s, at.l, false), SETTLE_MS);
  }
  // Back above the reminder the script ends with: it is ahead again.
  const { ownWords } = script;
  if (ownWords.ended && reading.topFor(ownStopEl(ownWords.stops.length - 1)) > window.scrollY + LINE_REACH) ownWords.ended = false;
  updateSpot(look);
  drawNext();
}

// A spotlight (TOOLS-491 step 5, a "Spotlight: <words>" note): once the reading line settles in its
// lines, the helper zooms the main screen's page in on those words, with room on every side, and the
// rest dims; it goes off when the reading line leaves them. Only through the helper, only on a site
// the person allowed, and only on the page that is on the main screen now (the link above the reading
// line). A page still loading gets a few more tries. It shows how it went on its own note: Blocked
// (the site was said no to) or Missed (no main screen, the words not on the page); nothing else pops up.
// Screen readers hear it once, when the note changes to it, with `why` when there is one.
const SPOT_TRIES = 4;
// Each time a spotlight goes on is its own turn, sent with its on and its off, so a late off of an
// earlier one with the same words leaves the later one on.
let spotTurns = 0;
function spotSays(i, text, why = "") {
  const el = main.querySelector(`[data-spot="${i}"] .spot-state`);
  if (!el || el.textContent === text) return;
  el.textContent = text;
  if (text) setStatus(`Spotlight ${text.toLowerCase()}: ${scripts.now.spots[i].words}${why ? `. ${why}` : ""}`);
}
function spotOff(script) {
  const lit = script.spotLit;
  script.spotLit = null;
  if (lit) helper.ask(HELPER_ASKS.spot, { ...lit, on: false, area: screenArea() });
}
// Another script, or the start screen: the spotlight of the script before goes off.
function dropSpot() {
  clearTimeout(scripts.now.spotTimer);
  spotOff(scripts.now);
}
function updateSpot(look) {
  const script = scripts.now;
  const i = activeSpot(script.spots, look.line);
  if (i === script.spotOn) return;
  clearTimeout(script.spotTimer);
  script.spotTimer = 0;
  script.spotOn = i;
  spotOff(script);
  if (i < 0 || !helper.linked) return;
  const words = script.spots[i].words;
  const turn = ++spotTurns;
  let tries = 0;
  const go = () => {
    script.spotTimer = 0;
    if (!scripts.current(script) || script.spotOn !== i) return;
    if (!helperScreen) { spotSays(i, "Missed"); return; }
    const at = script.anchor;
    const link = at && script.sections[at.s]?.links[at.l];
    const url = link ? screenUrl(link.url) : "";
    if (!url) { spotSays(i, "Missed"); return; }
    const again = () => { if (++tries < SPOT_TRIES) script.spotTimer = setTimeout(go, SETTLE_MS); else spotSays(i, "Missed"); };
    // The site question or Connect's pre-open run holds the main screen: it waits for them without using
    // up its tries (the run takes PREOPEN_MS per page, the question up to SITES_WAIT_MS).
    if (prepRun || spotAsking) { script.spotTimer = setTimeout(go, SETTLE_MS); return; }
    if (url !== script.shownUrl || anchorQuiet) { again(); return; } // its page is not on the main screen yet
    helper.ask(HELPER_ASKS.spot, { url, words, turn, on: true, area: screenArea() }).then((reply) => {
      const still = scripts.current(script) && script.spotOn === i;
      if (reply.ok) {
        // Left meanwhile: off again at once.
        if (!still) { helper.ask(HELPER_ASKS.spot, { url, words, turn, on: false, area: screenArea() }); return; }
        script.spotLit = { url, words, turn };
        spotSays(i, "");
        return;
      }
      if (reply.error === "no helper") return;
      if (reply.error === "not asked") {
        // The site question went unanswered: never asked again over the page while reading; the next
        // Connect or script asks it.
        if (still) spotSays(i, "Missed");
        return;
      }
      // An answer that came too late may still have lit the page: off again (it turns off only this turn).
      if (reply.error !== "blocked" && reply.error !== "missed") helper.ask(HELPER_ASKS.spot, { url, words, turn, on: false, area: screenArea() });
      if (!still) return;
      if (reply.error === "blocked") spotSays(i, "Blocked");
      else if (reply.error === "other site") spotSays(i, "Missed", "The page went on to another site; put the address it ends on in the script.");
      else if (reply.error === "missed") again(); // the page may still be loading
      else spotSays(i, "Missed");
    });
  };
  script.spotTimer = setTimeout(go, SETTLE_MS);
}

// A camera cue line that reaches the reading line goes to CamFrame once per
// pass down (auto-scroll, scrolling by hand, Follow my voice and section jumps
// all scroll the page). Failures only change the CamFrame row in the files popover.
function updateCues(look) {
  const script = scripts.now;
  if (!script.cues.length) return;
  const now = look.cues;
  // Opening a script, or a cue already passed when the link is turned on, sends nothing.
  if (!script.cueAbove || !cueArmed) { script.cueAbove = new Set(now); return; }
  const { above, send } = cueCrossing(script.cueAbove, now);
  script.cueAbove = above;
  if (send >= 0) camframe.cue(script.cues[send], () => scripts.current(script) && script.cueAbove.has(send));
}

function setCamframeOn(on) {
  camframe.turn(prefs.save("camframe", on));
}

// The CamFrame download (TOOLS-555): which computer this is, with a Mac's chip asked for once at load (only
// Chromium browsers tell it), so the click itself opens the tab at once. The link stays on and finds CamFrame
// once it runs.
let camframeArch = "";
const camframeSays = () => ({ platform: navigator.userAgentData?.platform || navigator.platform || "", userAgent: navigator.userAgent, touch: navigator.maxTouchPoints || 0 });
if (/^Mac/i.test(camframeSays().platform)) navigator.userAgentData?.getHighEntropyValues?.(["architecture"]).then((v) => { camframeArch = v.architecture || ""; }, () => {});

// Not found: the bar button's tip is only a "Download CamFrame" link to the newest CamFrame for this computer
// (TOOLS-555), centred right above the button; a click on the button itself stays the switch. The tip is a
// popover so the pointer can move onto the link and Tab can reach it: it shows after the other tips' 300 ms on hover, at once on keyboard focus,
// and goes once neither the pointer nor focus is on the button or the tip (a short wait lets the pointer cross the gap).
// A touch screen has no hover: there the first tap while not found shows the tip, and a tap with it open is the switch.
const camframeTip = $("#camframe-tip");
const camframeTipLink = camframeTip.querySelector("a");
camframeTipLink.prepend(CAMFRAME_DOWNLOAD_LINK); // before the screen-reader-only " (opens in a new tab)"
camframeTipLink.href = CAMFRAME_RELEASES;
// The button's description: the tip's words without the link's new-tab words, as the button itself opens no tab.
const camframeTipSays = $("#camframe-tip-says");
camframeTipSays.textContent = CAMFRAME_DOWNLOAD_LINK;
camframeTip.shownBy = camframeBarBtn; // where place() puts it without anchor positioning
let camframeTipTimer = 0;
const CAMFRAME_TIP_SHOW_MS = 300; // the bar's other tips wait as long: transition-delay: 300ms on .dock-btn:hover::after in page.html
const CAMFRAME_TIP_HIDE_MS = 200; // time to move the pointer from the button onto the tip's link
const fineHover = matchMedia("(hover: hover) and (pointer: fine)");
const camframeTipHeld = () => camframeBarBtn.matches(":hover, :focus-visible") || camframeTip.matches(":hover, :focus-within");
// The pointer or keyboard focus already on the button (a touch screen's left-over :hover does not count).
const camframeTipWanted = () => camframeBarBtn.matches(":focus-visible") || (fineHover.matches && camframeBarBtn.matches(":hover"));
function showCamframeTip(wait) {
  clearTimeout(camframeTipTimer);
  camframeTipTimer = setTimeout(() => {
    // Not over an open popover (Look, files…): it would cover that popover's rows and steal its first Esc.
    if (camframe.state !== "lost" || camframeTip.matches(":popover-open") || document.querySelector(".pop:popover-open")) return;
    camframeTipLink.href = camframeDownloadUrl(camframeComputer({ ...camframeSays(), arch: camframeArch }), live);
    camframeTip.showPopover();
    if (!anchored) place(camframeTip, camframeBarBtn);
  }, wait);
}
function hideCamframeTip() {
  clearTimeout(camframeTipTimer);
  if (!camframeTip.matches(":popover-open")) return;
  const back = camframeTip.contains(document.activeElement);
  camframeTip.hidePopover();
  if (back) camframeBarBtn.focus({ preventScroll: true });
}
function letGoCamframeTip() {
  clearTimeout(camframeTipTimer);
  camframeTipTimer = setTimeout(() => { if (!camframeTipHeld()) hideCamframeTip(); }, CAMFRAME_TIP_HIDE_MS);
}
camframeBarBtn.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") showCamframeTip(CAMFRAME_TIP_SHOW_MS); });
// Focus coming back from the tip (Esc, or its link used) does not open it again.
camframeBarBtn.addEventListener("focus", (e) => { if (camframeBarBtn.matches(":focus-visible") && !camframeTip.contains(e.relatedTarget)) showCamframeTip(0); });
camframeTip.addEventListener("pointerenter", () => clearTimeout(camframeTipTimer));
for (const el of [camframeBarBtn, camframeTip]) {
  el.addEventListener("pointerleave", letGoCamframeTip);
  el.addEventListener("focusout", letGoCamframeTip);
}
// Esc closes the tip wherever focus is (hovered open with focus elsewhere too), and only the tip: the cue box's Esc
// (Skip) waits for the next press.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !camframeTip.matches(":popover-open")) return;
  e.preventDefault();
  e.stopPropagation();
  hideCamframeTip();
}, true);
// A tap or click anywhere else closes it (a touch screen has no pointer leaving).
document.addEventListener("pointerdown", (e) => {
  if (camframeTip.matches(":popover-open") && !camframeTip.contains(e.target) && !camframeBarBtn.contains(e.target)) hideCamframeTip();
});
camframeTipLink.addEventListener("click", () => setTimeout(hideCamframeTip));

// CamFrame's row in the files popover (under "Saves to", TOOLS-541) says how the link is doing: a status word, a dot that
// blinks while looking or reconnecting and is green when connected, and the switch's name and
// title. Connected (not after a reconnect) and not found are read out once.
const CAMFRAME_SAYS = {
  off: "CamFrame link: off",
  looking: "CamFrame link: looking for CamFrame",
  reconnecting: "CamFrame link: reconnecting",
  on: "CamFrame link: connected",
  lost: "CamFrame link: not found",
};
// The same in a word beside the switch.
const CAMFRAME_STATUS = { off: "Off", looking: "Looking…", reconnecting: "Reconnecting…", on: "Connected", lost: "Not found" };
// The bar button's dot (the states Follow my voice and the main screen use).
const CAMFRAME_DOT = { off: "off", looking: "busy", reconnecting: "busy", on: "on", lost: "warn" };
// A link's row (OBS's in its popover, CamFrame's in the files popover): its dot green when connected, blinking while it looks.
function drawLinkRow(btn, state, words) {
  const row = btn.closest(".row");
  row.classList.toggle("ok", state === "on");
  row.classList.toggle("busy", state === "looking" || state === "connecting" || state === "reconnecting");
  row.querySelector(".s").textContent = words;
}
const CAMFRAME_LOST_HELP =". Open CamFrame and turn on Prompter link in its Scenes settings. Chrome may ask once to let this page reach apps on this device: allow it.";
function drawCamframe() {
  const was = camframeBtn.dataset.state;
  const name = CAMFRAME_SAYS[camframe.state];
  camframeBtn.dataset.state = camframe.state;
  camframeBtn.setAttribute("aria-pressed", String(camframe.on));
  camframeBtn.setAttribute("aria-label", name);
  camframeBtn.title = camframe.state === "lost" ? name + CAMFRAME_LOST_HELP : name;
  camframeBtn.textContent = camframe.on ? "Turn off" : "Turn on";
  // With OBS off, Saves to takes room on a touch screen only while CamFrame is on: the line makes room or takes it back.
  if (recWrap.hasAttribute("data-camframe") !== camframe.on) {
    const room = recRoom();
    recWrap.toggleAttribute("data-camframe", camframe.on);
    if (recRoom() !== room) { setLine(lineFrac); updateActive(); }
  }
  drawLinkRow(camframeBtn, camframe.state, CAMFRAME_STATUS[camframe.state]);
  // The bar's button shows the same on its dot: blinking while it looks, green connected, orange not found.
  camframeBarBtn.dataset.state = CAMFRAME_DOT[camframe.state];
  // Not found: the tip is one short line with a Download CamFrame link (TOOLS-555, camframeTip above); the files
  // popover keeps the longer help.
  const lost = camframe.state === "lost";
  camframeBarBtn.setAttribute("aria-pressed", String(camframe.on));
  camframeBarBtn.setAttribute("aria-label", name);
  camframeBarBtn.dataset.tip = name; // not found, the tip popover stands in for it
  if (lost) {
    camframeBarBtn.setAttribute("aria-describedby", camframeTipSays.id);
    if (was !== "lost" && camframeTipWanted()) showCamframeTip(0); // the pointer or focus was already on the button
  } else {
    camframeBarBtn.removeAttribute("aria-describedby");
    hideCamframeTip();
  }
  showCueMenu();
  // Not again when it comes back from a missed check or two (reconnecting).
  if (was !== camframe.state && ((camframe.state === "on" && was !== "reconnecting") || camframe.state === "lost")) setStatus(`${name}.`);
}

// ---------- The record light (OBS) ----------
// Each take OBS records lands in its scene's folder, named after the scene and the take
// (takeName in src/obs.mjs). The takes and the best one are kept on this device per script
// (STORED.takes), counted once OBS has started the take, so a reload while recording never
// gives the next take the same name. OBS's trouble shows in words on the light itself and
// never stops the scrolling.
const OBS_SAYS = {
  off: "OBS link: off",
  connecting: "OBS link: connecting",
  reconnecting: "OBS link: reconnecting",
  on: "OBS link: connected",
  lost: "OBS link: OBS not found",
  password: "OBS link: OBS asks for its password",
  wrong: "OBS link: OBS password wrong",
  blocked: "OBS link: the browser blocked it",
};
const OBS_LIGHT = {
  connecting: "Connecting to OBS…",
  reconnecting: "Reconnecting to OBS…",
  lost: "OBS not found",
  password: "OBS password needed",
  wrong: "OBS password wrong",
  blocked: "Browser blocked OBS",
};
const OBS_PROBLEM = { start: "OBS didn’t start recording", stop: "OBS didn’t stop recording" };
// The OBS address the page looks for, as the person reads it in OBS's Show Connect Info.
const obsAt = () => `${obsHere().host}:${obsHere().port}`;
// What to do when OBS is not found (TOOLS-541): where the page looked, then OBS's own switch and address.
const obsLostHelp = () => ` at ${obsAt()}. In OBS, open Tools, WebSocket Server Settings, tick Enable WebSocket server, and check the IP and port under Show Connect Info. If OBS is on another computer, type its address by the OBS dot.`;
const OBS_BLOCKED_HELP = ". The browser stopped this page from reaching OBS. In Chrome or Edge: click the icon left of the web address, open Site settings, allow Local network access, then click the light. Other browsers may not allow it: use Chrome or Edge.";
const OBS_PASSWORD_HELP = ". Type the password from OBS (Tools, WebSocket Server Settings, Show Connect Info) by the OBS dot.";
// What to do, after the trouble's name, for the trouble the page is in (none when there is nothing to do).
const obsHelp = (why) => (why === "lost" ? obsLostHelp() : why === "blocked" ? OBS_BLOCKED_HELP : why === "password" || why === "wrong" ? OBS_PASSWORD_HELP : "");
// The words beside OBS's switch in its popover.
const OBS_STATUS = {
  off: "Off", connecting: "Connecting…", reconnecting: "Reconnecting…", on: "Connected",
  password: "Needs its password", wrong: "Password wrong", blocked: "Blocked by the browser",
};
const obsStatus = (why) => (why === "lost" ? `Not found at ${obsAt()}` : OBS_STATUS[why]);
// The take book lives on this device. When the browser will not keep it, this session holds it, so two
// takes never share a name (it is said once that the numbers will not last past a reload).
let takesMemo = null;
let takesUnsaved = false;
const takesBook = () => takesMemo || readTakes(store.get(STORED.takes));
function saveTakes(book) {
  const kept = store.set(STORED.takes, JSON.stringify(book));
  takesMemo = kept ? null : book;
  if (!kept && !takesUnsaved) setStatus("Take numbers can’t be saved on this device; they last until the page is closed.");
  takesUnsaved = !kept;
}
const sceneSay = (scene) => (scene.number ? `scene ${scene.number}` : scene.words || scene.tag);
// The scene at the reading line, and this script's mark in the take memory.
function sceneHere() {
  const s = scripts.now.sections[Math.max(0, scripts.now.active)];
  return s ? sceneOf(s.title) : null;
}
const videoHere = () => videoKey(scripts.now.sections.map((s) => s.title));
// The takes' top folder (TOOLS-499): the script's # Title, else its name (the file it came from, or the
// title its agent gave), else its first part (recordingName); `scenes` only with no script. A name typed in
// the files popover takes its place for this script (STORED.folderNames, by videoHere). Take numbers, the
// picked take and the best one are kept per project and scene (folderKey).
function folderNames() {
  try {
    const names = JSON.parse(store.get(STORED.folderNames) || "{}");
    return names && typeof names === "object" && !Array.isArray(names) ? names : {};
  } catch { return {}; }
}
const agentProject = () => projectOf(recordingName(scripts.now.text, scripts.now.name));
const folderTyped = () => (isEmpty() ? "" : projectOf(String(folderNames()[videoHere()] || "")).replace(/^scenes$/, ""));
const projectHere = () => folderTyped() || agentProject();
const folderHere = (scene) => folderKey(projectHere(), scene.base);

/** Keep the folder name typed for this script, cleaned of what a folder name cannot hold; empty or the agent's own goes back to the agent's. */
function keepFolderName(value) {
  const names = folderNames();
  const clean = String(value).trim().replace(/[\\/:*?"<>|]/g, "-");
  const typed = clean && projectOf(clean);
  if (typed && typed !== NO_PROJECT && typed !== agentProject()) names[videoHere()] = clean;
  else delete names[videoHere()];
  if (Object.keys(names).length) store.set(STORED.folderNames, JSON.stringify(names));
  else store.del(STORED.folderNames);
}

// The star also shows while the pointer is over the scene it is for (the one at the reading line).
// Leaving the record light into that scene holds it back until the pointer moves to another scene or
// leaves the script, so the star never outlives "Saves to"; a fresh visit to the scene shows it again.
let hoverSec = -1;
let heldSec = -1;
function setNear() {
  recWrap.classList.toggle("near", !recStar.hidden && hoverSec === Math.max(0, scripts.now.active) && heldSec !== hoverSec);
}
recWrap.addEventListener("pointerleave", () => { heldSec = Math.max(0, scripts.now.active); setNear(); });
main.addEventListener("pointerover", (e) => {
  const sec = e.target.closest(".section");
  hoverSec = sec ? Number(sec.dataset.i) : -1;
  if (sec && hoverSec !== heldSec) heldSec = -1;
  setNear();
});
main.addEventListener("pointerleave", () => { hoverSec = -1; heldSec = -1; setNear(); });

function drawRecord() {
  const state = obs.state;
  // CamFrame's pattern: blinking while connecting, lit when connected (red while OBS records),
  // a quiet crossed-out icon when OBS is not found or wants its password.
  const was = obsBtn.dataset.state;
  // Why, in the words shown: not found because the browser blocked the page reads as blocked (TOOLS-541).
  const why = obsReason(obs, obsAccessNow);
  const name = OBS_SAYS[why];
  obsBtn.dataset.state = state;
  obsBtn.dataset.recording = String(state === "on" && obs.recording);
  obsBtn.setAttribute("aria-pressed", String(obs.on));
  obsBtn.setAttribute("aria-label", name);
  obsBtn.title = name + obsHelp(why);
  obsBtn.textContent = obs.on ? "Turn off" : "Turn on";
  obsAddr.hidden = !obs.on;
  obsPass.hidden = !obs.on;
  drawLinkRow(obsBtn, state, obsStatus(why));
  // The dot beside the record light: grey when off, blinking while it connects, green once connected.
  obsDot.dataset.state = state === "on" ? "on" : state === "connecting" || state === "reconnecting" ? "busy" : "off";
  obsDot.setAttribute("aria-label", name);
  drawMark();
  // Read out once: connected (not when it comes back from a missed try nobody heard about), not found
  // and the password troubles. A fresh connect (turned on, a password typed) says connected again. The reason
  // can change with the same state (the browser says no while OBS is not found): that is read out too, once.
  if (was !== state) {
    if (state === "on") { askObsDir(); askAddOn(); }
    if (state !== "on") { addOnHere = null; addOnAsk++; } // asked again once OBS is back
    if (state === "off") { obsDir = null; obsDirAsk++; }
    if (state === "off" || state === "connecting") obsTold = "";
  }
  if ((was !== state || obsTold) && obsTold !== why && ["on", "lost", "password", "wrong", "blocked"].includes(why)) {
    obsTold = why;
    obsJustSaid = `${name}.`;
    setTimeout(() => { obsJustSaid = ""; }, 0);
    setStatus(obsJustSaid);
  }

  if (recOn() !== obs.on) { recWrap.toggleAttribute("data-off", !obs.on); placeCamframeRow(); setLine(lineFrac); updateActive(); } // the line makes room for the light, or takes its place back; the same row stays at it
  const scene = sceneHere();
  if (recRail.hidden !== (!obs.on || !scene)) {
    // On a phone the rail's strip narrows the script and long lines wrap again: the line at the reading line stays put.
    // Where a width step sits changes with the strip too (TOOLS-512); after this script has run, as this can come at start-up.
    const set = () => { recRail.hidden = !obs.on || !scene; queueMicrotask(showWidth); };
    if (isEmpty()) set(); else { keepPlace(set); updateActive(); }
  }
  drawFiles(); // "Saves to" under the light, and the files popover when it is open
  if (!obs.on) { clearInterval(recTimer); recTimer = 0; if (scenesPage.open) scenesPage.close(); return; }
  if (!scene && scenesPage.open) scenesPage.close();
  const video = scene && videoHere();
  const folder = scene && folderHere(scene);
  const book = takesBook();
  const counts = scene ? takesFor(book, video, folder) : { takes: [], best: 0 };
  const next = scene ? nextTake(book, folder) : 1; // above every take of this folder, also from another script
  // Red, the timer and "Recording" only once OBS itself says it records (the link's `recording`).
  const recording = state === "on" && obs.recording;
  // OBS took a take's start and has not said it records yet: the light waits, dim, and says Starting.
  const taken = state === "on" && !recording && Boolean(obs.pending);
  // R while a take is starting: it says Stopping at once (no timer), and the take stops or is called off once OBS answers.
  const calledOff = state === "on" && Boolean(obs.starting) && obs.calledOff;
  const stopping = ((recording || taken) && obs.stopping) || calledOff;
  const starting = !stopping && (taken || (state === "on" && !recording && Boolean(obs.starting)));
  const trouble = state !== "on" ? OBS_LIGHT[why] : (!recording || obs.problem === "stop") && OBS_PROBLEM[obs.problem];
  const view = takeView(counts, scene ? picked[folder] : 0, false, next);
  const mine = recording ? (obs.take ? takeOf.get(obs.take) : null) : taken ? takeOf.get(obs.pending) : calledOff ? takeOf.get(obs.starting) : null;
  const waiting = obs.starting && !calledOff ? takeOf.get(obs.starting) : null; // the take being started, or the next one waiting for the stop before
  // A stop asked while OBS is out of reach waits for it: the light says so before the trouble. Also for
  // a take OBS has not said it began (`pending`) and one whose start OBS never answered (`maybe`): OBS
  // may be recording it.
  const held = state !== "on" && obs.stopping;
  const heldTake = held ? takeOf.get(obs.take || obs.pending || obs.maybe) : null;
  const shown = held ? `Stopping… ${trouble}` : trouble;
  // A start OBS has not answered, or took and has not begun after the usual wait, on a connection
  // still up: the take keeps its name in OBS and may still begin, so R calls it off first (see toggleTake).
  const unanswered = state === "on" && !recording && !obs.stopping && (obs.maybe || obs.pending) ? takeOf.get(obs.maybe || obs.pending) : null;
  // A stop asked for a take OBS has not begun ("stopping-early") shows no timer: nothing recorded yet.
  recLight.dataset.state = trouble ? "trouble" : stopping ? (recording ? "stopping" : "stopping-early") : recording ? "recording" : starting ? "starting" : "idle";
  recTag.textContent = shown || (stopping ? "Stopping…" : starting ? "Starting…" : scene ? `${scene.tag} · T${view.take}` : "");
  const label = (held ? `Stopping${heldTake ? ` ${heldTake.say}, take ${heldTake.take}` : ""} once OBS is back. ` : "")
    + (state === "password" || state === "wrong" ? `${trouble}. Type it by the OBS dot`
    : state === "connecting" || state === "reconnecting" ? trouble
    : trouble && unanswered ? `${trouble} yet. Call off take ${unanswered.take} of ${unanswered.say}`
    : trouble ? `${trouble}. Try again` // not found, or OBS refused the click
    : stopping && waiting ? `Stopping${mine ? ` ${mine.say}, take ${mine.take}` : ""}. Take ${waiting.take} of ${waiting.say} starts once it has stopped. Call it off`
    : stopping ? `Stopping${mine ? ` ${mine.say}, take ${mine.take}` : ""}. ${scene ? `Record ${sceneSay(scene)}, take ${next}` : "Record"}`
    : recording ? (mine ? `Recording ${mine.say}, take ${mine.take}. Stop` : "OBS is recording. Stop")
    : starting ? `Starting${mine || waiting ? ` ${(mine || waiting).say}, take ${(mine || waiting).take}` : ""}: waiting for OBS to say it records. Stop`
    : scene ? `Record ${sceneSay(scene)}, take ${next}` : "Record");
  recLight.setAttribute("aria-label", label);
  recLight.title = obsHelp(why) ? shown + obsHelp(why) : `${label} (R)`;
  // The timer runs while OBS records; the scene and take come back once it stops.
  if (recording && !recTimer) recTimer = setInterval(drawTime, 1000);
  if (!recording && recTimer) { clearInterval(recTimer); recTimer = 0; }
  drawTime();
  // The star: once the scene has a take and nothing records.
  const star = recording || taken || (state === "on" && obs.starting) || !scene ? "none" : view.star; // OBS's trouble never keeps the best take from being chosen
  recStar.hidden = star === "none";
  recStar.toggleAttribute("data-best", star === "on"); // a plain button, named for what it does: a star is moved, never taken off
  recStar.firstElementChild.textContent = star === "on" ? "★" : "☆";
  if (scene) {
    const starName = star === "on" ? `Take ${view.take} is the best of ${sceneSay(scene)}` : `Make take ${view.take} the best of ${sceneSay(scene)}`;
    recStar.setAttribute("aria-label", starName);
    recStar.title = starName;
  }
  setNear();
  drawRail(book, video);
  if (scenesPage.open) drawScenes(book, video);
}

function drawTime() {
  if (obs.stopping) return; // the time stands still while OBS finishes the file
  recTime.textContent = clockText(obs.recording ? Date.now() - obs.since : 0);
}

// The rail's first button opens the Scenes page.
const RAIL_ALL = `<button class="rail-all" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>All scenes</button>`;

// The rail: each scene with a dot per take (gold: the best; the one shown is bigger). Drawn again
// only when something changed, and the focused button keeps its focus.
let railDrawn = "";
function drawRail(book, video) {
  const current = Math.max(0, scripts.now.active);
  const project = projectHere();
  const html = sceneTakes(scripts.now.sections, project, book, video).map((t) => {
    const { i, scene, folder } = t;
    const view = takeView(t, picked[folder], false);
    const say = sceneSay(scene);
    const dots = t.takes.map((n) => {
      return `<button class="rail-take" type="button" data-i="${i}" data-take="${n}" data-best="${t.best === n}" aria-pressed="${view.take === n}" aria-label="${esc(say)}, take ${n}${t.best === n ? ", the best" : ""}"></button>`;
    }).join("");
    const takes = t.takes.length ? `, ${t.takes.length} take${t.takes.length === 1 ? "" : "s"}` : "";
    return `<div class="rail-scene"><button class="rail-go" type="button" data-i="${i}" aria-current="${i === current}" aria-label="Go to ${esc(say)}${takes}" title="${esc(scripts.now.sections[i].title)}">${esc(scene.tag)}</button>${dots}</div>`;
  }).join("");
  if (railDrawn === html) return;
  const focused = recRail.contains(document.activeElement) && document.activeElement !== recRail ? document.activeElement : null;
  const key = focused && (focused.dataset.i === undefined ? `.${focused.className}` : `.${focused.className}[data-i="${focused.dataset.i}"]${focused.dataset.take ? `[data-take="${focused.dataset.take}"]` : ""}`);
  recRail.innerHTML = RAIL_ALL + html;
  railDrawn = html;
  if (key) recRail.querySelector(key)?.focus();
}

// The Scenes page (TOOLS-498): a row per scene with its tag, name, a dot per take (gold: the best), the
// count and the best take, or a dash before the first. Drawn again only when something changed; the
// focused row keeps its focus.
let scenesDrawn = "";
function drawScenes(book = takesBook(), video = videoHere()) {
  const current = Math.max(0, scripts.now.active);
  const project = projectHere();
  let total = 0;
  const html = sceneTakes(scripts.now.sections, project, book, video).map((t) => {
    const { i, scene } = t;
    const n = t.takes.length;
    total += n;
    const name = scene.number ? scene.words : "";
    // A scene with no number ("INTRO", "BEHIND THE SCENES") has no tag of its own: its whole name takes both columns.
    const head = scene.number ? `<span class="scene-tag">${esc(scene.tag)}</span><span class="scene-name">${esc(name)}</span>` : `<span class="scene-tag scene-whole">${esc(scene.words || scene.tag)}</span>`;
    const count = `${n} take${n === 1 ? "" : "s"}`;
    const takes = n
      ? `${t.takes.map((k) => `<span class="scene-dot"${t.best === k ? " data-best" : ""}></span>`).join("")}<span class="scene-count">${count}</span>${t.best ? `<span class="scene-best">★ T${t.best}</span>` : ""}`
      : `<span class="scene-none">—</span>`;
    const label = `Go to ${sceneSay(scene)}${name ? `, ${name}` : ""}: ${n ? `${count}${t.best ? `, the best is take ${t.best}` : ""}` : "no takes yet"}`;
    return `<li><button class="scene-row" type="button" data-i="${i}" aria-current="${i === current}" aria-label="${esc(label)}">${head}<span class="scene-takes">${takes}</span></button></li>`;
  }).join("");
  const scenes = scripts.now.sections.length;
  $(".scenes-sum").textContent = `${scenes} scene${scenes === 1 ? "" : "s"} · ${total} take${total === 1 ? "" : "s"}`;
  if (scenesDrawn === html) return;
  const focused = scenesList.contains(document.activeElement) ? document.activeElement.dataset.i : null;
  scenesList.innerHTML = html;
  scenesDrawn = html;
  if (focused !== null) scenesList.querySelector(`[data-i="${focused}"]`)?.focus();
}

// Closed from the keyboard (Esc, or Enter on a row or Close), focus goes to the record light, as Esc on the
// rail does; closed by a click or a tap, nothing keeps focus, so the rail closes.
let scenesKeyed = false;
function openScenes() {
  scenesDrawn = "";
  drawScenes();
  scenesPage.showModal();
  scenesList.querySelector('[aria-current="true"]')?.focus();
}
function closeScenes(keyed) {
  scenesKeyed = keyed;
  scenesPage.close();
}

// The files popover (TOOLS-499): the recordings folder as it fills, a folder per scene with its takes (the
// best first, with its 0-), and the best-takes.md beside them. The names are the ones OBS is given; the OBS
// add-on puts the 0- on the best take's files and writes best-takes.md (TOOLS-500, ADR 0011).
let filesFresh = ""; // "folder:take" of a take just recorded by a click: its row comes in once
let flashed = new Set(); // "folder:take" and "md:i", for a moment after the star moved
let flashTimer = 0;
let filesDrawn = "";
let mdDrawn = "";

const whenText = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** The open script's scenes with their takes in this project, in script order. */
function filesScenes(project = projectHere(), book = takesBook(), video = videoHere()) {
  return sceneTakes(scripts.now.sections, project, book, video);
}

// What the files list says of a take that has not ended: OBS may still write it, or it was left at another OBS
// address, so nobody here can say (its star is free then).
const STILL_WRITING = "OBS still writing…";
function takeSays(project, base, take) {
  const [name] = [...takeOf].find(([, t]) => t.project === project && t.scene === base && t.take === take && t.counted !== false) || [];
  return !name ? "" : obs.elsewhere(name) ? "Not confirmed by OBS" : STILL_WRITING;
}

function drawFiles() {
  const project = projectHere();
  const mine = Boolean(folderTyped());
  const scene = sceneHere();
  const book = takesBook();
  const video = videoHere();
  // "Saves to" under the record light, and the path of the next take at the top of the popover.
  const next = scene ? nextTake(book, folderHere(scene)) : 1;
  const sep = obsDir && obsDir.includes("/") && !obsDir.includes("\\") ? "/" : "\\";
  savesV.textContent = scene ? `${project}${sep}${scene.base}` : project;
  savesSrc.textContent = mine ? "· changed by you" : "· from your agent";
  savesSrc.classList.toggle("mine", mine);
  // A narrow window shows only the folder: its name for screen readers still says what it is.
  $("#saves-btn").setAttribute("aria-label", `Saves to ${savesV.textContent} ${savesSrc.textContent}`);
  if (!filesPop.matches(":popover-open")) return;
  const root = obsDir ? takesPlace(obsDir, project).replace(/[\\/]+$/, "") : "";
  fpPath.innerHTML = `${root ? `${esc(root.slice(0, root.length - project.length))}` : ""}<b>${esc(project)}</b>${scene ? `${sep}${esc(scene.base)}${sep}${esc(takeFile(scene.base, next))}` : ""}`;
  if (document.activeElement !== folderInput) folderInput.value = project;
  nameSrc.textContent = mine ? "Changed by you" : "Sent by your agent";
  nameSrc.classList.toggle("mine", mine);
  nameReset.hidden = !mine;

  const current = Math.max(0, scripts.now.active);
  const scenes = filesScenes(project, book, video);
  const out = [`<div class="dir">${esc(root ? `${root}${sep}` : `${project}${sep}`)}</div>`, `<div class="f md-file">best-takes.md</div>`];
  for (const s of scenes) {
    out.push(`<div class="dir${s.i === current ? " cur" : ""}" id="dir-${s.i}">&nbsp;&nbsp;${esc(s.scene.base)}${sep}</div>`);
    if (!s.takes.length) { out.push(`<div class="f"><span></span><span class="nm">no takes yet</span><span></span></div>`); continue; }
    const rows = [...s.takes].sort((a, b) => (b === s.best) - (a === s.best) || a - b);
    for (const t of rows) {
      const key = `${s.folder}:${t}`;
      const best = t === s.best;
      const st = takeSays(project, s.scene.base, t);
      const busy = st === STILL_WRITING;
      const file = esc(takeFile(s.scene.base, t));
      out.push(`<div class="f${best ? " best" : ""}${busy ? " busy" : ""}${flashed.has(key) ? " flash" : ""}${filesFresh === key ? " new" : ""}">`
        + `<button class="star" type="button" data-s="${s.i}" data-t="${t}" aria-pressed="${best}"${busy ? " disabled" : ""} aria-label="${best ? `Take ${t} is the best of ${esc(sceneSay(s.scene))}` : `Make take ${t} the best of ${esc(sceneSay(s.scene))}`}">${best ? "★" : "☆"}</button>`
        + `<span class="nm">${best ? `<b>${BEST_MARK}</b>` : ""}${file}</span><span class="st">${st}</span></div>`);
    }
  }
  const html = out.join("");
  if (filesDrawn !== html) {
    const focused = filesList.contains(document.activeElement) ? document.activeElement : null;
    const key = focused?.dataset.s !== undefined ? `.star[data-s="${focused.dataset.s}"][data-t="${focused.dataset.t}"]` : "";
    filesList.innerHTML = html;
    filesDrawn = html;
    if (key) filesList.querySelector(key)?.focus();
  }
  if (filesFresh && html.includes(" new\"")) filesFresh = ""; // comes in once

  const when = bestUpdated(book, video); // the same time the add-on is sent, so the preview matches the file
  const md = bestTakesText(project, scenes, when ? whenText(when) : "").split("\n");
  // The lines as best-takes.md has them: the title, Updated, a blank line, then a scene per entry (one or two lines).
  const lines = [`<span class="ln h">${esc(md[0])}</span>`, `<span class="ln">${esc(md[1])}</span>`, `<span class="ln"> </span>`];
  let at = 3;
  for (const s of scenes) {
    const n = s.best ? 2 : 1;
    lines.push(`<span class="ln${flashed.has(`md:${s.i}`) ? " flash" : ""}">${esc(md.slice(at, at + n).join("\n"))}</span>`);
    at += n;
  }
  const mdHtml = lines.join("");
  if (mdDrawn !== mdHtml) { mdEl.innerHTML = mdHtml; mdDrawn = mdHtml; }
}

/** The list opens at the scene at the reading line. */
function scrollFilesTo() {
  const d = $(`#dir-${Math.max(0, scripts.now.active)}`);
  if (d) filesList.scrollTop = d.offsetTop - filesList.offsetTop - 8;
}

/** The star in the files list: that take becomes the scene's best, the OBS add-on is told, and the rows and best-takes.md flash once it has been. */
async function starFile(i, take) {
  const section = scripts.now.sections[i];
  if (!section) return;
  const scene = sceneOf(section.title);
  const video = videoHere();
  const project = projectHere();
  const folder = folderKey(project, scene.base);
  const book = takesBook();
  const was = takesFor(book, video, folder).best;
  if (was === take) return;
  const keys = [`${folder}:${take}`, ...(was ? [`${folder}:${was}`] : [])];
  saveTakes(starTake(book, video, folder, take, Date.now()));
  drawRecord();
  drawFiles();
  setStatus(`Take ${take} is the best of ${sceneSay(scene)}.`);
  const sent = await sendFavourites(scene.base);
  if (!sent || !prefs.read("bestMark")) return; // the moved files flash only once OBS has the star (Plain picked meanwhile: none sent)
  clearTimeout(flashTimer);
  flashed = new Set([...keys, ...(sent === true ? [`md:${i}`] : [])]); // best-takes.md's line only once OBS has its text
  drawFiles();
  flashTimer = setTimeout(() => { flashed = new Set(); drawFiles(); }, 1400);
}

/** Start a take of the scene at the reading line, or stop the one recording. `fresh`: started by a click, so its row in the files list comes in. */
async function toggleTake(fresh = false) {
  const up = obs.state === "on";
  // The stop comes first, whatever the connection: a take of ours stops also while OBS is out of reach
  // (the link holds the stop until OBS is back). A take still starting stops once it has started. While
  // one is stopping, the next take may start: it waits until OBS has stopped. A take whose start OBS
  // never answered (`maybe`) may be recording, so it is stopped the same way, and so is one OBS took and
  // has not said it began (`pending`: stopped once OBS has begun it, called off if OBS never does).
  if (obs.starting || (!obs.stopping && ((obs.recording && (up || obs.take)) || obs.pending || obs.maybe))) {
    const mine = takeOf.get(obs.starting || obs.take || obs.pending || obs.maybe); // a take waiting on the stop before is the one called off
    if (mine) mine.stop = true; // read out once OBS has stopped it (the link's ended)
    const stopped = obs.stop();
    if (up) {
      if (await stopped && !mine) {
        await obs.whenStopped();
        if (obs.on && !obs.recording) setStatus("OBS stopped recording."); // the link turned off meanwhile leaves OBS as it is: nothing to say
      }
      return;
    }
    // OBS is out of reach: the light says the stop waits, and the click goes on to look for OBS again.
    if (obs.stopping) setStatus(`Stopping${mine ? ` ${mine.say}, take ${mine.take}` : ""} once OBS is back.`);
  }
  if (obs.state === "lost") { obs.retry(); return; }
  if (obs.state === "password" || obs.state === "wrong") { askObsPassword(); return; }
  // Not on (also the moment after a reconnect while OBS's first answer is on its way): no new take, and
  // a recording begun in OBS itself is not stopped from here until OBS has said it still records.
  if (!up) return;
  const scene = sceneHere();
  if (!scene) return;
  const video = videoHere();
  const project = projectHere();
  const folder = folderKey(project, scene.base);
  let take = nextTake(takesBook(), folder); // above every take of this folder, also from an older version of the script
  let name = takeName(scene, take, project);
  takeOf.set(name, { say: sceneSay(scene), take, video, base: folder, project, scene: scene.base, file: scripts.now.name, counted: false, fresh });
  // Picked again in OBS's naming turn: another tab's take of this folder may have been counted while this one waited.
  const again = () => {
    const fresh = nextTake(takesBook(), folder);
    if (fresh <= take) return name;
    const t = takeOf.get(name);
    takeOf.delete(name);
    take = fresh;
    name = takeName(scene, take, project);
    if (t) takeOf.set(name, { ...t, take });
    return name;
  };
  const starting = obs.start(name, again);
  if (obs.stopping && obs.starting === name) setStatus(`Take ${take} of ${sceneSay(scene)} starts once the take before has stopped.`);
  const started = await starting;
  const t = takeOf.get(name);
  if (!started) {
    if (!t?.counted) takeOf.delete(name);
    if (t?.stop && !t.counted) setStatus("Take called off."); // stopped before OBS was asked to record
    return;
  }
  drawRecord(); // "Recording …" is read out by sayTake, once OBS says it records
}

// Read out once per take, and never from the click alone: that OBS records it (once OBS says so), or
// that OBS, asked after the usual wait, has not begun it.
let saidTake = "";
function sayTake() {
  const on = obs.recording && obs.take;
  const late = !on && obs.problem === "start" && obs.pending;
  const key = on ? `on ${on}` : late ? `late ${late}` : "";
  if (!key || key === saidTake) return;
  saidTake = key;
  const t = takeOf.get(on || late);
  if (!t || t.stop) return; // a stop was asked meanwhile: its own words follow
  setStatus(on ? `Recording ${t.say}, take ${t.take}.` : `OBS didn’t start recording ${t.say}, take ${t.take}, yet.`);
}

// Counted once OBS may have recorded under its name (the link says when): the newest take carries the
// star until another is chosen, and a reload never reuses the name.
function countTake(name) {
  const t = takeOf.get(name);
  if (!t || t.counted) return;
  t.counted = true;
  delete picked[t.base];
  if (t.fresh) filesFresh = `${t.base}:${t.take}`;
  saveTakes(addTake(takesBook(), t.video, t.base, Date.now(), t.take, t.file));
  drawRecord();
  // The newest take is the favourite now: the OBS add-on moves the 0- to it once OBS has finished its file.
  if (t.project === projectHere()) sendFavourites(t.scene);
  else if (obs.on && prefs.read("bestMark")) obs.markFavourite([takeName({ base: t.scene }, t.take, t.project)]);
}

// A take started here has stopped (asked here, in OBS, or found stopped after a reconnect): read out.
// One OBS took and never began (`recorded` false) was not recorded: it is called off, or OBS gave it up.
function takeEnded(name, recorded = true) {
  const t = takeOf.get(name);
  takeOf.delete(name);
  drawRecord();
  if (!t) return;
  // OBS back (drawn just now) and the take's end in one moment: one read-out with both, as the status line keeps only the last.
  setStatus((obsJustSaid ? `${obsJustSaid} ` : "") + (recorded ? `Stopped ${t.say}, take ${t.take}.` : t.stop ? "Take called off." : `OBS didn’t start recording ${t.say}, take ${t.take}.`));
}

// A take started here stops before the reader moves to another scene (one still starting, once it has;
// one OBS has not begun yet is called off, or stopped once OBS begins it).
function stopTake() {
  if (obs.starting || (!obs.stopping && ((obs.recording && obs.take) || obs.pending || obs.maybe))) {
    const mine = takeOf.get(obs.starting || obs.pending || obs.maybe);
    if (mine) mine.stop = true; // a take OBS never began is then read out as called off
    obs.stop();
  }
}

function starShownTake() {
  const scene = sceneHere();
  if (!scene || (obs.state === "on" && (obs.recording || obs.pending || obs.starting))) return; // as the star is drawn
  const video = videoHere();
  const folder = folderHere(scene);
  const book = takesBook();
  const { take } = takeView(takesFor(book, video, folder), picked[folder], false, nextTake(book, folder));
  saveTakes(starTake(book, video, folder, take, Date.now()));
  drawRecord();
  setStatus(`Take ${take} is the best of ${sceneSay(scene)}.`);
  sendFavourites(scene.base);
}

// The folder OBS records to (GetRecordDirectory), asked each time the link connects and the OBS or files popover opens;
// null when not known (also once the link is off). Only the latest ask's answer counts.
let obsDir = null;
let obsDirAsk = 0;
async function askObsDir() {
  const ask = ++obsDirAsk;
  const dir = await obs.recordDir();
  if (ask !== obsDirAsk || obs.state !== "on" || dir === obsDir) return;
  obsDir = dir;
  drawMark();
  drawFiles(); // the "Saves to" line follows OBS's slash style
}

// The 0- mark (TOOLS-500, ADR 0011): with "0-" chosen, the Prompter tells the favourite-take OBS add-on which
// take is each scene's favourite, with best-takes.md's text; the add-on renames the files and writes the
// file in OBS's record folder, once OBS has finished them. Plain sends nothing and leaves names as they are.
// The link keeps what could not be sent (OBS closed or out of reach) and sends it once OBS is back.
function sendFavourites(firstBase) {
  if (!obs.on || !prefs.read("bestMark") || isEmpty()) return Promise.resolve();
  const project = projectHere();
  const book = takesBook();
  const names = [];
  for (const s of scripts.now.sections) {
    const scene = sceneOf(s.title);
    const best = folderBest(book, folderKey(project, scene.base)); // shared by every script with this project and scene
    if (!best) continue;
    const name = takeName(scene, best, project);
    if (scene.base === firstBase) names.unshift(name); else names.push(name); // the scene just starred goes first
  }
  if (!names.length) return Promise.resolve();
  const when = bestUpdated(book, videoHere()); // the script's last take or star, as the files popover shows it
  return obs.markFavourite(names, { project, text: bestTakesText(project, filesScenes(project, book), when ? whenText(when) : "") });
}

// Whether the OBS add-on runs (its TechiesPrompter/AddOn time moves between two reads): true, false, or null when not known
// (the link not on). Asked each time the link connects and the files popover opens; only the latest ask counts.
let addOnHere = null;
let addOnAsk = 0;
async function askAddOn() {
  const ask = ++addOnAsk;
  const here = await obs.addOn();
  if (ask !== addOnAsk || obs.state !== "on") return;
  addOnHere = here;
  drawMark();
}

function drawMark() {
  markRow.hidden = !obs.on;
  if (!obs.on) return;
  const project = projectHere();
  const place = obsDir ? takesPlace(obsDir, project) : `${project}/`;
  markFolderEl.innerHTML = `Takes save to <b>${esc(place)}</b>.`;
  const on = prefs.read("bestMark");
  markInputs.forEach((input) => { input.checked = input.value === (on ? "on" : "off"); });
  markAddOn.hidden = !(obs.state === "on" && addOnHere === false); // only when OBS says the add-on does not run
}

// A scene from the rail or the Scenes page: a take started here stops first; a take's dot picks that take.
function goScene(i, take = 0) {
  const section = main.querySelectorAll(".section")[i];
  if (!section) return;
  // Staying on the scene (its rail name or Scenes page row while it is at the reading line) keeps a take going; another scene or take stops it.
  if (i !== scripts.now.active || take) stopTake();
  if (take) picked[folderHere(sceneOf(scripts.now.sections[i].title))] = take;
  if (i !== scripts.now.active) bringSection(section);
  drawRecord();
}
const railPress = (button) => goScene(Number(button.dataset.i), Number(button.dataset.take || 0));

function askObsPassword() {
  if (!obsPop.matches(":popover-open")) openNear("obs-pop", obsDot);
  obsPassword.focus();
}

function setObsOn(on) {
  obs.turn(prefs.save("obs", on), store.get(STORED.obsPassword) || "", obsHere().url);
  sendFavourites(); // stars given while the link was off go now
}

// The link starts over with the password and address now kept (one of them was just changed).
function obsAfresh() {
  if (!obs.on) return;
  // A take OBS took and had not begun is given up as the link starts over: the person's own change, so read
  // out as called off, never as OBS's failure.
  const given = obs.take ? null : takeOf.get(obs.pending);
  if (given) given.stop = true;
  obs.turn(true, store.get(STORED.obsPassword) || "", obsHere().url);
}

// The password stays on this device, as typed; an empty box forgets it.
function setObsPassword(value) {
  if (value) store.set(STORED.obsPassword, value); else store.del(STORED.obsPassword);
  obsAfresh();
}

// The OBS address stays on this device, as typed (TOOLS-541); an empty box goes back to this computer. One
// the page cannot use is marked on the box and kept out, so the link goes on as it was.
function setObsAddress(text) {
  const typed = String(text).trim();
  const bad = !obsAddress(typed);
  // The reason shows under the box and is tied to it only while it applies (a hidden one would still be read).
  if (bad) {
    obsAddressBox.setAttribute("aria-invalid", "true");
    obsAddressBox.setAttribute("aria-describedby", obsAddressHint.id);
  } else {
    obsAddressBox.removeAttribute("aria-invalid");
    obsAddressBox.removeAttribute("aria-describedby");
  }
  obsAddressHint.hidden = !bad;
  // Usually focus has left the box by now (Tab or a click away), so the status line reads the reason out.
  if (bad) { setStatus("OBS address not used: type an address like 192.168.1.20:4455."); return; }
  if (typed === (store.get(STORED.obsAddress) || "")) return;
  if (typed) store.set(STORED.obsAddress, typed); else store.del(STORED.obsAddress);
  watchObsAccess();
  obsAfresh();
  drawRecord(); // the words name the new address at once
}

// Chrome (142 and later) asks before a page reaches apps on this computer or the local network. Its answer
// for OBS's address is watched, so a denial reads as the browser blocking OBS rather than OBS missing. Browsers
// that do not know these permissions answer nothing, and the page says OBS was not found as before.
let obsAccessAsk = 0;
function watchObsAccess() {
  const ask = ++obsAccessAsk;
  const names = obsAccess(obsHere().host);
  const states = {};
  const settle = () => {
    if (ask !== obsAccessAsk) return; // the address changed since
    const now = Object.values(states).includes("denied") ? "denied" : "";
    if (now === obsAccessNow) return;
    obsAccessNow = now;
    drawRecord();
  };
  if (obsAccessNow) { obsAccessNow = ""; drawRecord(); }
  for (const name of names) {
    let asked;
    try { asked = navigator.permissions?.query({ name }); } catch { continue; }
    asked?.then((status) => {
      if (ask !== obsAccessAsk) return;
      states[name] = status.state;
      status.onchange = () => { states[name] = status.state; settle(); };
      settle();
    }, () => {});
  }
}

function connected() { return helper.linked ? helperScreen : mainWin && !mainWin.closed; }

// Whether a main screen is open: true, false, or "cut" once its window is gone (closed, or cut off by
// its page); the bar's Main screen button and its popover follow.
function setConnected(on) {
  connectBtn.dataset.on = String(on);
  drawScreen();
}

// The bar's Main screen button and its popover (TOOLS-499, Lex's v10; TOOLS-540): off, opening, or on,
// and warn once a page did not open. The popover's line says how the pages go; only the pages that
// failed are listed by themselves, with why, a Retry and the helper's link; there is no full list of
// pages (TOOLS-556, Lex: "Remove show pages"). The popover's button opens the main screen on the screen
// the browser names. Once it is open the popover says only Main screen and Connected, with no list
// (TOOLS-552, Lex 2026-12-05: "just say main screen and then connected ... Because then we know it's
// working"). Without the helper a small Close sits next to Connected (fleet, 2026-12-05): a window
// closed by hand looks like a cut-off from here, so Close is the clean way to end it. With the helper
// there is no button.
function drawScreen() {
  const on = Boolean(connected());
  const opening = !on && helperOpening;
  const script = scripts.now;
  const pages = pagesHere().map((p) => ({ ...p, state: prepState(p) }));
  const of = pages.filter((p) => p.state !== "own");
  const open = of.filter((p) => p.state === "ready").length;
  const fails = on ? of.filter((p) => p.state === "failed") : [];
  const running = on && Boolean(prepRun);
  const n = (k) => `${k} ${k === 1 ? "page" : "pages"}`;
  screenBtn.dataset.state = !on ? (opening ? "busy" : "off") : fails.length && !running ? "warn" : "on";
  const label = !on ? (opening ? "Main screen: opening" : "Main screen: off")
    : running ? `Main screen: on, opening ${n(prepRun.of)}`
    : fails.length ? `Main screen: on, ${n(fails.length)} did not open`
    : of.length && open === of.length ? "Main screen: on, all pages open" : "Main screen: on";
  screenBtn.setAttribute("aria-label", label);
  screenBtn.dataset.tip = label; // the tooltip says it too, not only the dot's colour
  const where = screenArea()?.name ? `Open on ${screenArea().name}` : "Open";
  const says = running ? prepWords(prepRun.of, 0, true)
    : fails.length ? `${n(fails.length)} did not open` : "Connected";
  $("#screen-row").className = "row" + (on ? (fails.length && !running ? " warn" : " ok") : opening ? " busy" : "");
  $("#screen-s").textContent = on ? says : opening ? "Opening…" : connectBtn.dataset.on === "cut" ? "Closed or cut off" : "Not open";
  // Open and Close swap places; the one hiding hands its focus on (to Close, else the status words), so
  // keyboard users are not dropped to the page body.
  const closable = on && !helper.linked;
  const had = document.activeElement;
  closeBtn.hidden = !closable;
  connectBtn.hidden = on;
  if ((had === connectBtn && on) || (had === closeBtn && !closable)) (closable ? closeBtn : on ? $("#screen-s") : connectBtn).focus();
  connectBtn.textContent = where;
  connectBtn.dataset.helper = helper.linked ? "yes" : "no"; // which way the main screen opens
  const failRows = fails.map((p) => `<div class="row warn"><span class="dot"></span><span><b>${esc(p.label)}</b><span class="s">${esc(script.prepWhy.get(p.url) || "The page did not open")}</span></span><span></span></div>`).join("");
  if (failRows !== failsDrawn) $("#fail-rows").innerHTML = failsDrawn = failRows;
  $("#page-fails").hidden = !fails.length || running;
  // The helper's link once, only where the browser can take it: beside the failures when there are any,
  // else at the foot of the popover.
  const offer = !helper.linked && helperInstallable(navigator.userAgentData);
  const failLink = offer && !$("#page-fails").hidden;
  $("#fail-helper").hidden = !failLink;
  $("#screen-helper").hidden = !offer || failLink;
}
let failsDrawn = "";
for (const id of ["#fail-helper", "#screen-helper"]) $(id).href = HELPER_ZIP; // the zip's address lives in src/helper.mjs only

// The popover's Close (no helper): the main screen's window closes, with no cut-off note, and nothing
// opens by itself until the next Open, as before a first Open. Pages opened before stay opened (their
// sign-ins stay in the browser).
function closeScreen() {
  endPrep(false);
  clearInterval(screenWatch);
  try { mainWin?.close(); } catch { /* gone already */ }
  mainWin = null;
  scripts.now.shownUrl = "";
  markShown();
  hideCutNote();
  setConnected(false);
  drawNext();
  setStatus("The main screen was closed.");
}

// The helper's main screen window was closed by hand: the popover offers Open, and pages that
// come by themselves say Missed until it is open (nothing opens by itself, as before a first Open).
// Its tabs closed with it, so the next Open opens every page again.
function helperGone() {
  helperScreen = false;
  helperSeq++;
  spotAsking = false;
  sitesHeld = false;
  sitesRelease = null;
  clearTimeout(sitesTimer);
  scripts.now.shownUrl = "";
  scripts.now.prepared.clear();
  scripts.now.spotLit = null; // gone with its tab
  scripts.now.spotOn = -1; // so the spotlight at the reading line goes again once connected
  setConnected(false);
  markShown();
  drawNext();
  setStatus("The main screen was closed.");
}

// Connect with the helper: the window placement ask comes first (from this click, as without the
// helper), then the helper opens its window, on the other screen when allowed, and the page at the
// reading line goes there.
function helperConnect() {
  if (helperOpening) return;
  const asking = !screenArea() && !screensAnswered && Boolean(window.getScreenDetails);
  const answer = asking ? askScreens() : null;
  helperOpening = true;
  drawScreen();
  setStatus("");
  hideHint();
  Promise.race([answer, new Promise((done) => setTimeout(done, asking ? SCREENS_WAIT_MS : 0))])
    .then(() => helper.ask(HELPER_ASKS.open, { area: screenArea() }))
    .then((reply) => {
      helperOpening = false;
      if (!reply.ok) {
        helperScreen = false;
        setConnected(false);
        setStatus("The browser helper could not open the main screen. Reload the Prompter and try again.");
        return;
      }
      helperScreen = true;
      setConnected(true);
      setStatus("Main screen connected.");
      askSites(true);
    });
}

// The sites of the open script's spotlights (Lex, 2026-12-03: "once per site, and only for that
// script's sites"): for each spotlight, only the pages on the main screen while it is on (the link above
// its spoken block, as updateActive picks it, and any link inside that block). On Open the helper asks on the main screen about each
// site not answered yet, one at a time; that screen's page waits until none is left (each answer comes
// back here as onSites). Then the page at the reading line goes there, as without spotlights.
function spotPages(script) {
  const { sections } = script;
  return sections.flatMap((sec, s) => sec.items.flatMap((it, k) => {
    if (!it.spot) return [];
    return spotLinks(sec, k, spokenKind).flatMap((l) => {
      const at = linkAt(sections, s, l);
      return at ? [screenUrl(sections[at.s].links[at.l].url)] : [];
    });
  }));
}
// While it asks, the main screen's page waits (helperShow, the pre-open run); `showAfter` (Connect, a
// script opened), a question answered or a page held meanwhile sends the reading line's page afterwards
// (a pre-open run goes on by itself), and the spotlight at the reading line tries again. Left unanswered
// for SITES_WAIT_MS, the script goes on without it (the question stays on the main screen's waiting page until a take starts).
function askSites(showAfter = false) {
  const show = showAfter || spotAsking;
  let up = false; // the waiting page with the question was put in front
  // Ended by a take before the helper answered: an ask that came from an answer (onSites) still counts as said.
  const release = (said = !showAfter) => {
    clearTimeout(sitesTimer);
    // An answer that comes after the wait still counts: the reading line's page and spotlight again.
    const again = show || up || sitesHeld || said;
    spotAsking = false;
    sitesHeld = false;
    sitesRelease = null;
    if (!helperScreen) return;
    // Answered on the waiting page, so that page is in front now: the reading line's page goes again.
    if (said) { setStatus("Main screen connected."); scripts.now.shownUrl = ""; markShown(); }
    const at = scripts.now.anchor;
    if (again && !prepRun && at && scripts.now.sections[at.s]?.links[at.l]) showLink(at.s, at.l, false);
    if (again) { scripts.now.spotOn = -1; updateSpot(reading.look()); }
    drawNext();
  };
  const sites = spotSites(spotPages(scripts.now), location.origin);
  // Never during a take: the question would come over the page being recorded. Only an answer calls without showAfter (onSites), so it still brings the page back.
  if (!sites.length || !helperScreen || takeRuns(obs)) { release(!showAfter); return; }
  spotAsking = true;
  sitesRelease = release;
  clearTimeout(sitesTimer);
  // again (only an answer): a site whose Allow the browser refused is not asked again until the next Connect or script.
  helper.ask(HELPER_ASKS.sites, { sites, area: screenArea(), again: !showAfter }).then((reply) => {
    if (sitesRelease !== release) {
      // Ended meanwhile by a take: a question that came up anyway gives way to the page again. A newer
      // question (sitesRelease set) takes over.
      if (!sitesRelease && reply.ok && reply.asking.length) { up = true; release(false); }
      return;
    }
    if (helperScreen && reply.ok && reply.asking.length) {
      up = true;
      // The waiting page with the question is in front now, so the reading line's page goes again afterwards.
      scripts.now.shownUrl = "";
      markShown();
      setStatus("Answer the site question on the main screen.");
      drawNext();
      sitesTimer = setTimeout(() => release(false), SITES_WAIT_MS);
      return;
    }
    release(!showAfter && reply.ok);
  });
}
// A take that starts: this tab's site questions leave the main screen's waiting page (the next Connect or
// script asks again), and a question still being asked ends, so the reading line's page comes in front at
// once. Once per take, whenever the helper is linked, also with the main screen closed: the helper may
// still keep a question for the next one.
function takeSites() {
  const runs = helper.linked && takeRuns(obs);
  if (runs && !sitesOff) {
    helper.ask(HELPER_ASKS.sites, { withdraw: true });
    sitesRelease?.();
  }
  sitesOff = runs;
}

// A page through the helper: its tab comes to the front, opened there the first time. Failing (no
// answer, the helper gone), the words keep scrolling, nothing pops up and the screen stays as it was:
// Text only's strip says Missed, with Open.
function helperShow(script, si, li, url, fromUser, opens) {
  const link = script.sections[si].links[li];
  const missed = () => { script.missedKey = `${si}:${li}`; drawNext(); };
  if (!fromUser && helperOpening) return; // Connect sends the reading line's page once the window is open
  if (!fromUser && spotAsking) { sitesHeld = true; return; } // and once the site question is answered (askSites)
  if (!fromUser && !helperScreen) {
    if (connectBtn.dataset.on === "false") showHint(link.label);
    missed();
    return;
  }
  if (!fromUser && url === script.shownUrl) return;
  const n = ++helperSeq;
  // Only a click (a link button, a key 1 to 9, Missed's Open) may open a new main screen in the helper.
  helper.ask(HELPER_ASKS.show, { url, area: screenArea(), click: Boolean(opens) }).then((reply) => {
    if (!scripts.current(script)) return;
    // The pre-open state of the page: a page whose tab could not be made or found failed (also when a
    // newer page went meanwhile), and is ready once shown.
    const said = script.prepared.get(url);
    const now = !reply.ok && (said === "opening" || said === "ready") ? "failed" : reply.ok && said === "failed" ? "ready" : said;
    if (now !== said) { script.prepared.set(url, now); drawScreen(); }
    if (n !== helperSeq) return;
    if (!reply.ok) {
      // What the main screen shows is not known for sure now, so the next page is always sent, also
      // the one it showed before (scrolled back to).
      script.shownUrl = "";
      markShown();
      missed();
      setStatus(`Not shown on the main screen: ${link.label}. Its link button tries again.`);
      return;
    }
    if (!helperScreen) { helperScreen = true; setConnected(true); } // a link button opens the main screen too
    script.shownUrl = url;
    script.missedKey = "";
    script.ownUrl = "";
    markShown();
    drawNext();
    setStatus(`On main screen: ${link.label}`);
  });
}

// No page above the reading line yet: the helper brings its own waiting page to the front.
function helperWaits() {
  helperSeq++;
  scripts.now.shownUrl = "";
  markShown();
  drawNext();
  helper.ask(HELPER_ASKS.wait, { area: screenArea() });
}

// A page can cut the main screen off as it loads (Cross-Origin-Opener-Policy: same-origin, as the
// Dutch Data Protection Authority's pages send): its window stays open and shows it, but the browser
// no longer lets the Prompter reach that window, which looks closed from here, and no script can get
// it back. From here that looks the same as a window someone closed, so both say "cut off" on the
// button and in one note above the control bar, and the next page opens a new main screen by itself
// (TOOLS-492, Lex's pick). Closed this soon after a page was sent, that page may be what cut it off:
// nothing sends it again by itself until another page is sent (its link button still does), and its
// site is remembered on this device, so from then on its links open in a window of their own and the
// main screen stays connected (src/main-screen.mjs).
const CUT_MS = 30000;
let sent = { url: "", site: "", at: 0 }; // the last page sent to the main screen: its address, the link's site, when
let skip = { url: "", site: "" }; // a page held back
let cutSites = readCutSites(store.get(STORED.cutSites));
const cutsLink = (link) => cutsMainScreen(cutSites, hostOf(link.url));
let screenWatch = 0;
function watchScreen() {
  clearInterval(screenWatch);
  screenWatch = setInterval(() => { if (!connected()) screenGone(); }, 500);
}
// A remembered site's own window that is still connected after CUT_MS shows its site did not cut it
// off (that window had only been closed): the site comes off the list, so the device is never stuck
// with it. One gone sooner (cut off, or closed) changes nothing.
let ownInFront = ""; // the site of an own window opened since the last page went to the main screen
function watchOwn(win, host) {
  const at = Date.now();
  const watch = setInterval(() => {
    if (win.closed) { clearInterval(watch); return; }
    if (Date.now() - at < CUT_MS) return;
    clearInterval(watch);
    const list = forgetCutSite(cutSites, host);
    if (list !== cutSites) { cutSites = list; store.set(STORED.cutSites, JSON.stringify(list)); }
  }, 500);
}
function screenGone() {
  clearInterval(screenWatch);
  mainWin = null;
  const soon = Date.now() - sent.at < CUT_MS;
  if (soon) {
    skip = { url: sent.url, site: sent.site };
    const host = hostOf(sent.url);
    const list = host === location.hostname ? cutSites : rememberCutSite(cutSites, host); // the page's own player view never cuts
    if (list !== cutSites) { cutSites = list; store.set(STORED.cutSites, JSON.stringify(list)); }
  }
  setConnected("cut");
  // "may have": a window closed by hand just then looks the same from here.
  showCutNote(soon && sent.site ? `${sent.site} may have cut the main screen off.` : "The main screen was closed or cut off.");
}

// The cut-off note: one sentence and one button, above the control bar, with no timer. It stays until
// a new main screen is open, and steps aside while the Producer's cue box shows. When the browser
// blocks the new main screen that should open by itself, it says so; its button (a click) still works.
const CUT_BLOCKED = " The browser blocked a new main screen: allow pop-ups for this page so the next one opens by itself.";
let cutSays = "";
function showCutNote(text) {
  cutSays = text;
  $(".cut-text").textContent = text;
  drawCutNote();
  setStatus(text);
}
function hideCutNote() {
  cutSays = "";
  drawCutNote();
}
function drawCutNote() { cutEl.hidden = !cutSays || askShowing; }

// Where a new main screen goes: with the browser's window placement permission (Chrome and Edge ask
// once per visit, from the first Connect click; already allowed, it is read at start-up without
// asking), full size on a screen the Prompter is not on; else a plain window the person drags.
let screenDetails = null;
let screensAsk = null; // the one ask, also while it waits for its answer
let screensAnswered = false; // allowed (one screen or more) or refused: later Connects do not ask again
const SCREENS_WAIT_MS = 10000; // how long the first Connect waits for that answer before it sends the page
let placing = false; // while that first Connect waits
// The last page that came meanwhile ({ script, s, l }), sent when the wait ends; { script, done: true }
// when a newer choice was already handled (a link button, a page's own window), so nothing is sent.
let placingHeld = null;
// The window that wait sends to: the newest Connect's, or the new main screen a page opened after the
// waiting window was closed.
let placingWin = null;
const PLACING_NOTE = " Allow window placement in the Prompter to move this window to your main screen.";
// A new main screen's own page while it has none: where to put it, what the last page held back was,
// and, while the placement ask waits, where that ask is. Above it, while the window is not full
// screen, one large line asks for the browser's own full screen (F11), the only one that stays while
// the window loads other sites (TOOLS-492); it goes once the window is full screen and comes back
// when it leaves.
const FULL_SCREEN_LINE = "Press F11 for full screen";
const fullWatched = new WeakSet(); // each window gets its listeners once; they go when it loads another site
function drawWaiting(win, placed, asking) {
  const doc = win.document;
  doc.title = "Main screen";
  doc.body.style.cssText = "margin:0;box-sizing:border-box;display:grid;place-content:center;gap:1em;height:100vh;background:#000;color:#f4f1ea;font:600 32px system-ui;text-align:center;padding:0 5vw;overflow-wrap:anywhere";
  const full = doc.createElement("p");
  full.dataset.full = "";
  full.style.cssText = "margin:0;font-size:clamp(32px,8vw,72px);font-weight:700;color:#fff";
  full.textContent = FULL_SCREEN_LINE;
  const note = doc.createElement("p");
  note.dataset.note = "";
  note.style.margin = "0";
  note.textContent = (placed ? "Main screen. Pages will open here." : "Drag this window to your main screen and make it full size. Pages will open here.")
    + (skip.url ? ` The last page (${skip.site}) was not sent again, as it may cut this window off too: its link button opens it anyway.` : "")
    + (asking ? PLACING_NOTE : "");
  doc.body.replaceChildren(full, note);
  drawFullLine(win);
  if (fullWatched.has(win)) return;
  fullWatched.add(win);
  const redraw = () => { try { drawFullLine(win); } catch { /* showing another site now */ } };
  win.addEventListener("resize", redraw);
  doc.addEventListener("fullscreenchange", redraw);
  win.matchMedia("(display-mode: fullscreen)").addEventListener?.("change", redraw);
}
function drawFullLine(win) {
  const line = win.document.querySelector("[data-full]");
  if (!line) return;
  line.hidden = isFullScreen({
    displayFullscreen: win.matchMedia("(display-mode: fullscreen)").matches,
    fullscreenElement: Boolean(win.document.fullscreenElement),
    innerWidth: win.innerWidth, innerHeight: win.innerHeight, outerWidth: win.outerWidth, outerHeight: win.outerHeight,
    screenWidth: win.screen.width, screenHeight: win.screen.height,
  });
}
function askScreens() {
  if (!window.getScreenDetails) return Promise.resolve(null);
  if (!screensAsk) screensAsk = window.getScreenDetails().then((d) => (screenDetails = d), () => null).finally(() => { screensAnswered = true; drawScreen(); }); // the screen's name
  return screensAsk;
}
navigator.permissions?.query({ name: "window-management" }).then((p) => { if (p.state === "granted") askScreens(); }, () => {});
const screenArea = () => screenDetails && mainScreenArea(screenDetails.screens, screenDetails.currentScreen);
function openScreen(url, name) { return window.open(url, name, mainScreenFeatures(screenArea())); }

function connect() {
  if (helper.linked) { helperConnect(); return; }
  if (connectBtn.dataset.on === "true" && !connected()) screenGone(); // before the watch saw it
  const placed = Boolean(screenArea());
  // Only while the ask has no answer yet: answered with no second screen, or refused, a Connect opens
  // a plain window at once, without pulling the Prompter to the front or a waiting line.
  const asking = !placed && !screensAnswered && Boolean(window.getScreenDetails);
  // Asked before the window opens: opening it uses up the click, and the browser shows the ask only
  // from a click.
  const answer = asking ? askScreens() : null;
  const win = mainWin = openScreen("", WINDOW_NAME);
  if (!mainWin) { blocked(); return; }
  // Pressed again during the placement wait and the same window came back (the browser gives the same
  // window for the same name; one opened after a close is another): it still shows what it showed.
  const sameWindow = placing && win === placingWin;
  try {
    if (mainWin.location.href === "about:blank") drawWaiting(mainWin, placed, asking);
  } catch { /* already showing another site; fine */ }
  // The browser asks for window placement in the Prompter's window: it comes back to the front so the
  // ask is not hidden behind the new window.
  if (asking) window.focus();
  setConnected(true);
  setStatus("");
  hideHint();
  hideCutNote();
  watchScreen();
  // So a link chosen meanwhile, also one still loading, stays marked as showing.
  if (!sameWindow) scripts.now.shownUrl = "";
  markShown();
  // The page at the reading line goes on the new main screen. A site that cuts the main screen off
  // opens in a window of its own (from its link, or as the reader reached it), so connecting does not
  // open another one for it.
  const sendAnchor = (win) => {
    const held = placingHeld?.script === scripts.now ? placingHeld : null;
    placingHeld = null;
    if (win !== mainWin || !connected()) return;
    // A page that came during the wait (Follow my voice, a settled scroll), else the reading line's;
    // none when a newer choice was already handled meanwhile (a link button, a page's own window).
    const at = held ? (held.done ? null : held) : scripts.now.anchor;
    const link = at && scripts.now.sections[at.s]?.links[at.l];
    if (link && !cutsLink(link)) showLink(at.s, at.l, false);
    drawNext();
    if (skip.url && !scripts.now.shownUrl) setStatus(`Main screen connected. The last page (${skip.site}) was not sent again: its link button opens it.`);
  };
  if (!asking) { sendAnchor(win); return; }
  // Asked once per visit, from the first Connect click: allowed, this window moves to the main screen
  // while it still waits, and every later main screen opens there. The page waits for that answer (a
  // window showing another site can no longer be moved), or SCREENS_WAIT_MS when none comes.
  placingWin = win;
  // Pressed again during the wait: the one pending wait serves the newest window and keeps what it
  // holds (a second wait would send the reading line's page over a link chosen meanwhile).
  if (placing) return;
  placing = true;
  placingHeld = null;
  Promise.race([answer, new Promise((done) => setTimeout(done, SCREENS_WAIT_MS))]).then(() => {
    placing = false;
    const win = placingWin;
    placingWin = null;
    const area = screenArea();
    if (win === mainWin) {
      try {
        if (win.location.href === "about:blank") {
          const note = win.document.querySelector("[data-note]");
          let text = note.textContent.replace(PLACING_NOTE, "");
          if (area) {
            win.moveTo(area.left, area.top);
            win.resizeTo(area.width, area.height);
            text = text.replace(/^Drag this window to your main screen and make it full size\. /, "Main screen. ");
          }
          note.textContent = text;
        }
      } catch { /* already showing another site: it stays where it is */ }
    }
    sendAnchor(win);
  });
}

// YouTube watch pages cut the link between the prompter and its window (their
// Cross-Origin-Opener-Policy), so later sections could no longer change it.
// The full-window embed player keeps the link.
function screenUrl(url) {
  try {
    const u = new URL(url);
    let id = "";
    if (u.hostname === "youtu.be") id = u.pathname.slice(1);
    else if (/(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === "/watch") id = u.searchParams.get("v") || "";
    if (!id) return url;
    const start = youtubeSeconds(u.searchParams.get("t") || u.searchParams.get("start") || "0");
    // Played inside this page's own player view: YouTube's embed refuses to play
    // when opened directly (error 153), and a same-origin page keeps the link.
    return `${location.href.split("#")[0]}#player=${encodeURIComponent(id)}&start=${start}`;
  } catch { return url; }
}

// `opens`: with the helper, whether this may open a new main screen; a pre-open run's steps pass
// false, as their window is already open and one closed meanwhile must stay closed.
function showLink(si, li, fromUser, opens = fromUser) {
  // A link chosen by hand (its button, a key 1 to 9, Missed's Open) is the newest choice: the run stops
  // and the main screen keeps it; the pages left open on the next Connect.
  if (fromUser && opens && prepRun) endPrep(false);
  if (fromUser) scripts.unsettle(); // a scroll just before the click sends no page over it
  if (!fromUser && prepRun) return; // the pages are pre-opening on the main screen; the run puts the reading line's back after
  const script = scripts.now;
  const s = script.sections[si];
  if (!s || !s.links[li]) return;
  const link = s.links[li];
  const url = screenUrl(link.url);
  if (helper.linked) { helperShow(script, si, li, url, fromUser, opens); return; } // no cut-off sites there: its tabs keep no link to this page
  // During the first Connect's placement wait, a link button is the newest choice: nothing held
  // before it goes over it when the wait ends.
  if (placing && fromUser) placingHeld = { script, done: true };
  // A page that could not go on the main screen by itself: Text only's strip says Missed, with Open.
  const missed = () => { script.missedKey = `${si}:${li}`; drawNext(); };
  if (connectBtn.dataset.on === "true" && !connected()) screenGone(); // before the watch saw it
  if (!fromUser && connectBtn.dataset.on === "false") { showHint(link.label); missed(); return; } // never connected: nothing opens by itself
  if (!fromUser && url === skip.url) { missed(); return; } // held back: it may cut a window off too; its link button still sends it
  if (cutsLink(link)) {
    // A site known to cut the main screen off: a window of its own, on top of the main screen, which
    // stays connected behind it. By itself once per page in an open script (the Prompter cannot close
    // it again, and a site that cuts it off also drops its name, so another would pile up); its link
    // button opens it again. It stays in front until it is closed by hand: bringing the main screen
    // forward without a click would take the keys from the Prompter. Blocked (no click and pop-ups
    // not allowed): never the main screen, which it would cut off; it waits for its link button (Text
    // only says Missed, with Open).
    if (!fromUser && script.ownShown.has(url)) return;
    if (placing) placingHeld = { script, done: true }; // newer than a page held during the placement wait
    const own = openScreen(url, `${WINDOW_NAME}-own`);
    if (own) {
      script.ownShown.add(url);
      ownInFront = hostOf(link.url);
      watchOwn(own, hostOf(link.url));
      script.ownUrl = url; // marked as showing too; the main screen keeps its page (shownUrl)
      script.missedKey = "";
      markShown();
      drawNext();
      if (!fromUser) window.focus(); // the Prompter keeps the keys (clicker, Space) where the browser allows it
      setStatus(`In its own window: ${link.label}`);
      return;
    }
    if (fromUser) blocked();
    else { missed(); setStatus(`Not opened: ${link.label} needs a window of its own, which the browser blocked. Its link button opens it.`); }
    return;
  }
  // The first Connect is still waiting for the placement answer: it sends the page at the reading line
  // once the window has moved; a page that comes meanwhile (a settled scroll, Follow my voice) is held
  // and sent then instead. A window closed during the wait: the page opens a new main screen below.
  if (!fromUser && placing && connected()) { placingHeld = { script, s: si, l: li }; return; }
  const opened = !connected();
  if (opened) {
    // During the placement wait a page that opens a new main screen by itself holds back too: the
    // window opens on its waiting page, the wait moves over to it (so it can still move to the main
    // screen once allowed), and the page goes when the wait ends, unless a newer one came meanwhile.
    const hold = !fromUser && placing;
    // Cut off: the next page opens a new main screen by itself (Lex's pick); a link button does too.
    mainWin = openScreen(hold ? "" : url, WINDOW_NAME);
    if (!mainWin) {
      if (fromUser) blocked();
      else {
        if (!cutSays.endsWith(CUT_BLOCKED)) showCutNote((cutSays + CUT_BLOCKED).trim()); // said once, not on every page
        missed();
      }
      return;
    }
    setConnected(true);
    watchScreen();
    hideCutNote();
    if (!fromUser) window.focus(); // the Prompter keeps the keys (clicker, Space) where the browser allows it
    if (placing) {
      // Nothing held before this page goes over it. A link button's page shows at once, where the
      // window opened.
      placingWin = mainWin;
      placingHeld = hold ? { script, s: si, l: li } : { script, done: true };
      if (hold) {
        try { drawWaiting(mainWin, false, true); } catch { /* already showing another site: the page still goes there when the wait ends */ }
        setStatus(""); // as Connect does: the cut-off words go from the status line too
        script.shownUrl = "";
        script.missedKey = "";
        markShown();
        drawNext();
        return;
      }
    }
  }
  if (opened || url !== script.shownUrl || fromUser) {
    if (!opened) try { mainWin.location.href = url; } catch { mainWin = window.open(url, WINDOW_NAME); }
    script.shownUrl = url;
    sent = { url, site: hostOf(s.links[li].url), at: Date.now() };
    skip = { url: "", site: "" };
    // A page that did not pre-open has now shown at its line: it no longer counts as failed (as with the helper).
    if (script.prepared.get(url) === "failed") { script.prepared.set(url, "ready"); script.prepWhy.delete(url); drawScreen(); }
  }
  script.missedKey = "";
  script.ownUrl = "";
  markShown();
  drawNext();
  const covered =ownInFront ? `. ${ownInFront}'s own window may still cover it: close that window.` : "";
  ownInFront = "";
  setStatus(`On main screen: ${s.links[li].label}${covered}`);
}

// The link buttons for the page the main screen shows are marked, and for the page last opened in a
// window of its own until the next page goes to the main screen.
function markShown() {
  const script = scripts.now;
  main.querySelectorAll(".link, .mark, .inlink").forEach((b) => {
    const url = screenUrl(script.sections[b.dataset.s].links[b.dataset.l].url);
    b.dataset.shown = String(url === script.shownUrl || (Boolean(script.ownUrl) && url === script.ownUrl));
  });
}

// Pages pre-open by themselves (TOOLS-491 step 5; Lex, 2026-12-03: the Before recording list moves to
// the Producer; 2026-12-04, TOOLS-540: all at once, and say only what failed). Connecting the main screen
// opens every page the script opens at the same time, so logins, cookie banners and slow sites are seen
// to before the take. With the helper each page gets its tab in the main screen's window, one ask after
// the other with no wait (the tabs stay and keep loading). Without it each page opens in a window of its
// own, all at once, that closes again after prepWait (3 s for up to three pages); a browser lets a page
// open only one window per click unless pop-ups are allowed for the site, so a window that does not open
// counts as failed (Pop-ups blocked: allow pop-ups for this site). A page whose window cuts itself off
// (Cross-Origin-Opener-Policy) counts as failed too (the Prompter can no longer close that window) and is
// remembered as a site that opens in a window of its own from then on; a site already known for that is
// left for its line or its link button. Afterwards the main screen goes back to the page at the reading
// line, or to its own waiting page while none is above it yet, so no page shows early on a screen that
// may be recorded.
// The status line reads out how many open, then only what failed; the failures, with why and a Retry,
// are in the Main screen popover.
let prepRun = null; // { script, timer, of, wins } while the pages open
// A newer script or the start screen ends a run; the main screen shows its own waiting page, as the
// page before belongs to the script before (the new one's own page comes as usual).
function dropPrep() {
  const run = prepRun;
  prepRun = null;
  if (run) {
    clearTimeout(run.timer);
    // The old script's page windows close too: they cover the main screen's area, which may be recorded.
    for (const { win } of run.wins) try { win.close(); } catch { /* gone already */ }
    if (connected() && !placing) screenWaits();
  }
  drawScreen(); // the new script's pages
}
const pagesHere = () => pagesToOpen(scripts.now.sections, screenUrl);
function prepState(page) {
  const said = scripts.now.prepared.get(page.url);
  // A page whose window cut itself off in this run stays named as failed until the next run, which leaves
  // its site for its own window.
  if (said === "ready" || said === "failed") return said;
  if (!helper.linked && cutsLink(scripts.now.sections[page.s].links[page.l])) return "own"; // the helper's tabs cannot be cut off
  return said || "wait";
}
// Connect (the main screen popover's button, the cut-off note's button): the pages still to open go first.
// While a take runs, or may (takeRuns in src/obs.mjs), the main screen may be on the recording, so no page pre-opens.
function connectAndPreopen() {
  if (isEmpty() || prepRun) { connect(); return; } // pressed again during a run: the run goes on
  // A link that lost OBS keeps the take as recording until OBS answers again, so it says "may still be".
  if (takeRuns(obs)) { connect(); notDuringTake(); return; }
  // A page opened once stays opened (its sign-in stays in the browser), so a Reconnect opens only the rest.
  // A page that didn’t open is not marked opened, so this run tries it once more.
  clearFailed();
  const of = pagesHere().filter((p) => prepState(p) === "wait").length;
  if (!of) { connect(); return; }
  // Running before Connect, so the new main screen does not load the reading line's page first.
  prepRun = { script: scripts.now, timer: 0, of, wins: [] };
  connect(); // from this click; it waits for the window placement answer when it asks (startPrep waits too)
  if (!connected() && !helperOpening) { prepRun = null; return; } // blocked: Connect says so; the helper's window opens a moment later
  startPrep();
}
function clearFailed() {
  for (const [url, st] of scripts.now.prepared) if (st === "failed") scripts.now.prepared.delete(url);
  scripts.now.prepWhy.clear();
}
// A link that lost OBS keeps the take as recording until OBS answers again, so it says "may still be".
const notDuringTake = () => setStatus(obs.state === "on" ? "Pages not opened while recording." : "Pages not opened: OBS may still be recording.");
// The popover's Retry: the pages that failed open again, on the main screen that is open now. The list of
// failures hides while they open, so the keys move to the main screen's status words first (otherwise
// they would drop to the page body). A page whose window cut itself off is not tried
// again: it opens in a window of its own at its line, and the status line says so.
function retryPages() {
  if (prepRun || !connected()) return;
  if (takeRuns(obs)) { notDuringTake(); return; }
  if ($("#page-fails").contains(document.activeElement)) $("#screen-s").focus();
  clearFailed();
  const of = pagesHere().filter((p) => prepState(p) === "wait").length;
  if (!of) { drawScreen(); setStatus("Those pages open in a window of their own at their line."); return; }
  prepRun = { script: scripts.now, timer: 0, of, wins: [] };
  startPrep();
}
// Every page still to open goes at once, once the main screen is ready for it.
function startPrep() {
  const run = prepRun;
  if (!run) return;
  if (!scripts.current(run.script)) { prepRun = null; drawScreen(); return; }
  if (helperOpening) { run.timer = setTimeout(startPrep, 250); return; } // the helper's window opens a moment later
  if (!connected()) { endPrep(); return; } // closed or cut off (also during the placement wait): the pages stay not open
  if (placing || spotAsking) { run.timer = setTimeout(startPrep, 250); return; } // the window still waits to move, or the site question is up
  const script = run.script;
  const pages = pagesHere().filter((p) => prepState(p) === "wait");
  if (!pages.length) { endPrep(); return; }
  run.of = pages.length;
  for (const p of pages) script.prepared.set(p.url, "opening");
  setStatus(prepWords(run.of, 0, true));
  drawScreen();
  if (helper.linked) prepByHelper(run, pages);
  else prepByWindows(run, pages);
}
// With the helper: each page's tab, one ask after the other (they share the main screen's list of tabs).
async function prepByHelper(run, pages) {
  const script = run.script;
  helperSeq++; // a page sent before the run no longer counts as on the main screen
  for (const p of pages) {
    const reply = await helper.ask(HELPER_ASKS.show, { url: p.url, area: screenArea(), click: false });
    if (prepRun !== run) return; // stopped meanwhile (a take began, the main screen closed, another script)
    if (reply.ok) script.prepared.set(p.url, "ready");
    else failPage(script, p.url, reply.error === "no answer" || reply.error === "helper not answering" ? "The helper did not answer" : reply.error === "no main screen" ? "The main screen closed" : "The page did not open");
    drawScreen();
  }
  script.shownUrl = ""; // the main screen shows the last of them: the reading line's page is sent again
  finishPrep(run);
}
// Without the helper: a window of its own for each page, all at once, closed again after prepWait (a few
// seconds, a little longer when many load together).
function prepByWindows(run, pages) {
  const script = run.script;
  pages.forEach((p, i) => {
    let win = null;
    try { win = window.open(p.url, `${WINDOW_NAME}-page-${i}`, mainScreenFeatures(screenArea())); } catch { /* blocked */ }
    if (win) run.wins.push({ win, page: p });
    else failPage(script, p.url, "Pop-ups blocked: allow pop-ups for this site");
  });
  try { window.focus(); } catch { /* the keys stay where they are */ }
  drawScreen();
  if (!run.wins.length) { finishPrep(run); return; }
  run.timer = setTimeout(() => {
    for (const { win, page } of run.wins) {
      // A window that reads as closed before its time cut itself off from the Prompter: its site would
      // cut the main screen off too, so it opens in a window of its own from then on. The Prompter can
      // no longer close that window either, so it is named as failed with what to do. A window closed by
      // hand reads the same, so the words fit both.
      if (win.closed) {
        const host = hostOf(page.url);
        const list = host === location.hostname ? cutSites : rememberCutSite(cutSites, host); // the page's own player view never cuts
        if (list !== cutSites) { cutSites = list; store.set(STORED.cutSites, JSON.stringify(list)); }
        failPage(script, page.url, "Its window closed or cut itself off: close it by hand if it is still open");
      } else script.prepared.set(page.url, "ready");
    }
    finishPrep(run);
  }, prepWait(run.wins.length));
}
function failPage(script, url, why) {
  script.prepared.set(url, "failed");
  script.prepWhy.set(url, why);
}
// All pages had their go: one line says how it went.
function finishPrep(run) {
  if (prepRun !== run) return;
  // Counted after the main screen goes back: the reading line's page then shows, and no longer counts as failed.
  endPrep();
  const failed = pagesHere().filter((p) => prepState(p) === "failed").length;
  setStatus(`${prepWords(run.of, failed, false)}.`);
}
// The run ends (all had their go, stopped, or the main screen gone): a page still loading is not ready,
// the pages' own windows close, and the main screen goes back to where the reading is.
function endPrep(back = true) {
  const run = prepRun;
  if (!run) return;
  clearTimeout(run.timer);
  prepRun = null;
  for (const { win } of run.wins) try { win.close(); } catch { /* gone already */ }
  const script = run.script;
  for (const [url, st] of script.prepared) if (st === "opening") script.prepared.delete(url);
  drawScreen();
  // During the first Connect's placement wait nothing was sent yet: the wait sends the reading line's page.
  if (back && scripts.current(script) && connected() && !placing) {
    const at = script.anchor;
    const link = at && script.sections[at.s]?.links[at.l];
    // As by itself: not sent again when the last page was it. The helper's tabs cannot be cut off.
    if (link && (helper.linked || !cutsLink(link))) showLink(at.s, at.l, false);
    else screenWaits();
  }
}
// No page above the reading line yet: the main screen shows its own waiting page again.
const LOOK_MS = 100; // how often it looks whether the blank page has come, for up to 5 s
function screenWaits() {
  if (helper.linked) { helperWaits(); return; }
  const win = mainWin;
  try { win.location.href = "about:blank"; } catch { return; }
  scripts.now.shownUrl = "";
  sent = { url: "", site: "", at: 0 };
  markShown();
  drawNext();
  let tries = 0;
  const draw = () => {
    if (win !== mainWin || !connected()) return;
    try {
      if (win.location.href === "about:blank" && win.document.readyState === "complete") {
        if (!win.document.querySelector("[data-note]")) drawWaiting(win, Boolean(screenArea()), false);
        return;
      }
    } catch { /* still the page before */ }
    if (++tries < 50) setTimeout(draw, LOOK_MS);
  };
  setTimeout(draw, LOOK_MS);
}

// Text only's strip (TOOLS-491): beside the text on a wide screen, a card at the top on a narrow one;
// the switch that just happened and the next three, each with its kind word. A page that could not
// go on the main screen says Missed, with Open: a click, so it may open a new window.
const nextUp = $(".next-up");
const nextList = $(".next-up .next-list");
const dockWrap = $(".dock-wrap");
const NEXT_GAP = 28; // the strip's distance from the reading line, as in the page's CSS
const rowDrawn = new WeakMap(); // each row's html, so a row that stays is kept (and its Open button keeps focus)
const SW_STATE = { done: "Just now", next: "Next" };
const stripOn = () => textOnly() && !isEmpty() && scripts.now.switches.length > 0;
function drawNext() {
  const script = scripts.now;
  const on = stripOn();
  nextUp.hidden = !on;
  root.toggleAttribute("data-next-up", on); // the column keeps room for it
  const missed = script.missedKey && script.missedKey === script.anchorKey ? script.missedKey : "";
  const rows = !on ? [] : nextUpRows(script.switches, script.passed, missed).map((r) =>
    `<li data-state="${r.state}" data-at="${r.at}"><span class="sr-only">${r.state === "missed" ? "" : `${SW_STATE[r.state]}: `}</span><span class="sw-kind">${SWITCH_KINDS[r.kind]}</span> <span class="sw-what" title="${esc(r.text)}">${esc(r.text)}</span>${
      r.state === "missed" ? ` <span class="sw-state">Missed</span> <button class="redo" type="button" data-action="redo" data-s="${r.s}" data-l="${r.l}" aria-label="Open ${esc(r.text)} on the main screen">Open</button>` : ""}</li>`);
  // Rows that stay are kept as they are; only new ones are made and old ones taken away.
  const old = new Map([...nextList.children].map((li) => [rowDrawn.get(li), li]));
  const focused = nextList.contains(document.activeElement);
  let made = false;
  const lis = rows.map((html) => {
    const kept = old.get(html);
    if (kept) { old.delete(html); return kept; }
    made = true;
    const t = document.createElement("template");
    t.innerHTML = html;
    rowDrawn.set(t.content.firstChild, html);
    return t.content.firstChild;
  });
  const changed = made || old.size > 0;
  for (const li of old.values()) li.remove();
  lis.forEach((li, n) => { if (nextList.children[n] !== li) nextList.insertBefore(li, nextList.children[n] ?? null); });
  if (changed) placeNext(); // only when the rows change: never a layout on every scroll frame
  if (focused && !nextList.contains(document.activeElement)) nextList.focus({ preventScroll: true }); // Open's row went: the keyboard stays in the strip
}
// On a narrow screen the card sits at the top, over text already read, unless the reading line (or the
// cue pill just above it) is dragged up into it: then it goes above the control bar and the notes over it
// (their height is --dock-h), and above the cue pill when that went low too.
new ResizeObserver(() => {
  root.style.setProperty("--dock-h", `${dockWrap.offsetHeight}px`);
  if (ownUp()) setLine(lineFrac); else placePill();
}).observe(dockWrap);
new ResizeObserver(() => placeNext()).observe(nextUp); // shown, or a row more or less: never a layout on every scroll frame
new ResizeObserver(placePill).observe(recWrap); // the record light shown, gone or wider: the pill, the speech note and the card at the top keep clear of it
// How far the Reconnecting note stands above the line, as the page's styles lift it.
function noteLift() { return askPill.hidden ? 10 : askPill.dataset.place === "above" ? 60 : 34; }
// Where the note stands by the page's styles (not where its fade has got to), or null while it is hidden.
function noteBox() {
  if (!toastEl.dataset.show) return null;
  const low = toastEl.hasAttribute("data-low");
  const bottom = low ? innerHeight - parseFloat(getComputedStyle(toastEl).insetBlockEnd) : reading.y - noteLift();
  return { top: bottom - toastEl.offsetHeight, bottom, low };
}

// On a wide screen the strip hangs under the reading line; when it would run under the control bar it
// goes above the line if there is more room there, and on a window too short for it either way the rows
// furthest ahead wait (never the one just done, where Missed and Open show) until there is room.
function placeNext() {
  if (nextUp.hidden) return;
  const narrow = matchMedia("(width < 1240px)").matches;
  nextUp.removeAttribute("data-low");
  nextUp.removeAttribute("data-up");
  nextUp.style.removeProperty("inset-block-end");
  for (const li of nextList.children) li.hidden = false;
  if (narrow) {
    // At the top the card ends above the line (and the cue pill or the note just above it); low it starts
    // under the line being read, and above the speech note when that went low too. Where neither place
    // fits, the row furthest ahead waits (never the one just done), then the place with the least overlap wins.
    const note = noteBox();
    const pillAbove = !askPill.hidden && askPill.dataset.place === "above";
    const limit = Math.min(reading.y, pillAbove ? askPill.getBoundingClientRect().top : Infinity, note && !note.low ? note.top : Infinity);
    // Low, it also starts under the record light or Saves to (a phone with OBS off lets the line sit under Saves to).
    const below = Math.max(reading.y + parseFloat(getComputedStyle(main).lineHeight), recShown() && !recWrap.hidden ? recWrap.getBoundingClientRect().bottom + 8 : 0);
    const shown = [...nextList.children].filter((li) => getComputedStyle(li).display !== "none");
    const over = (low) => {
      nextUp.toggleAttribute("data-low", low);
      nextUp.style.removeProperty("inset-block-end");
      if (low && note?.low) nextUp.style.insetBlockEnd = `${Math.max(parseFloat(getComputedStyle(nextUp).insetBlockEnd), innerHeight - note.top + 8)}px`;
      const r = nextUp.getBoundingClientRect();
      return Math.max(0, low ? below - r.top : r.bottom + 12 - limit);
    };
    let best = null;
    for (let n = shown.length; n > 0; n--) {
      shown.forEach((li, i) => { li.hidden = i >= n; });
      for (const low of [false, true]) {
        const o = over(low);
        if (!o) return;
        if (!best || o < best.o) best = { n, low, o };
      }
    }
    if (!best) return;
    shown.forEach((li, i) => { li.hidden = i >= best.n; });
    over(best.low);
    return;
  }
  // The Reconnecting note keeps its room: low, the strip stays above it; above the line, a strip moved up stays under it.
  const note = noteBox();
  const floor = Math.min(innerHeight - dockWrap.offsetHeight, note?.low ? note.top : Infinity) - 8;
  const ceil = note && !note.low ? Math.min(note.top - 8, reading.y - NEXT_GAP) : reading.y - NEXT_GAP;
  const box = nextUp.getBoundingClientRect();
  if (box.bottom <= floor) return;
  if (ceil - 8 > floor - box.top) {
    nextUp.setAttribute("data-up", "");
    if (ceil < reading.y - NEXT_GAP) nextUp.style.insetBlockEnd = `${innerHeight - ceil}px`;
  }
  const fits = () => { const r = nextUp.getBoundingClientRect(); return r.top >= 8 && r.bottom <= floor; };
  const lis = [...nextList.children];
  for (let n = lis.length - 1; n > 0 && !fits(); n--) lis[n].hidden = true;
}

// Text only: drawn again in place, the spoken line at the reading line staying put (and the line
// being read staying marked). The cues and links above the line are not sent again: the cues look
// afresh, and the page on the main screen stays until the reading moves on.
let anchorQuiet = false;
function setTextOnly(on, keep = true) {
  on = prefs.save("textOnly", on);
  showInputs.forEach((input) => { input.checked = input.value === (on ? "text" : "all"); });
  if (textOnly() === on) return;
  const set = () => {
    if (on) root.dataset.textOnly = "on"; else delete root.dataset.textOnly;
    const script = scripts.now;
    if (isEmpty() || !script.sections.length) return;
    const curK = main.querySelector(".cur")?.dataset.k;
    script.voiceLines.length = 0;
    script.voiceSections.length = 0;
    script.cues.length = 0;
    script.cueAbove = null;
    script.switches = [];
    script.active = -1;
    // Drawn again in the same order, so each spotlight keeps its number: the one on stays on (spotOn, spotLit).
    script.spots.length = 0;
    script.ownWords.stops.length = 0; // drawn again too: the one up stays up
    render({ redraw: true });
    root.toggleAttribute("data-next-up", stripOn()); // before the place is found again: the column's width may change
    const cur = curK === undefined ? null : main.querySelector(`[data-k="${curK}"]`);
    cur?.classList.add("cur");
    if (ownUp()) drawOwn();
    else if (cur) markSaid(cur, voiceWord); // the words heard in it, drawn again
    if (script.shownUrl || script.ownUrl) markShown(); // the main screen's page, or one in its own window
  };
  if (!keep || isEmpty()) { set(); drawNext(); return; }
  anchorQuiet = true;
  try { keepPlace(set, { redraw: true }); } finally { anchorQuiet = false; }
  const script = scripts.now;
  if (script.anchorDue !== null) script.anchorDue = window.scrollY; // where the place was found again
}

// Status messages are for screen readers only (the line is visually hidden); errors use showAlert.
// The same message again is cleared first, so it is read out again; a newer message wins.
let statusSeq = 0;
function setStatus(t) {
  const n = ++statusSeq;
  const el = pasteDialog.open ? pasteStatus : statusEl;
  if (t && el.textContent === t) { el.textContent = ""; requestAnimationFrame(() => { if (n === statusSeq) el.textContent = t; }); }
  else el.textContent = t;
}

/** A message that must not be missed (errors). Empty text hides it. */
function showAlert(t) {
  alertEl.hidden = !t;
  $(".alert-text").textContent = t;
}

// Reconnecting to speech: a short note by the reading line, read out once
// through the status line, until hideToast() or words are heard again.
const RECONNECTING = "Reconnecting to speech…";
function showToast(text) {
  toastText.textContent = text;
  toastEl.dataset.show = "true";
  placePill(); // the note's own height decides whether it fits above the line
  setStatus(text);
}
function hideToast() {
  delete toastEl.dataset.show;
  placeNext(); // Text only's card comes back down when it made room for the note
}

// Once per page: a link would have opened by itself, but no main screen is connected.
function showHint(label) {
  if (hintShown || askShowing) return; // never over a Producer's cue box; it may come once the box closes
  hintShown = true;
  $(".hint-text").textContent = `“${label}” would open on your main screen now. Connect a main screen and links open by themselves.`;
  hintEl.hidden = false;
  hintTimer = setTimeout(hideHint, 15000);
}
function hideHint() {
  clearTimeout(hintTimer);
  hintEl.hidden = true;
}

function blocked() { showAlert("No window could open. Allow pop-ups for this page."); }

const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

function updateClock() {
  if (!clockStart) return;
  const el = Math.floor((Date.now() - clockStart) / 1000);
  clockTime.textContent = fmt(el);
  const { sections, active } = scripts.now;
  const next = sections.slice(active + 1).find((s) => s.time);
  clockBtn.dataset.late = String(Boolean(next && el > toSeconds(next.time)));
}
// Pressing the clock starts it; pressing it again starts it over from 00:00.
function startClock() {
  clockStart = Date.now();
  clockBtn.dataset.running = "true";
  clockBtn.dataset.tip = "Show clock · click to restart from 00:00";
  $(".clock-label").textContent = "Show clock, click to restart from 00:00: ";
  updateClock();
}
setInterval(updateClock, 1000);

function tick(ts) {
  // A snap glide by hand moves the page meanwhile; auto-scroll goes on from where it lands.
  if (lastFrame && !snap.gliding) {
    const script = scripts.now;
    const step = (speed * (ts - lastFrame)) / 1000;
    const at = reading.look();
    const n = stopAhead(script.ownWords, at.line, script.voiceLines, at.section);
    const room = n < 0 ? Infinity : Math.max(0, reading.topFor(ownStopEl(n, at.section)) - window.scrollY);
    window.scrollBy(0, Math.min(step, room));
    if (step >= room) { showOwn(n, at.section); return; } // it rolls on once the reader goes on
  }
  lastFrame = ts;
  autoFrame = requestAnimationFrame(tick);
}
// The scrolling runs while auto-scroll is on and the Producer's cue box does not show: the script waits
// for the box. One chain of frames at most, started afresh here, and Play's tip says which it is.
function runAuto() {
  cancelAnimationFrame(autoFrame);
  lastFrame = 0;
  autoFrame = autoOn && !askShowing && scripts.now.ownWords.up < 0 ? requestAnimationFrame(tick) : 0;
  setAutoTip();
}
function setAuto(on) {
  autoOn = on;
  autoBtn.setAttribute("aria-pressed", String(on));
  runAuto();
  scriptFree();
}
let autoTipTimer = 0;
// While Follow my voice is on, play is greyed out and its tip says why (no status pops up). While the
// Producer's cue box shows, the tip says what Play's state means after the cue.
function setAutoTip() {
  const goOn = ownUp() && !askShowing; // Play takes the reader on from a question in the script
  autoBtn.setAttribute("aria-disabled", String(voiceOn && !goOn));
  autoBtn.setAttribute("aria-label", goOn ? "Go on" : "Auto-scroll");
  if (!voiceOn || goOn) { clearTimeout(autoTipTimer); autoBtn.removeAttribute("data-show-tip"); }
  autoBtn.dataset.tip = goOn ? "Go on · Space"
    : voiceOn ? "Auto-scroll is off while Follow my voice is on"
    : askShowing ? (autoOn ? "Auto-scroll waits for the cue · click to turn it off" : "Auto-scroll is off · click to turn it on after the cue")
    : autoOn ? "Pause · Space" : "Auto-scroll · Space";
}
function toggleAuto() {
  if (ownUp() && !askShowing) { goOnOwn(); return; }
  if (voiceOn) {
    setStatus("Auto-scroll is off while Follow my voice is on.");
    // Shown on the button for a moment, so a tap on a phone also sees why.
    autoBtn.setAttribute("data-show-tip", "");
    clearTimeout(autoTipTimer);
    autoTipTimer = setTimeout(() => autoBtn.removeAttribute("data-show-tip"), 2000);
    return;
  }
  setAuto(!autoOn);
  if (!autoOn) snap.settle(); // paused: the nearest line settles onto the reading line
  // The Producer's cue box shows: the script waits for it, and Play (pressed or not, its icon and its tip)
  // shows what happens when it closes.
  if (askShowing) setStatus(autoOn ? "Auto-scroll goes on when the cue closes." : "Auto-scroll stays off when the cue closes.");
}

// The sliders in the look popover: drag them, or type an exact value into their box,
// also past the slider's ends, within the setting's own min and max (the boxes in page.html carry the same).
const showSpeed = rangeField($(".speed-field"), (v) => setSpeed(v));
const showSize = rangeField($(".size-field"), (v) => setSize(v));

function setSpeed(v) {
  speed = prefs.save("speed", v);
  showSpeed(speed);
}

function setSize(px) {
  px = prefs.save("size", px);
  root.style.setProperty("--size", px + "px");
  showSize(px);
  if (ownUp()) refitOwn();
}
const curSize = () => parseInt(getComputedStyle(root).getPropertyValue("--size"), 10);

// Width (TOOLS-512): a share of the screen from the slider, or one of the three steps, kept as its word so a
// saved step means what it always did on any screen. The slider shows where a step sits on this window, and
// a step's button lights up when the width is that step or the slider sits on its value.
let width = prefs.read("width");
// A step's room each side, as the page keeps it now; a browser without @property gives "4vw" back, so the 4 % default then.
function stepRoom() {
  const raw = getComputedStyle(main).getPropertyValue("--step-room").trim();
  return raw.endsWith("px") ? parseFloat(raw) : undefined;
}
function showWidth() {
  const screen = root.clientWidth;
  const room = stepRoom();
  const share = widthPercent(width, screen, room);
  showWidthShare(share);
  for (const edge of document.querySelectorAll(".edge")) { // the edges are sliders for screen readers
    edge.setAttribute("aria-valuenow", String(share));
    edge.setAttribute("aria-valuetext", `${share}%`);
  }
  widthSteps.forEach((btn) => {
    const step = btn.dataset.widthStep;
    btn.setAttribute("aria-pressed", String(width === step || (typeof width === "number" && widthPercent(step, screen, room) === width)));
  });
}
function setWidth(value, keep = true) {
  const set = () => {
    width = prefs.save("width", value);
    if (typeof width === "number") {
      root.dataset.width = "share";
      root.style.setProperty("--share", width + "%");
    } else {
      root.dataset.width = width;
      root.style.removeProperty("--share");
    }
    showWidth();
    placeEdges();
  };
  if (keep) keepPlace(set); else set();
}
const showWidthShare = rangeField($(".width-field"), (v) => setWidth(v));

// The column's width at its two edges (TOOLS-499 v10): on the text's own edges, dragged to a share of the
// stage (as far from its middle as the pointer, on both sides), or 2 % at a time with the arrow keys on one.
const stageEl = $(".stage");
const edges = [$("#edge-l"), $("#edge-r")];
function placeEdges() {
  const box = main.getBoundingClientRect();
  const style = getComputedStyle(main);
  edges[0].style.left = `${box.left + parseFloat(style.paddingLeft)}px`;
  edges[1].style.left = `${box.right - parseFloat(style.paddingRight)}px`;
}
const shareTo = (value) => { if (value !== width) setWidth(value); };
const EDGE_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
for (const edge of edges) {
  edge.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault(); // no text selection while dragging
    edge.setPointerCapture(e.pointerId);
    edge.classList.add("dragging");
  });
  edge.addEventListener("pointermove", (e) => {
    if (!edge.hasPointerCapture(e.pointerId)) return;
    const stage = stageEl.getBoundingClientRect();
    shareTo(settingValue("width", Math.abs(e.clientX - (stage.left + stage.width / 2)) * 2 / stage.width * 100));
  });
  edge.addEventListener("lostpointercapture", () => edge.classList.remove("dragging"));
  edge.addEventListener("keydown", (e) => {
    if (!EDGE_KEYS.includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (e.key === "Home" || e.key === "End") { shareTo(settingValue("width", edge.getAttribute(e.key === "Home" ? "aria-valuemin" : "aria-valuemax"))); return; } // narrowest, widest
    // Left and Right follow the edge on screen; Up and Down are wider and narrower, as on any slider.
    const wider = e.key === "ArrowUp" || (e.key !== "ArrowDown" && (e.key === "ArrowRight") === (edge === edges[1]));
    shareTo(settingValue("width", widthPercent(width, root.clientWidth, stepRoom()) + (wider ? 2 : -2)));
  });
}
// The column moves when its padding, the text size or the window changes; the stage follows the window.
const edgeWatch = new ResizeObserver(placeEdges);
edgeWatch.observe(main, { box: "border-box" });
edgeWatch.observe(stageEl);

// The rows an element of the script sits on, top to bottom. A line inside a paragraph is an inline
// span: its boxes are as tall as the letters, while its row is as tall as the line height (the
// letters centred in it); a block is its own row.
function rowBoxes(el) {
  const lh = getComputedStyle(el).display === "inline" ? parseFloat(getComputedStyle(el).lineHeight) : NaN;
  return [...el.getClientRects()].map((f) => {
    if (!(lh > 0)) return { top: f.top, height: f.height, letters: f.top, spill: 0 };
    // Where the letters are taller than the row, they reach into the rows next to it.
    return { top: f.top + (f.height - lh) / 2, height: lh, letters: f.top, spill: Math.max(0, (f.height - lh) / 2) };
  });
}

// Line height, paragraph spacing and layout: the row at the reading line stays there.
// Only while Follow my voice's own move is in progress (until its scrollend, the reader's own scroll or section jump, or 2 s if none comes)
// does the row of the next word to say go to the reading line instead.
// Text only redraws the script. Find the paused question again, or the spoken line by its data-k.
// A script saved again in Studio may have moved its lines: `lineOf` gives the new data-k of an old one.
function keepPlace(change, { redraw = false, lineOf = (k) => k } = {}) {
  if (ownUp()) {
    change();
    refitOwn();
    followLine();
    return;
  }
  // With no voice move in progress, keep what is under the reading line, as with Follow my voice off.
  const y = reading.y;
  let cur = voiceOn && voiceScrolling ? main.querySelector(".cur") : null;
  const lines = [...main.querySelectorAll(redraw ? "[data-k]" : "[data-k], p:not(.para, .bullet), .mark, .links, .title")];
  // Several lines can share the row at the reading line: with Follow my voice on, keep the one
  // being read when it is on that row.
  const read = voiceOn ? main.querySelector(".cur") : null;
  const onRow = read && rowBoxes(read).some((r) => r.top <= y && r.top + r.height > y) ? read : null;
  // Below the last line (the page scrolls into the bottom padding): hold the last line's distance.
  let keep = cur || onRow || lines.find((el) => el.getBoundingClientRect().bottom > y) || lines.at(-1);
  if (!keep) { change(); followLine(); return; }
  const scrolledFrom = window.scrollY;
  // The row of that line at the reading line (a line in a paragraph may wrap, or share a row with
  // others): inside it, a share of its height (rows grow too); above it (in the room between paragraphs), the same distance in pixels to its letters.
  const top = () => keep.getBoundingClientRect().top;
  const rowsOf = () => rowBoxes(keep);
  const none = () => ({ top: top(), height: 0, letters: top(), spill: 0 });
  const before = rowsOf();
  const n = Math.max(0, before.findIndex((r) => r.top + r.height > y));
  // The line being read with the row of its next word at the reading line: that row stays there, wherever
  // the change wraps the word (the page never goes back to a row of the line already read).
  const isRead = Boolean(cur) || keep === read; // (keep is found again after a redraw)
  const nextWord = (word = voiceWord) => (isRead && word > 0 ? wordRange(keep, word) : null);
  const rowOf = (rows, range) => {
    const box = range?.getBoundingClientRect();
    return box ? rows.findIndex((r) => r.top + r.height > (box.top + box.bottom) / 2) : -1;
  };
  const onWord = !cur && rowOf(before, nextWord()) === n;
  const row = before[n] ?? none();
  const inside = row.height > 0 && y >= row.top && y <= row.top + row.height;
  const frac = inside ? (y - row.top) / row.height : 0;
  const fromLetters = y - row.letters;
  change();
  if (redraw) {
    keep = main.querySelector(`[data-k="${lineOf(keep.dataset.k)}"]`);
    if (!keep) { followLine(); return; }
    if (cur) cur = keep;
  }
  // (The voice path scrolls at once, not smoothly: this is a settings change, not a move on. The move now
  // ends there, so that scroll is the voice's own, never taken for the reader's.)
  // The move still ends where it was going: a final result with fewer words than the guess it was
  // moving to never takes it back a row of the line.
  // (It stays the move's end through the place found again below, so a second change in the same move keeps it.)
  const aim = cur && Number(cur.dataset.k) === voiceBrought ? Math.max(voiceWord, voiceBroughtWord) : voiceWord;
  if (cur) aimVoice(reading.bring(nextWord(aim) || cur));
  else {
    const after = rowsOf();
    const r = after[onWord ? Math.max(0, rowOf(after, nextWord())) : Math.min(n, after.length - 1)] ?? none();
    // Inside the row: the same share of it, kept clear of the letters of the rows next to it.
    const at = inside
      ? r.top + Math.min(Math.max(frac * r.height, r.spill + 1), r.height - r.spill - 1)
      : r.letters + fromLetters;
    reading.bring(keep, { at: at - top() });
  }
  ownJump(scrolledFrom);
  followLine();
  if (cur && voiceScrolling && Number(cur.dataset.k) === voiceBrought) voiceBroughtWord = Math.max(voiceBroughtWord, aim);
}

const showLineHeight = rangeField($(".line-height-field"), (v) => setLineHeight(v));
const showParaSpace = rangeField($(".para-space-field"), (v) => setParaSpace(v));

function setLineHeight(v, keep = true) {
  const set = () => {
    v = prefs.save("lineHeight", v); // nothing is stored until the default is left
    root.style.setProperty("--line-height", String(v / 100));
    showLineHeight(v);
  };
  if (keep) keepPlace(set); else set();
}

function setParaSpace(v, keep = true) {
  const set = () => {
    v = prefs.save("paraSpace", v);
    root.style.setProperty("--para", String(v / 100));
    showParaSpace(v);
  };
  if (keep) keepPlace(set); else set();
}

function setLayout(name, keep = true) {
  const set = () => {
    const v = prefs.save("layout", name);
    root.dataset.layout = v;
    layoutInputs.forEach((input) => { input.checked = input.value === v; });
  };
  if (keep) keepPlace(set); else set();
}

function goSection(delta) {
  stopTake(); // as the chosen mockup does: the next scene is a new take
  endVoiceMove(); // the reader's own jump: the voice's move is over
  const els = main.querySelectorAll(".section");
  const target = els[Math.min(els.length - 1, Math.max(0, scripts.now.active + delta))];
  if (!target) return;
  bringSection(target);
}
function bringSection(section) {
  hideOwn();
  snap.stop(); // the jump wins over a glide by hand
  snapDisarm();
  reading.bring(section);
  followLine(); // at once, so quick repeated presses keep moving
}

// The browser's speech recognition turns the voice into words (Chrome sends
// the audio to Google for that, unless it can do it on this device); the
// script itself never leaves the page.
// Scrolled by hand, a section jump or the line moved: follow on from the line
// at the reading line (from the look `at`), marked there without scrolling. Still on
// the followed line, or on another line of its row, the place in it is kept.
// What was heard before (voiceHeard) is never followed from the new place.
function voiceFromReadingLine(at) {
  if (ownUp()) return; // the voice waits for the next line's first words, wherever the page is
  const shown = main.querySelector(".cur");
  const before = scripts.now.voice.follow;
  scripts.now.voice = voiceAt(scripts.now.voice, at.line, at.lastLine, voiceHeard, shown ? Number(shown.dataset.k) : undefined);
  const { follow } = scripts.now.voice;
  voiceBrought = at.line < 0 ? -1 : follow.line; // above the first line: none marked yet
  // The place kept on the line marked: so are the words marked heard in it (interim ones too).
  voiceBroughtWord = follow === before && shown && Number(shown.dataset.k) === voiceBrought ? voiceWord : follow.word;
  markLine(voiceBrought, false, voiceBroughtWord);
  ownAtRest(at);
}

// The line being read is pure white (CSS); the lines after it stay white.
// The prompter's own scroll is over at its "scrollend" where it was going (voiceTarget), when the reader
// takes over (handScroll), or after 2 s if none comes. Where the browser says when a scroll ends, a line
// heard while that move is still going is marked but waits (a scrollbar the page hears no press on can be
// dragged the same way meanwhile): the move ends where it was going and then brings it (voiceCatchUp);
// it ends anywhere else and the place comes from the reading line.
const SCROLLEND = "onscrollend" in window;
let voiceScrolling = false;
let voiceScrollTimer = 0;
let voiceTarget = NaN;
let voiceBrought = -1; // the line the voice last brought to the reading line, or found there
let voiceBroughtWord = 0; // and the next word to hear in it then
function endVoiceMove() {
  voiceScrolling = false;
  clearTimeout(voiceScrollTimer);
}
// A settings change puts the page in its new place at once, but the browser reports that scroll and its
// "scrollend" a frame later. A line heard in between has started a new move by then, and those late events
// are not the reader stopping it: the scroll is already counted here, and that one "scrollend" is let pass.
// A voice's move the jump cut off can still push the page a last step (up to some 80 px): not the reader either.
const JUMP_END_MS = 500; // it comes within a frame or two; later, a scroll is the reader's again
let jumpEndBy = -Infinity;
let jumpTo = 0;
const jumpDue = () => performance.now() < jumpEndBy;
function ownJump(from) {
  if (window.scrollY === from) return;
  scrollWas = jumpTo = window.scrollY;
  if (SCROLLEND) jumpEndBy = performance.now() + JUMP_END_MS;
}
function voiceCatchUp() {
  const cur = main.querySelector(".cur");
  if (!voiceOn || handScrolling || voiceScrolling || askShowing || ownUp() || !cur) return;
  if (Number(cur.dataset.k) !== voiceBrought || voiceWord !== voiceBroughtWord) markLine(Number(cur.dataset.k), true, voiceWord);
}
// The reader scrolls by hand (wheel, touch, keys, the scrollbar, any scroll that is not the voice's own
// move; a section jump ends the move itself): the voice's move is over, and until that scroll ends (its
// "scrollend", never while the scrollbar is held) words heard mark their line but do not move the page; then
// following goes on from the line at the reading line. Where the browser says when a scroll ends and the
// page did scroll, that end is waited for (a scrollbar the page hears no press on may be held still for a
// while), or the pointer moving with no button down half a second after its last sign, with 10 s after
// the last scroll as a last resort (a thumb held still that long cannot be told from one let go whose
// scrollend never came, and following must never stay stuck); otherwise (no scroll came, as a wheel at the
// top) half a second after the last sign.
let handScrolling = false;
let handHeld = false; // the page's scrollbar is held down: the reader's scroll lasts until it is let go
let handMoved = false; // the page scrolled during this scroll by hand
let handTimer = 0;
let handSignAt = -Infinity; // the last sign of the scroll by hand (a wheel turn, a touch, a key, a scroll)
function handScroll(moved = false) {
  endVoiceMove();
  if (!handScrolling) handMoved = false;
  handScrolling = true;
  handMoved ||= moved;
  handSignAt = performance.now();
  clearTimeout(handTimer);
  handTimer = setTimeout(handEnd, SCROLLEND && handMoved ? 10000 : 500);
}
function handEnd() {
  clearTimeout(handTimer);
  if (handHeld || !handScrolling) return;
  handScrolling = false;
  // At once, not at the next frame: a word heard in between must already follow on from the new place.
  if (voiceOn) followLine(); // the line at the reading line is the one being read
}
// Marks line `k` as being read, the words before its word `word` as heard, and (with `scroll`) brings the
// row of that next word to the reading line: a long line that wraps moves up a row at a time as it is read,
// so the reading line keeps up with the voice. Within one line the page only moves on, never back.
function markLine(k, scroll = true, word = 0, smooth = !reducedMotion.matches) {
  const el = main.querySelector(`[data-k="${k}"]`);
  const old = main.querySelector(".cur");
  if (old !== el) old?.classList.remove("cur");
  voiceWord = el ? word : 0;
  markSaid(el, word);
  if (!el) return;
  el.classList.add("cur");
  if (!scroll) return;
  const next = (word > 0 && wordRange(el, word)) || el;
  const top = reading.topFor(next);
  const same = k === voiceBrought;
  voiceBrought = k;
  voiceBroughtWord = word;
  if (same && top <= window.scrollY + 2) return;
  voiceMove(next, smooth);
}
/** Follow my voice brings `el` to the reading line: its own move, not the reader's. */
function voiceMove(el, smooth = !reducedMotion.matches) {
  voiceScrolling = true;
  clearTimeout(voiceScrollTimer);
  voiceScrollTimer = setTimeout(voiceMoveLate, 2000);
  aimVoice(reading.topFor(el));
  // Already there (the next line on the same row, or the page at its end): nothing scrolls, nothing waits. A
  // scroll of a pixel or two would come after the move had ended and be taken for one by hand.
  if (Math.abs(window.scrollY - voiceTarget) <= 2) { endVoiceMove(); return; }
  reading.bring(el, { smooth });
}

// A [Your words: …] question in the script (src/own-words.mjs has the stops and when the voice is at one).
function ownUp() { return scripts.now.ownWords.up >= 0; }
/** The first reminder of stop `n` in the script, from section `section` on. */
function ownStopEl(n, section = 0) {
  return [...main.querySelectorAll(`[data-own="${n}"]`)].find((el) => Number(el.closest(".section").dataset.i) >= section);
}
// A low reading line moves up just enough for the landing line to clear the controls.
// Both the script padding and the reading line use --line, so this needs no second scroll.
function ownLineLimit() {
  if (!ownUp()) return Infinity;
  const { ownWords: { stops, up }, voiceLines } = scripts.now;
  const cues = main.querySelectorAll(".own[aria-current]");
  const first = cues[0];
  if (!first) return Infinity;
  const lastLine = goOnWords(voiceLines, stops, up).at(-1)?.k ?? stops[up].next;
  const last = main.querySelector(`[data-k="${lastLine}"]`) || cues[cues.length - 1];
  const height = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top;
  return Math.max(viewHeight() * LINE.min, Math.floor(viewHeight() - dockWrap.offsetHeight - height - 16));
}

// A change of width or type size can rewrap every line above the pause.
function refitOwn({ keepLong = false } = {}) {
  setLine(lineFrac);
  if (!ownUp() || (keepLong && root.hasAttribute("data-long-question"))) return;
  const question = main.querySelector(".own[aria-current]");
  if (question) reading.bring(question);
}

// Short landing lines can share the three opening words. Mark the words in the script itself.
function markOwnHeard() {
  if (!saidMark) return;
  const { ownWords: { up, stops, heard }, voiceLines } = scripts.now;
  saidMark.clear();
  if (!heard) return;
  const words = goOnWords(voiceLines, stops, up).slice(0, heard);
  for (const [i, { k }] of words.entries()) {
    const range = wordRange(main.querySelector(`[data-k="${k}"]`), i - words.findIndex((w) => w.k === k));
    if (range) saidMark.add(range);
  }
}

function drawOwn() {
  const { up, section } = scripts.now.ownWords;
  root.toggleAttribute("data-own-words", up >= 0);
  for (const el of main.querySelectorAll(".own[aria-current]")) el.removeAttribute("aria-current");
  if (up >= 0) {
    for (const el of main.querySelectorAll(`[data-own="${up}"]`)) {
      if (Number(el.closest(".section").dataset.i) >= section) el.setAttribute("aria-current", "step");
    }
    markOwnHeard();
  }
  setLine(lineFrac);
}

function showOwn(n, section, heard = 0) {
  Object.assign(scripts.now.ownWords, { up: n, section, heard });
  drawOwn();
  runAuto(); // auto-scroll waits
  setStatus([...main.querySelectorAll(".own[aria-current]")].map((el) => el.textContent).join(". "));
}
function hideOwn() {
  if (!ownUp()) return;
  Object.assign(scripts.now.ownWords, { up: -1, heard: 0 });
  drawOwn();
  runAuto();
}
/** Space, arrow down, Play or a tap: on to the line after the reminder. */
function goOnOwn() {
  const script = scripts.now;
  const { next } = script.ownWords.stops[script.ownWords.up];
  if (voiceOn) script.voice = voiceGoOn(script.voice, script.ownWords, voiceHeard);
  leaveOwn(next);
}
/** On to spoken line `line`, its first `word` words heard. It is put on the reading line at once. */
function leaveOwn(line, word = 0) {
  const { ownWords: own, voiceLines } = scripts.now;
  endVoiceMove();
  snap.stop();
  snapDisarm();
  // The script ends with this one: it stays on the reading line, and is behind the reader now.
  const el = line < voiceLines.length ? main.querySelector(`[data-k="${line}"]`) : ownStopEl(own.up, own.section);
  own.ended = line >= voiceLines.length;
  if (!voiceOn) reading.bring(el);
  else if (own.ended) voiceMove(el, false);
  else { voiceBrought = -1; markLine(line, true, word, false); }
  lastScrollY = window.scrollY; // the page's own jump, so the control bar stays as it is
  hideOwn();
}
/**
 * With Follow my voice on, a reader who came to rest right before a reminder is at it when it is on the
 * reading line, or when the line before it is in another section (they jumped here): no word said would show it.
 */
function ownAtRest(at) {
  const { ownWords: own, voiceLines } = scripts.now;
  if (ownUp() || handScrolling) return;
  const n = stopAhead(own, at.line, voiceLines, at.section);
  if (n < 0 || own.stops[n].next !== at.line + 1) return;
  if (reading.topFor(ownStopEl(n, at.section)) <= window.scrollY + 2 || scripts.now.voiceSections[at.line] !== at.section) showOwn(n, at.section);
}
// 2 s on, the voice's own move is over. Short of where it was going, something stopped it on the way (a
// scrollbar the page hears no press on, dragged the same way and held there): that is the reader's scroll,
// and the page waits for its end. Where it was going, a line read meanwhile is brought now.
function voiceMoveLate() {
  if (Math.abs(window.scrollY - voiceTarget) > 2) { handScroll(true); return; }
  voiceScrolling = false;
  voiceCatchUp();
}
// Where the voice's own move ends: the scroll top asked for, as far as the page can scroll.
function aimVoice(top) {
  const view = document.scrollingElement;
  voiceTarget = Math.max(0, Math.min(view.scrollHeight - view.clientHeight, top));
}

function setVoiceButton() {
  voiceBtn.dataset.state = voiceOn ? "on" : "off";
  voiceBtn.setAttribute("aria-pressed", String(voiceOn)); // a toggle, like the play button
  setAutoTip();
}

// The first time, the bar's voice button asks above itself (Lex's v10); after a yes it just turns on and off.
function toggleVoice() {
  if (voiceOn) { stopVoice(); setStatus("Follow my voice is off."); return; }
  if (!prefs.read("voiceOk")) {
    if (voicePop.matches(":popover-open")) voicePop.hidePopover();
    else { openNear("voice-pop", voiceBtn); $("#voice-yes").focus(); }
    return;
  }
  startVoice();
}

// Each start is a fresh recognition object (src/speech.mjs keeps them going).
const voiceLang = () => navigator.language || "en-US";
function newRecognition(local) {
  const r = new Recognition();
  r.continuous = true;
  r.interimResults = true;
  r.lang = voiceLang();
  if (local) r.processLocally = true;
  return r;
}
const voiceKeeper = Recognition && speechKeeper({
  make: newRecognition,
  onSession() {
    // The results start at zero again. A reconnect doesn't itself mean the reader paused.
    retakeSpeech = retakeSpeech && { final: 0, at: retakeSpeech.at };
    scripts.now.voice = voiceSession(scripts.now.voice);
    voiceHeard = [];
    voiceHold = voiceHoldSession(voiceHold, performance.now());
  },
  onResult: onVoiceResult,
  onReconnecting(on) { if (on) showToast(RECONNECTING); else hideToast(); },
  onLocalFailed() { voiceLocal = false; }, // its language pack went away: ask again next time
  onFatal(error) { stopVoice(VOICE_ERRORS[error] || "Follow my voice stopped. Turn it on again to retry."); },
});

function startVoice() {
  showAlert("");
  voiceOn = true;
  retakeSpeech = null;
  voiceKeeper.start({ local: voiceLocal });
  // On this device where the browser can (no network, so steadier); asked during the
  // click, as installing its language pack needs one. Until then, and otherwise, the
  // browser's own speech service.
  // One question at a time, even when voice is turned off and on quickly.
  if (!voiceLocal) {
    voiceAsking ||= speechOnDevice(Recognition, voiceLang()).finally(() => { voiceAsking = null; });
    voiceAsking.then((local) => { voiceLocal = local; if (voiceOn) voiceKeeper.useLocal(local); });
  }
  scripts.now.voice = voiceStart(reading.look().line);
  resumeAuto = autoOn; // also while it waits for the cue box: back when voice goes off, not when the box closes
  setAuto(false);
  setVoiceButton();
  setStatus("Listening. Read your script out loud.");
  ownAtRest(reading.look());
}

function stopVoice(message = "") {
  voiceOn = false;
  voiceKeeper?.stop();
  hideToast();
  setVoiceButton();
  main.querySelector(".cur")?.classList.remove("cur");
  markSaid(null);
  voiceWord = 0;
  if (message) showAlert(message);
  if (resumeAuto) {
    resumeAuto = false;
    setAuto(true); // while the cue box shows, the scrolling waits for it
  }
  queueMicrotask(scriptFree);
}

// Retake marks stay on this device. Key by the actual script, since two unrelated scripts
// can both have just an INTRO. When storage is full or blocked the download still works in this tab.
let unsavedRetakes = null;
function retakeBook() {
  if (unsavedRetakes) return unsavedRetakes;
  try {
    const saved = JSON.parse(store.get(STORED.retakes));
    if (Array.isArray(saved)) return saved;
  } catch { /* unreadable storage */ }
  return [];
}
function scriptRetakes() {
  const key = videoKey([scripts.now.text]);
  return retakeBook().filter((mark) => mark?.script === key);
}
function saveRetakes(book) {
  const saved = store.set(STORED.retakes, JSON.stringify(book));
  if (!saved && !unsavedRetakes) setStatus("Retakes can’t be saved on this device. Please download them before closing this tab.");
  unsavedRetakes = saved ? null : book;
  $('[data-action="retakes"]').title = saved ? "" : "Only in this tab. Download before closing.";
}
function showRetakes() {
  const button = $('[data-action="retakes"]');
  button.hidden = !scriptRetakes().length;
  button.querySelector("span").textContent = unsavedRetakes ? "Download retakes (only in this tab)" : "Download retakes";
}
function downloadRetakes() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(scriptRetakes(), null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${projectHere()}-retakes.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function retake(results, place) {
  const script = scripts.now;
  const follow = place || script.voice.heardPlace || script.voice.follow;
  // Finishing the last word already points at the next line. An immediate second
  // retake has no words yet, so it stays at the same start.
  const last = follow.last || follow;
  const current = main.querySelector(`[data-k="${last.line}"]`);
  if (!current) return;
  const sources = retakeLines(script.sections[script.voiceSections[last.line]].items, Number(current.dataset.source));
  const lines = [...main.querySelectorAll("[data-k]")].filter((el) => sources.includes(Number(el.dataset.source)));
  const start = retakeSentence(lines.map((el) => el.textContent), lines.indexOf(current), last.word + 1);
  const el = lines[start.line];
  const line = Number(el.dataset.k);
  const now = Date.now();
  const recording = obs.state === "on" && obs.recording;
  const book = retakeBook();
  book.push({ script: videoKey([script.text]), project: projectHere(), section: script.sections[script.voiceSections[line]].title,
    line: Number(el.dataset.source), word: start.word + 1, text: el.textContent, time: new Date(now).toISOString(),
    take: recording ? obs.take : null, recordingMs: recording ? Math.max(0, now - obs.since) : null });
  saveRetakes(book);
  showRetakes();
  // Forget both the bad take and the command, including any label they might have opened.
  script.voice = voiceFrom(script.voice, line, results);
  Object.assign(script.voice.follow, { word: start.word, moved: true });
  endVoiceMove();
  snap.stop();
  snapDisarm();
  voiceBrought = -1;
  markLine(line, true, start.word, false);
  lastScrollY = window.scrollY; // our jump, so the control bar stays tucked
}

// Each speech result event goes to ownWordsStep (src/own-words.mjs), which decides where the voice is and
// which link its label opens; the page marks that line and opens that link.
function onVoiceResult(e) {
  const script = scripts.now;
  // While the Producer's cue box shows, the host reads it, not the script: what is heard then, and until
  // the speech pauses after it closes, is never followed; following goes on from the same line after.
  const heard = Array.from(e.results, (r) => ({ transcript: r[0].transcript, isFinal: r.isFinal }));
  const now = performance.now();
  const first = retakeSpeech?.final ?? 0;
  // An interim guess can move the script before the service confirms "again".
  const place = retakeSpeech?.first === first ? retakeSpeech.place : script.voice.heardPlace || script.voice.follow;
  retakeSpeech = { ...retakeHearing(retakeSpeech, heard, now), first, place };
  const hold = voiceHeld(voiceHold, heard, now, askShowing);
  // Held words still end the wait after a hand scroll once every result is final (voiceHeldStep).
  if (hold !== voiceHold) { voiceHold = hold; voiceHeard = heard; script.voice = voiceHeldStep(script.voice, heard); return; }
  const results = voiceUnheld(heard, voiceHold);
  voiceHeard = results;
  const follow = retakeSpeech.pending || retakeSpeech.command ? retakeSpeech.place : script.voice.heardPlace || script.voice.follow;
  // A scripted “again” wins, even when the reader takes a breath right before it.
  if (!ownUp() && !handScrolling && !script.voice.waiting && follow.moved && script.voiceLines[follow.line]?.[follow.word] !== "again") {
    if (retakeSpeech.pending) return;
    if (retakeSpeech.command) { retake(results, retakeSpeech.place); return; }
  }
  const own = script.ownWords;
  const { section } = reading.look();
  const { voice, line, word, link, up, heard: goOnHeard } = ownWordsStep(script.voiceLines, script.voice, results, own,
    { links: voiceLinks(scripts.now.sections, scripts.now.active, screenUrl), shownUrl: script.shownUrl, sectionOf: script.voiceSections, section });
  // At a reminder while the reader scrolls: where the scroll ends says whether it shows.
  if (up >= 0 && !ownUp() && handScrolling) return;
  script.voice = voice;
  const cur = main.querySelector(".cur");
  if (up >= 0) {
    if (own.up !== up) { showOwn(up, section, goOnHeard); voiceMove(ownStopEl(up, section)); }
    else if (own.heard !== goOnHeard) {
      own.heard = goOnHeard;
      markOwnHeard();
    }
  } else if (ownUp()) leaveOwn(line, word);
  // While the reader scrolls, the line and its words are marked but the page is not moved: the place comes
  // from the scroll. While the voice's own move goes on, the row waits for it to end (voiceCatchUp).
  else if (line >= 0 && (!cur || Number(cur.dataset.k) !== line || word !== voiceWord)) markLine(line, !handScrolling && !(SCROLLEND && voiceScrolling), word);
  if (!link) return;
  scripts.unsettle();
  showLink(link.s, link.l, false);
}

const VOICE_ERRORS = {
  "not-allowed": "The microphone is blocked. Allow it for this page to use Follow my voice.",
  "service-not-allowed": "This browser does not allow speech recognition here. Follow my voice is off.",
  "audio-capture": "No microphone found. Follow my voice is off.",
  network: "Your browser could not reach its speech service. Some browsers (like Vivaldi or Brave) cannot use it; try Chrome or Edge. Follow my voice is off.",
  "language-not-supported": "The browser's speech service does not support your language. Follow my voice is off.",
  "start-failed": "Follow my voice could not start in this browser; try Chrome or Edge. Follow my voice is off.",
};

function publicBase() {
  return /^https?:$/.test(location.protocol) ? location.origin + location.pathname : `${SITE}/`;
}

async function copyText(text, ask) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt(ask, text);
    return false;
  }
}

// Copy link confirms on its own menu item, like Wait for MCP: Copied and a check for 2 seconds.
let linkCopiedTimer = 0;
async function copyLink(button) {
  const { text, saved, name } = scripts.now; // the script may change while it is packed
  const link = `${publicBase()}#s=${await encodeScript(text)}${linkExtras(preset, saved, name)}`;
  if (!(await copyText(link, "Copy this link. The script is inside it:"))) return;
  const label = button.querySelector(".share-label");
  button.setAttribute("data-copied", "");
  label.textContent = "Copied";
  clearTimeout(linkCopiedTimer);
  setStatus("Link copied."); // read out once; the label is only what you see
  linkCopiedTimer = setTimeout(() => { button.removeAttribute("data-copied"); label.textContent = "Copy link"; }, 2000);
}

// The paste window's "Camera cues" list: the cue lines CamFrame can act on (cueChoices in core.mjs,
// the layout Scenes first), only while the link answers; otherwise one line says what to do.
function showCueMenu() {
  const live = camframe.on && (camframe.state === "on" || camframe.state === "reconnecting");
  const pick = pasteDialog.querySelector(".cue-pick");
  const off = pasteDialog.querySelector(".cue-off");
  off.hidden = live;
  // CamFrame's switch is under Saves to: by the record light with OBS on; with OBS off, under OBS's dot, where on a
  // computer Saves to shows only once the dot is pointed at or tabbed to, and on a touch screen always. A phone or a
  // narrow window (640px and less, as the page's style has it) shows only its folder, not the words "Saves to" (TOOLS-541).
  const dot = noHover.matches
    ? "tap the folder line under the dot at the top"
    : `point at the dot at the top (or tab to it) and open ${matchMedia("(max-width: 640px)").matches ? "the folder line" : "Saves to"} under it`;
  off.textContent = camframe.on
    ? "Camera cues show here once CamFrame answers: open CamFrame with its Prompter link on." +
      (obs.on ? "" : ` To turn CamFrame off, ${dot}.`)
    : obs.on
      ? "Camera cues show here when CamFrame is connected: turn on CamFrame under Saves to, by the record light, and open CamFrame with its Prompter link on."
      : `Camera cues show here when CamFrame is connected: ${dot}, turn on CamFrame there, and open CamFrame with its Prompter link on.`;
  // The row may hold the focus when the link drops: the text takes it, so the keyboard is never lost, and the
  // window says why the list went.
  if (!live && !pick.hidden && pasteDialog.open) {
    if (pick.contains(document.activeElement)) $("#paste-text").focus();
    if (camframe.state !== "lost") setStatus(off.textContent); // "not found" is said by the link itself
  }
  pick.hidden = !live;
  const line = pasteDialog.querySelector(".cue-layouts");
  if (!live) { line.hidden = true; const note = $(".paste-error"); if (note.dataset.cue) note.hidden = true; return; } // a note about the list goes with the list
  // Where the two layouts stand in CamFrame, in one line (the window that used to say it is gone). With this
  // window open it is read out each time it settles on new words (not "Saving…"), a moment after the change
  // (so it comes after a link message, though whether a screen reader finishes that one first is untried);
  // with the window closed the Prompter says nothing (a save by itself is quiet).
  // While reconnecting the old words keep their room but cannot be read (the text box below must not jump).
  const words = layoutsLine(camframe.layouts && layoutPlan(camframe.layouts), { saving: camframe.saving, problem: camframe.problem });
  line.textContent = camframe.state === "on" || (camframe.state === "reconnecting" && line.textContent) ? words : "";
  line.style.visibility = camframe.state === "on" ? "" : "hidden";
  line.classList.toggle("error-text", Boolean(line.textContent) && !/^(Camera layouts are saved|Saving)/.test(line.textContent));
  line.hidden = !line.textContent;
  clearTimeout(layoutsSay.timer);
  if (pasteDialog.open && !line.hidden && camframe.state === "on" && !camframe.saving && line.textContent !== layoutsSay.said) {
    layoutsSay.timer = setTimeout(() => {
      if (!pasteDialog.open || line.hidden || camframe.state !== "on" || line.textContent === layoutsSay.said) return;
      layoutsSay.said = line.textContent;
      setStatus(line.textContent);
    }, 600);
  }
  // The layout Scenes first, but only those CamFrame lists: an older CamFrame, or no room, never saved them.
  const scenes = (camframe.layouts ? camframe.layouts.scenes : camframe.scenes).filter((n) => typeof n === "string");
  const choices = cueChoices(scenes, [LAYOUT_LARGE, LAYOUT_SMALL].filter((n) => scenes.some((s) => s.toLowerCase() === n.toLowerCase())));
  const select = pasteDialog.querySelector(".cue-select");
  const key = choices.map((c) => c.text).join("\n");
  if (select.dataset.key === key) return; // a check every 10 s must not reset the choice
  const chosen = select.value;
  select.dataset.key = key;
  // A blank first option: a choice that vanishes from CamFrame never turns into another cue by itself.
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = "Choose a cue…";
  select.replaceChildren(blank, ...choices.map((c) => { const o = document.createElement("option"); o.value = c.text; o.textContent = c.label; return o; }));
  select.value = choices.some((c) => c.text === chosen) ? chosen : "";
}

// Puts the chosen cue on its own line at the cursor and says so (`cueInsertion` in core.mjs decides where, by
// the format's own reading: never over a selection, never inside a line, never ahead of a section's links or
// question line). Where the cue would be skipped when the script is read (above the first title, outside the
// start and end markers) nothing is put in and the window says so.
function insertCue() {
  const text = $("#paste-text");
  const cue = pasteDialog.querySelector(".cue-select").value;
  const error = $(".paste-error");
  if (!cue) {
    error.hidden = false;
    error.dataset.cue = "1";
    error.textContent = "Choose a camera cue in the list first.";
    pasteDialog.querySelector(".cue-select").focus(); // so a second try is felt: the list takes the keyboard
    return;
  }
  const place = cueInsertion(text.value, text.selectionEnd, cue);
  if (!place) {
    error.hidden = false;
    error.dataset.cue = "1";
    error.textContent = "Put the cursor under a section title (a line like ### **INTRO · 00:00**) first: a camera cue above the first title, or outside the script's start and end markers, is skipped.";
    text.focus();
    return;
  }
  error.hidden = true;
  delete error.dataset.cue;
  text.focus();
  text.setSelectionRange(place.at, place.at);
  // As typed text, so Undo (Ctrl+Z) takes it back; setRangeText is the fallback.
  if (!document.execCommand("insertText", false, place.insert)) { text.setRangeText(place.insert, place.at, place.at, "end"); text.dispatchEvent(new Event("input", { bubbles: true })); }
  clearTimeout(layoutsSay.timer); // the insert's words must not be overwritten by a line read-out that is due
  setStatus(`Inserted camera cue ${cue}`);
}

// Choosing a cue ends the "choose one" note.
pasteDialog.querySelector(".cue-select").addEventListener("change", () => {
  const note = $(".paste-error");
  if (note.dataset.cue) { note.hidden = true; delete note.dataset.cue; }
});

$("#paste-text").addEventListener("input", (event) => {
  $(".paste-error").hidden = true;
  showQuoteWarning(event.target.value, $(".paste-warning"));
});

function showQuoteWarning(text, warning) {
  const entry = /spotlight/i.test(text) && parse(text).flatMap((s) => s.entries).find((e) => e.spotProblem === missingSpotQuote);
  const message = entry ? `Line ${entry.line}: ${entry.spotProblem}` : "";
  if (warning.textContent === message) return;
  warning.hidden = !message;
  warning.textContent = message;
}

// Practise on a copy. Neither the open script nor a draft in Paste a script changes.
const quoteDemo = $("#quote-demo");
const quoteText = quoteDemo.querySelector("textarea");
const checkDemoQuote = () => showQuoteWarning(quoteText.value, quoteDemo.querySelector('[role="status"]'));
quoteText.addEventListener("input", checkDemoQuote);
function tryQuote() {
  setAuto(false);
  const at = DEMO_SCRIPT.indexOf('"]', DEMO_SCRIPT.indexOf("[Spotlight:"));
  quoteText.value = DEMO_SCRIPT.slice(0, at) + DEMO_SCRIPT.slice(at + 1);
  quoteText.setSelectionRange(at, at);
  checkDemoQuote();
  showDialog(quoteDemo);
}

function openPaste() {
  $(".paste-error").hidden = true;
  pasteStatus.textContent = ""; // the last insert's words are not news again
  showCueMenu();
  showDialog(pasteDialog);
  $("#paste-text").focus();
  layoutsSay.said = ""; // opening the window reads the line once (showCueMenu, after the window has settled)
  showCueMenu();
}

async function submitPaste() {
  const ok = await openScript($("#paste-text").value, { byHand: true });
  if (!ok) {
    const err = $(".paste-error");
    err.hidden = false;
    delete err.dataset.cue; // this one stays whatever the list does
    err.textContent = "No sections found. Each section starts with a title line like: ### **INTRO · 00:00**";
    return;
  }
  showAlert("");
  pasteDialog.close();
  setStatus("Opened pasted script"); // after the window: its own status line goes away with it
}

async function loadFile(file) {
  if (!file) return;
  if (file.size > MAX_DECODED_BYTES) { showAlert("That file is too large for a script."); return; }
  const saved = localDay(file.lastModified); // read now: a slow file (cloud) can take a while to read
  const request = scripts.ask();
  showAlert("");
  const fail = (why) => {
    if (request()) showAlert(why); // else a newer file, link, script or the start screen came while it was read
    gaveUp(request);
  };
  let text;
  try { text = await file.text(); } catch { return fail(`${file.name} could not be read.`); }
  // The takes' folder is named after the file (TOOLS-499), unless the script has a # Title of its own.
  if (!(await openScript(text, { label: `Loaded ${file.name}`, saved, name: file.name.replace(/\.(md|markdown|txt)$/i, ""), request }))) {
    fail(`No sections found in ${file.name}. Each section starts with a title line like: ### **INTRO · 00:00**`);
  }
}

window.addEventListener("scroll", () => reading.ask(), { passive: true });
for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
  window.addEventListener(type, () => { cueArmed = true; }, { capture: true, passive: true });
}

// The control bar tucks away while scrolling down (by hand, auto-scroll or
// voice) and comes back when scrolling up, near the bottom edge, or on focus.
const dockEl = $(".dock");
let lastScrollY = window.scrollY;
let mouseNearBottom = false;
let lastTouch = 0;
function tuckDock(tucked) {
  // Only keyboard focus holds the bar: a clicked or tapped button keeps focus too.
  if (tucked && (mouseNearBottom || dockEl.querySelector(":focus-visible") || document.querySelector(".pop:popover-open, .cam-tip:popover-open"))) return;
  dockEl.dataset.tucked = String(tucked);
}
window.addEventListener("scroll", () => {
  const y = window.scrollY;
  if (Math.abs(y - lastScrollY) < 6) return;
  tuckDock(y > lastScrollY && y > 40);
  lastScrollY = y;
}, { passive: true });
// While the mouse rests near the bottom edge the bar stays, even during auto-scroll.
// A tap also sends a mousemove at the tap point; those are ignored.
document.addEventListener("touchstart", () => { lastTouch = Date.now(); mouseNearBottom = false; }, { passive: true, capture: true });
document.addEventListener("mousemove", (e) => {
  if (Date.now() - lastTouch < 1000) return;
  mouseNearBottom = e.clientY > window.innerHeight - 110;
  if (mouseNearBottom) tuckDock(false);
}, { passive: true });
document.documentElement.addEventListener("mouseleave", () => { mouseNearBottom = false; });
dockEl.addEventListener("focusin", () => { if (dockEl.querySelector(":focus-visible")) tuckDock(false); });
// A phone can report a resize just because its address bar moved during a swipe.
// Rewrap after a width change, but let a long question keep scrolling when only height changes.
let lastWidth = root.clientWidth;
window.addEventListener("resize", () => {
  refitOwn({ keepLong: lastWidth === root.clientWidth && root.hasAttribute("data-long-question") });
  lastWidth = root.clientWidth;
  updateActive();
  showWidth();
});
noHover.addEventListener("change", () => { setLine(lineFrac); updateActive(); placePill(); }); // a touch screen shows Saves to at the top, and may give it room
// Scrolling by hand while following the voice: continue from where the reader looks (TOOLS-466).
// A wheel, touch, scroll key or scrollbar press ends the voice's move at once, and so does any scroll
// that is not heading where the voice's own move is going (a scrollbar the page hears no press on, as
// overlay scrollbars and Firefox's); only a scrollend where that move was going is the voice's.
// The cue box's text and the popovers scroll themselves and keep the turn (overscroll-behavior: contain). The open
// scene rail scrolls itself only while there is more of it that way (dir: 1 down, -1 up, 0 either); with
// nothing left to scroll there the turn is the script's, so snap to the line moves it as anywhere else.
const scrollsItself = (el, dir) => {
  const box = el?.closest?.(".ask-text, .pop, .rec-rail");
  if (!box || !box.matches(".rec-rail")) return Boolean(box);
  if (getComputedStyle(box).overflowY === "hidden" || box.scrollHeight <= box.clientHeight) return false;
  return dir > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : dir < 0 ? box.scrollTop > 0 : true;
};
for (const type of ["wheel", "touchmove"]) {
  window.addEventListener(type, (e) => {
    // They scroll themselves, never the script; a wheel turn with no button down there still lets go of
    // a scrollbar the page never heard released.
    if (scrollsItself(e.target, type === "wheel" ? Math.sign(e.deltaY) : 0)) { if (type === "wheel" && !e.buttons) handLetGo(); return; }
    if (type === "wheel" && !e.buttons) handHeld = false; // a scrollbar release the page never heard
    handScroll();
    if (voiceOn) reading.ask({ voice: true });
  }, { passive: true });
}
// Snap to the line: the wheel never scrolls the script itself. Each nudge glides a line (a flick several,
// snapWheel) onto the reading line. Pinch zoom (Ctrl), sideways scrolling, the boxes that scroll themselves,
// a dialog, a popover under the pointer and the reading line being dragged keep the browser's own wheel.
window.addEventListener("wheel", (e) => {
  if (e.ctrlKey || e.shiftKey || isEmpty() || lineDrag || document.querySelector("dialog[open]")) return;
  if (scrollsItself(e.target, Math.sign(e.deltaY)) || e.target.closest?.("dialog, :popover-open")) return;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  if (ownUp()) {
    // Leave room to scroll through a question longer than the screen.
    if (!root.hasAttribute("data-long-question")) e.preventDefault();
    return;
  }
  e.preventDefault();
  const lineH = snapLineH();
  const dy = e.deltaY * (e.deltaMode === 1 ? lineH : e.deltaMode === 2 ? window.innerHeight : 1);
  snapDisarm();
  const { g, n, dir } = snapWheel(snapWheelState, dy, performance.now(), lineH);
  snapWheelState = g;
  if (n) snap.step(dir, n);
}, { passive: false });
// A touch drops a glide where it is and scrolls as usual; let go, the page settles once it stops.
document.addEventListener("touchstart", () => { snapTouching = true; snapTouchMoved = false; snapDisarm(); snap.stop(); }, { passive: true, capture: true });
for (const type of ["touchend", "touchcancel"]) {
  document.addEventListener(type, (e) => {
    if (e.touches.length) return;
    snapTouching = false;
    if (snapTouchMoved) snapArm();
  }, { passive: true, capture: true });
}
window.addEventListener("scroll", () => {
  if (snapTouching) snapTouchMoved = true;
  if (snapArmed && !snap.gliding) snapArm(); // still moving (a flick's momentum, Home or End): wait for the stop
}, { passive: true });
let scrollWas = window.scrollY;
window.addEventListener("scroll", () => {
  const was = scrollWas;
  scrollWas = window.scrollY;
  if (!voiceOn || scrollWas === was) return; // (already counted: ownJump)
  if (voiceScrolling && !handScrolling && Math.abs(voiceTarget - scrollWas) <= Math.abs(voiceTarget - was)) return;
  if (jumpDue() && !handScrolling) return; // the cut-off move's last step: put back at its "scrollend"
  handScroll(true);
}, { passive: true });
// The page's own scrollbar (its pointer lands on the root, right of the page's width), held until let go:
// its release, the window losing focus, or any sign that no button is held any more (a press elsewhere,
// the pointer moving with no button down), so a release the page never hears cannot keep it held.
const handLetGo = () => { if (!handHeld) return; handHeld = false; handEnd(); snapArm(); };
document.addEventListener("pointerdown", (e) => {
  const root = document.documentElement;
  if (e.target === root && e.clientX >= root.clientWidth) { handHeld = true; handScroll(); } else handLetGo();
}, { passive: true, capture: true });
window.addEventListener("pointerup", handLetGo, { passive: true, capture: true });
window.addEventListener("pointercancel", handLetGo, { passive: true, capture: true });
window.addEventListener("pointermove", (e) => {
  if (e.buttons) return;
  if (handHeld) handLetGo();
  else if (handScrolling && performance.now() - handSignAt > 500) handEnd(); // a scrollbar let go unheard
}, { passive: true, capture: true });
window.addEventListener("blur", handLetGo); // the window itself (not captured, so no element's blur)
window.addEventListener("scrollend", () => {
  const late = jumpDue();
  jumpEndBy = -Infinity;
  if (handHeld) return; // the thumb is still held: the place comes when it is let go
  if (snap.gliding) return; // each frame of a snap glide is a scroll of its own: the glide's end says when it lands
  const ours = voiceScrolling && !handScrolling && Math.abs(window.scrollY - voiceTarget) <= 2;
  if (late && voiceOn && !handScrolling && !ours) {
    if (voiceScrolling && Math.abs(voiceTarget - jumpTo) > 2) return; // a new move goes on, and ends by itself
    if (window.scrollY === jumpTo) return;
    const from = window.scrollY;
    window.scrollTo({ top: jumpTo });
    ownJump(from);
    return;
  }
  endVoiceMove();
  if (ours) { voiceCatchUp(); return; }
  handScrolling = true;
  handEnd();
});
clockBtn.addEventListener("click", startClock);
autoBtn.addEventListener("click", toggleAuto);
// The button shows whether it is on; the first turn-on waits for the yes in its popover.
voiceBtn.addEventListener("click", toggleVoice);
$("#voice-yes").addEventListener("click", () => { prefs.save("voiceOk", true); voicePop.hidePopover(); startVoice(); });
$("#voice-no").addEventListener("click", () => voicePop.hidePopover());
// The files list: a star makes that take the scene's best; the folder's name is typed here, or goes back to the agent's.
filesList.addEventListener("click", (e) => {
  const star = e.target.closest(".star");
  if (star && !star.disabled) starFile(Number(star.dataset.s), Number(star.dataset.t));
});
// The paths follow the typing; once it is done (Enter or leaving the field) the box shows the clean name and the best takes are marked under it.
const folderNamed = (value) => {
  keepFolderName(value);
  folderInput.value = projectHere();
  drawRecord();
  drawFiles();
  drawMark();
  sendFavourites();
};
folderInput.addEventListener("input", () => { keepFolderName(folderInput.value); drawRecord(); drawFiles(); });
folderInput.addEventListener("change", () => folderNamed(folderInput.value));
nameReset.addEventListener("click", () => { folderNamed(""); folderInput.focus(); });
$(".prev").addEventListener("click", () => goSection(-1));
$(".next").addEventListener("click", () => goSection(1));
widthSteps.forEach((btn) => btn.addEventListener("click", () => setWidth(btn.dataset.widthStep)));
layoutInputs.forEach((input) => input.addEventListener("change", () => setLayout(input.value)));
showInputs.forEach((input) => input.addEventListener("change", () => setTextOnly(input.value === "text")));
markInputs.forEach((input) => input.addEventListener("change", () => {
  if (!prefs.save("bestMark", input.value === "on")) obs.forgetFavourites(); // a star still waiting for OBS is dropped
  drawMark();
  sendFavourites(); // Plain sends nothing; the 0- already given stays
}));
camframeBtn.addEventListener("click", () => setCamframeOn(!camframe.on));
// Safari and older Firefox send a tap's click as a plain MouseEvent with no pointer type, so the press before it says.
let camframePress = "";
camframeBarBtn.addEventListener("pointerdown", (e) => { camframePress = e.pointerType; });
camframeBarBtn.addEventListener("pointercancel", () => { camframePress = ""; }); // the touch became a scroll: no click follows
camframeBarBtn.addEventListener("click", (e) => {
  const by = e.pointerType || camframePress;
  camframePress = "";
  // Not found on a touch screen: the first tap shows the tip with its link (no hover there), the next is the switch.
  if (camframe.state === "lost" && (by === "touch" || by === "pen") && !camframeTip.matches(":popover-open")) return showCamframeTip(0);
  setCamframeOn(!camframe.on);
});
obsBtn.addEventListener("click", () => setObsOn(!obs.on));
obsPassword.addEventListener("change", () => setObsPassword(obsPassword.value));
obsAddressBox.addEventListener("change", () => setObsAddress(obsAddressBox.value));
// A tap on the closed strip only opens the rail (the scene that appears under the finger is not pressed);
// the rail itself keeps focus, so it stays open until the next tap picks a scene or a take, or a tap elsewhere.
let railOpening = false;
recRail.addEventListener("pointerdown", (e) => { railOpening = e.pointerType !== "mouse" && !e.target.closest(".rail-go, .rail-take, .rail-all"); });
recRail.addEventListener("pointercancel", () => { railOpening = false; }); // the touch became a scroll: no click follows
recRail.addEventListener("click", (e) => {
  if (railOpening) { railOpening = false; recRail.focus(); return; }
  if (e.target.closest(".rail-all")) openScenes();
  const b = e.target.closest(".rail-go, .rail-take");
  if (b) railPress(b);
  if (e.detail && recRail.contains(document.activeElement)) document.activeElement.blur(); // see letGo
});
// Esc closes the rail a keyboard (or a tap) opened: focus goes to the record light, and the key does nothing else.
recRail.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  e.stopPropagation();
  if (recRail.matches(":hover")) recRail.dataset.shut = ""; // a mouse resting over it does not hold it open; it opens again once the mouse comes back
  recLight.focus();
  if (recRail.contains(document.activeElement)) document.activeElement.blur(); // no light to go to
});
recRail.addEventListener("pointerleave", () => { delete recRail.dataset.shut; });
scenesList.addEventListener("click", (e) => {
  const row = e.target.closest(".scene-row");
  if (!row) return;
  closeScenes(!e.detail);
  goScene(Number(row.dataset.i));
});
$(".scenes-close").addEventListener("click", (e) => closeScenes(!e.detail));
scenesPage.addEventListener("cancel", () => { scenesKeyed = true; }); // Esc
scenesPage.addEventListener("close", () => {
  // The browser gives focus back to All scenes, which would hold the rail open.
  const keyed = scenesKeyed;
  scenesKeyed = false;
  if (!recRail.contains(document.activeElement)) return;
  if (keyed && recOn()) recLight.focus();
  else document.activeElement.blur();
});
// A held Enter on the light presses it once, as a held R does (the browser repeats a held key's click).
recLight.addEventListener("keydown", (e) => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); });
// OBS's folder may have changed in OBS meanwhile; CamFrame's switch sits in the files popover, so opening it checks CamFrame again.
obsPop.addEventListener("toggle", (e) => { if (e.newState === "open" && obs.state === "on") askObsDir(); });
filesPop.addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  camframe.check();
  if (obs.state === "on") { askObsDir(); askAddOn(); } // the add-on may have been added since
});
// A backstop: where a step sits may have changed while the look popover was shut.
$("#look-pop").addEventListener("toggle", (e) => { if (e.newState === "open") showWidth(); });
// An outside press can close a popover or blur the scene rail before the click.
// Remember it for both ways to leave a question: the reading line and the script.
let dismissingPanel = false;
stageEl.addEventListener("pointerdown", (e) => {
  dismissingPanel = Boolean(document.querySelector(":popover-open")) ||
    (recRail.contains(document.activeElement) && !recRail.contains(e.target));
}, { capture: true });
stageEl.addEventListener("click", (e) => {
  if (!ownUp() || askShowing || dismissingPanel || window.getSelection()?.isCollapsed === false) return;
  if (e.target === stageEl || (main.contains(e.target) && !e.target.closest("a, button"))) goOnOwn();
});
main.addEventListener("click", (e) => {
  const b = e.target.closest(".link, .mark, .inlink");
  if (!b) return;
  // A link inside a line is a real link: with a modifier key it opens in a new tab as usual.
  if (b.matches(".inlink")) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
  }
  showLink(Number(b.dataset.s), Number(b.dataset.l), true);
});
const KEEP_OPEN = new Set(["mcp", "connect", "close-screen", "copy-link", "retry-pages"]);
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-action]");
  const action = button?.dataset.action;
  if (!action) return;
  if (button.closest(".pop") && !KEEP_OPEN.has(action)) hidePopovers(); // these confirm in place
  if (action === "open-file") fileInput.click();
  else if (action === "open-folder") openVideoFolder();
  else if (action === "paste") openPaste();
  else if (action === "try-quote") {
    if (e.detail) button.blur(); // after Done, Space resumes scrolling unless the button was reached by keyboard
    tryQuote();
  }
  else if (action === "open-paste") submitPaste();
  else if (action === "insert-cue") insertCue();
  else if (action === "close-dialog") button.closest("dialog").close();
  else if (action === "retakes") downloadRetakes();
  else if (action === "copy-link") copyLink(button);
  else if (action === "start") { showAlert(""); history.pushState(null, "", plainAddress()); showStart(); }
  else if (action === "demo") { showAlert(""); openDemo(); }
  else if (action === "continue") { showAlert(""); openScript(store.get(LAST_KEY) || "", { label: "Your last script", saved: store.get(LAST_SAVED_KEY), name: store.get(STORED.lastName) || "", studioId: store.get(STORED.lastStudio) || "" }); }
  else if (action === "mcp") pressMcp(button);
  else if (action === "dismiss") showAlert("");
  else if (action === "connect") connectAndPreopen();
  else if (action === "close-screen") closeScreen();
  else if (action === "retry-pages") retryPages();
  else if (action === "hint-ok") hideHint();
  else if (action === "ask-use") askUse();
  else if (action === "ask-skip") askSkip();
  else if (action === "redo") showLink(Number(button.dataset.s), Number(button.dataset.l), true);
  else if (action === "rec") toggleTake(e.detail > 0);
  else if (action === "rec-star") starShownTake();
  if (e.detail && button.closest(".rec")) button.blur(); // see letGo
});
// One file input for the start screen and the Open menu.
fileInput.addEventListener("change", () => {
  loadFile(fileInput.files[0]);
  fileInput.value = "";
});
document.addEventListener("dragover", (e) => {
  if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
  e.preventDefault();
  document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
document.addEventListener("drop", (e) => {
  document.body.classList.remove("dropping");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  loadFile(file);
});
// Fires for Back/Forward and for a new #s= link pasted into the address bar.
// Back to an entry without a script link shows the start screen.
window.addEventListener("popstate", () => { showAlert(""); route(); });
document.addEventListener("keydown", (e) => {
  if (askKey(e)) return; // the Producer's cue box, open or waiting, takes its keys first
  if (isEmpty() || document.querySelector("dialog[open]") || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest("textarea, select, input:not([type=range])")) return;
  const k = e.key;
  // Esc also closes the rail the mouse alone opened (focus elsewhere), until the mouse leaves and comes back.
  if (k === "Escape" && !recRail.hidden && recRail.matches(":hover") && !recRail.hasAttribute("data-shut") && !document.querySelector(":popover-open")) { recRail.dataset.shut = ""; return; }
  // A focused slider keeps its arrow keys, Home and End (they change it, never scroll the page); every other shortcut still works.
  if (e.target.matches?.("input[type=range]") && (k.startsWith("Arrow") || k === "Home" || k === "End")) return;
  // The focused reading line keeps its keys (arrows, Page Up/Down, Home, End).
  if (e.target.closest(".line-handle") && LINE_KEYS.includes(k)) return;
  if (e.target.closest(".edge") && EDGE_KEYS.includes(k)) return; // the edge's own width keys
  // Space on these buttons (and the Producer's cue pill, Use and Skip in its box, the strip's buttons, the record light, its star and the rail) presses them; on the control bar and the links it still means auto-scroll.
  // letGo: the record light, its star and the rail let go of focus after a mouse click or a tap, so Space
  // there presses them only when reached by keyboard, and never stops a take by surprise after a click.
  if (k === " " && e.target.closest(".note-row, .pop, .ask-box, .ask-pill, .next-up button, .rec, .rec-rail, .spot button")) return;
  if (ownUp() && ["ArrowDown", "ArrowUp", "Home", "End"].includes(k) && scrollsItself(e.target, k === "ArrowDown" || k === "End" ? 1 : -1)) return;
  if (ownUp() && (k === " " || k === "ArrowDown")) { e.preventDefault(); if (!e.repeat) goOnOwn(); return; } // a held key goes on once
  if (ownUp() && ["ArrowUp", "Home", "End"].includes(k)) hideOwn(); // back to the script, which the key then moves
  if (k === " ") { e.preventDefault(); toggleAuto(); }
  else if (k === "ArrowRight" || k === "PageDown") { e.preventDefault(); goSection(1); }
  else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); goSection(-1); }
  // Up and down glide a line onto the reading line (snap to the line); in a box that scrolls itself they scroll it.
  else if ((k === "ArrowDown" || k === "ArrowUp") && !scrollsItself(e.target, k === "ArrowDown" ? 1 : -1)) {
    e.preventDefault();
    handScroll();
    snapDisarm();
    snap.step(k === "ArrowDown" ? 1 : -1);
  }
  // Home and End: the browser jumps (the reader takes over from the voice) and the page settles on a line.
  else if (SCROLL_KEYS.includes(k)) { handScroll(); if (!scrollsItself(e.target, k === "End" ? 1 : -1)) snapArm(); }
  else if (k === "+" || k === "=") setSize(curSize() + 4);
  else if (k === "-" || k === "_") setSize(curSize() - 4);
  else if (k === "]" || k === "[") setSpeed(speed + (k === "]" ? 10 : -10));
  else if ((k === "r" || k === "R") && obs.on) { e.preventDefault(); if (!e.repeat) toggleTake(); } // a held key (or a pedal) presses once
  else if (k === "f" || k === "F") {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
  }
  else if (/^[1-9]$/.test(k)) showLink(scripts.now.active, Number(k) - 1, true);
});

voiceBtn.hidden = !Recognition;
setVoiceButton();
drawScreen();
setLine(prefs.read("line"));
setSpeed(speed);
setSize(prefs.read("size"));
setWidth(width, false);
setLineHeight(prefs.read("lineHeight"), false);
setParaSpace(prefs.read("paraSpace"), false);
setLayout(prefs.read("layout"), false);
setTextOnly(prefs.read("textOnly"), false);
camframe.turn(prefs.read("camframe"));
obsPassword.value = store.get(STORED.obsPassword) || "";
obsAddressBox.value = store.get(STORED.obsAddress) || "";
watchObsAccess();
setObsOn(prefs.read("obs"));
route();

if (typeof window.showDirectoryPicker === "function") {
  for (const button of document.querySelectorAll('[data-action="open-folder"]')) button.hidden = false;
}

async function openVideoFolder() {
  let request = null;
  const fail = (why) => {
    if (!request || request()) showAlert(why);
    if (request) gaveUp(request);
  };
  try {
    const picked = await window.showDirectoryPicker();
    request = scripts.ask(); // from here: a picker closed without a folder cancels nothing
    showAlert("");
    const folder = await suiteOpenBrowserVideoFolder(picked);
    const text = await videoScript(folder.readRole);
    if (text == null) return fail("No prompter.md or script.md found in this video folder.");
    if (new Blob([text]).size > MAX_DECODED_BYTES) return fail("That file is too large for a script.");
    if (!(await openScript(text, { name: folder.name, label: "Opened video folder", request }))) fail("No sections found in the video folder’s script.");
  } catch (error) {
    if (error.name === "AbortError") { if (request) gaveUp(request); return; }
    fail("Could not read this video folder.");
  }
}

// The screen stays on while a script is read, so it never goes dark in the middle of a take.
if (navigator.wakeLock) {
  const awake = keepAwake({
    ask: () => navigator.wakeLock.request("screen"),
    reading: () => !isEmpty() && document.visibilityState === "visible",
    busy: () => voiceOn || autoOn || Boolean(obs.recording),
  });
  for (const type of ["scroll", "keydown", "pointerdown"]) window.addEventListener(type, awake.used, { passive: true, capture: true });
  document.addEventListener("visibilitychange", awake.used); // coming back to the script is reading it; a hidden page gives the lock back
  new MutationObserver(awake.used).observe(root, { attributeFilter: ["data-view"] }); // a script opened or closed
  if (!isEmpty()) awake.used(); // a script opened while this page loaded, before the observer
  setInterval(awake.check, 1000); // sees a voice, auto-scroll or recording that stops by itself; it only compares a few values
}

studio = linkStudio($("techies-suite"), suiteCreateHelperClient(), scripts,
  () => autoOn || voiceOn || scripts.held(),
  (text, studioId, request) => {
    if (new Blob([text]).size <= MAX_DECODED_BYTES) return openScript(text, { studioId, request, quiet: !request });
  });
