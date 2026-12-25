// OBS link: starts and stops a take in OBS from the record light. It talks only to OBS's own
// WebSocket server (obs-websocket protocol v5, built into OBS 28 and later): on this computer, or at the
// address typed by the OBS dot for OBS on another computer or port (TOOLS-541), never a server, and sends OBS only the take's file name and the start and stop: never the script. The OBS
// password stays on this device; only OBS's answer to its challenge goes over the wire. Off until the
// user turns it on by the record light. Inlined into the page by scripts/build.mjs, so keep it import-free and
// use only `export function`/`export const` forms.

export const OBS_URL = "ws://127.0.0.1:4455";
export const OBS_PROTOCOL = "obswebsocket.json";
/** OBS's own default file name, put back when the name OBS had was one of ours. */
export const OBS_FORMAT = "%CCYY-%MM-%DD %hh-%mm-%ss";
/** OBS closes the connection with this code when the password is wrong. */
export const OBS_AUTH_FAILED = 4009;
/** Tries missed in a row before OBS counts as not found. */
export const OBS_MISSES = 3;
/**
 * The waits: before trying again after the first and second miss, between tries once not found, and for
 * an answer. `first`: at most, for the first word on whether OBS records after the link is turned on. `newer`: a recording OBS began more than this long after a stop was asked is another one.
 * `addOn`: between the two reads of the add-on's time (it writes every two seconds).
 */
export const OBS_DELAYS = { retry: [1000, 2000], again: 10_000, wait: 5000, newer: 2000, peers: 300, addOn: 3000, first: 10_000 };
/** The take memory keeps this many scripts. */
export const TAKES_KEPT = 20;
/** The take numbers kept per scene and script (the newest). */
export const TAKES_PER_SCENE = 99;
const OUTPUT_EVENTS = 1 << 6; // obs-websocket's EventSubscription.Outputs: RecordStateChanged
const OP = { hello: 0, identify: 1, identified: 2, event: 5, request: 6, response: 7 };
const FILENAME = { parameterCategory: "Output", parameterName: "FilenameFormatting" };

/** OBS's answer to its challenge: base64(sha256(base64(sha256(password + salt)) + challenge)). */
export async function obsAuth(password, { salt, challenge }, subtle = globalThis.crypto.subtle) {
  const sha = async (text) => {
    const bytes = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(text)));
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  };
  return sha((await sha(password + salt)) + challenge);
}

/** A short mark of some text (FNV-1a, base 36). */
function markOf(text) {
  let h = 0x811c9dc5;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}

/**
 * Words fit for a file name: lower case, no accents or marks, dashes between, at most 40 characters.
 * A title that loses something on the way (longer than 40 characters, or a letter or digit that is not
 * Latin, also beside Latin words) gets a mark of the whole title, so two different titles never share
 * a folder or a count of takes.
 */
function slugOf(words) {
  const plain = words.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "");
  const full = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const lost = words.length > 40 || /[^a-z0-9\P{L}]|[^0-9\P{N}]/u.test(plain);
  if (full && !lost) return full;
  const mark = markOf(words).padStart(6, "0").slice(-6);
  return `${full.slice(0, 33).replace(/-+$/, "") || "scene"}-${mark}`;
}

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * A script section as a scene: "2 · What it really costs" is scene 2, shown as "S2", its takes in the
 * folder `02-what-it-really-costs`. A section without a number ("INTRO") is scene 0, shown by its name.
 */
export function sceneOf(title) {
  const m = /^\s*(\d{1,3})\s*[·.:)–—-]\s*(.*)$/.exec(String(title));
  const number = m ? Number(m[1]) : 0;
  const words = (m ? m[2] : String(title)).trim();
  const tag = number ? `S${number}` : (words.length > 14 ? `${words.slice(0, 13).trimEnd()}…` : words) || "S0";
  return { number, words, tag, base: `${pad2(number)}-${slugOf(words)}` };
}

/** The folder of a script with no name, as every take had before projects (TOOLS-499). */
export const NO_PROJECT = "scenes";

/**
 * The top folder of a script's takes (TOOLS-499): its name with the scene folders' rules
 * (`melapress-black-friday`), or `scenes` when it has none. A name that would read `scenes` gets a
 * mark of the name, so it never shares the folder (and the take numbers) of the scripts with none.
 */
export function projectOf(name) {
  const words = String(name ?? "").trim();
  if (!words) return NO_PROJECT;
  const slug = slugOf(words);
  return slug === NO_PROJECT ? `${slug}-${markOf(words).padStart(6, "0").slice(-6)}` : slug;
}

/**
 * A scene folder's key in the take memory: its scene folder alone in `scenes` (as the memory kept
 * them before projects), else `project/scene`, so take numbers count per project and scene.
 */
export function folderKey(project, base) {
  return project === NO_PROJECT ? base : `${project}/${base}`;
}

/**
 * The name OBS records a take under: `project/02-title/scene-02-title-take-03` (OBS makes the
 * folders), the project `scenes` for a script with no name.
 */
export function takeName(scene, take, project = NO_PROJECT) {
  return `${project}/${scene.base}/${takeFile(scene.base, take)}`;
}

/** A take's file name in its scene folder, without the 0- or the ending: `scene-02-title-take-03`. */
export function takeFile(base, take) {
  return `scene-${base}-take-${pad2(take)}`;
}

/**
 * Whether OBS's file name is one of ours, left by a take whose name was never put back: in any
 * project's folder, also with the favourite's `0-` in front.
 */
export function isTakeName(format) {
  return /^[a-z0-9-]+\/\d{2,3}-[a-z0-9-]+\/(0-)?scene-\d{2,3}-[a-z0-9-]+-take-\d{2,}$/.test(String(format ?? ""));
}

/** The mark in front of the favourite take's files (TOOLS-500): it sorts them to the top of the folder. */
export const BEST_MARK = "0-";

/**
 * Where the Prompter tells the favourite-take OBS add-on (obs/techies-prompter-favourite.lua) which takes
 * are the favourites (TOOLS-500 spike): a setting in OBS's profile that the add-on reads every two seconds.
 */
export const FAVOURITES = { parameterCategory: "TechiesPrompter", parameterName: "Favourites" };
/** How many scene folders the favourites setting remembers. */
export const FAVOURITES_KEPT = 20;

/**
 * The favourites setting after `name` is starred: newest first, one take per scene folder, joined by "|".
 * `name` is a take name ("proj/02-intro/scene-02-intro-take-03"), or a scene folder with a slash at the end
 * ("proj/02-intro/") when that scene has no favourite any more. `kept`: how many scenes stay, so a send of
 * more than FAVOURITES_KEPT owed stars at once keeps them all.
 */
export function favouritesValue(old, name, kept = FAVOURITES_KEPT) {
  const folder = (n) => n.slice(0, n.lastIndexOf("/") + 1);
  const rest = String(old ?? "").split("|").filter((n) => n && folder(n) !== folder(name));
  return [name, ...rest].slice(0, kept).join("|");
}

/** A folder's name as words, first letter big: "Melapress black friday" for `melapress-black-friday`. */
export function titleCase(slug) {
  const words = String(slug).split("-").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * best-takes.md in a project's folder (TOOLS-500): each scene in script order with its best take, and where
 * that take's file is in the folder. `scenes` [{ number, words, base, best, count, file? }]: `file` is the
 * favourite's file as it is on disk (with its 0-); without it, the name OBS records it under.
 */
export function bestTakesMd({ folder, updated, scenes }) {
  const lines = [`# ${titleCase(folder)}: best takes`, `Updated ${updated}`, ""];
  for (const s of scenes) {
    const name = `${s.number ? `${pad2(s.number)} ` : ""}${s.words}`;
    if (!s.best) { lines.push(`- ${name}: no takes yet`); continue; }
    const file = s.file || `${BEST_MARK}${takeFile(s.base, s.best)}`;
    lines.push(`- ${name}: take ${s.best} of ${s.count}`, `  ${s.base}/${file}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * best-takes.md's text for a project from its scenes as sceneTakes gives them; each best take is named as
 * OBS records it.
 */
export function bestTakesText(project, scenes, updated) {
  return bestTakesMd({
    folder: project, updated,
    scenes: scenes.map((s) => ({ number: s.scene.number, words: s.scene.words || s.scene.tag, base: s.scene.base, best: s.best, count: s.takes.length })),
  });
}

/**
 * Where the Prompter hands best-takes.md's text to the add-on (TOOLS-500, ADR 0011): only the add-on
 * writes the file, into the project's folder in OBS's record folder.
 */
export const BEST_TAKES = { parameterCategory: "TechiesPrompter", parameterName: "BestTakes" };

/** How many projects' best-takes.md texts the BestTakes setting holds at once. */
export const BEST_TAKES_KEPT = 5;

/**
 * The BestTakes setting after `project`'s best-takes.md text changes: one entry per project, newest first,
 * at most BEST_TAKES_KEPT, split by spaces. An entry is the project's folder, "|", then the text in %XX
 * form, so the whole setting stays one line with no spaces inside an entry.
 */
export function bestTakesValue(old, project, text) {
  const rest = String(old ?? "").split(/\s+/).filter((e) => e && !e.startsWith(`${project}|`));
  return [`${project}|${encodeURIComponent(text)}`, ...rest].slice(0, BEST_TAKES_KEPT).join(" ");
}

/** Where the add-on writes the time (seconds since 1970) on each of its looks, so the Prompter knows it runs. */
export const ADD_ON = { parameterCategory: "TechiesPrompter", parameterName: "AddOn" };

/**
 * Whether the add-on runs, from two reads of what it writes a few seconds apart: both are times and the
 * second is not the first, so the add-on still looks. No clock is compared, so computers whose clocks
 * disagree still count.
 */
export function addOnRunning(first, second) {
  const time = (v) => typeof v === "string" && /^\d+$/.test(v);
  return time(first) && time(second) && first !== second;
}

/** Where a project's takes save, written as OBS writes its folder: "D:\\Stream\\my-video\\". */
export function takesPlace(dir, project) {
  const sep = String(dir).includes("\\") ? "\\" : "/";
  return `${String(dir).replace(/[\\/]+$/, "")}${sep}${project}${sep}`;
}

/** A take's length as the timer shows it: "01:05", or "1:01:05" past an hour. */
export function clockText(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const mmss = `${pad2(Math.floor((t % 3600) / 60))}:${pad2(t % 60)}`;
  return h ? `${h}:${mmss}` : mmss;
}

/** One script's mark in the take memory: its scene titles, in order. */
export function videoKey(titles) {
  return markOf(titles.join("\n"));
}

/**
 * The take memory from its stored text: { videos: { [script]: { at, name?, scenes: { [scene]: { takes, best,
 * chose } } } }, highest: { [scene]: n } }, `takes` the numbers recorded for that scene under that script, in
 * order (a scene folder is shared by every script with that scene, so another script's numbers are not this
 * one's), `chose` when its best was last starred or recorded, `name` the file name the script came from
 * (so the same script opened again without one keeps its folder), `highest` each scene folder's highest
 * take number ever counted and `favourite` its take starred or recorded last by any script ({ take, chose }),
 * both kept when its scripts are let go.
 */
export function readTakes(text) {
  let book;
  try { book = JSON.parse(text); } catch { book = null; }
  const videos = {};
  if (book && typeof book.videos === "object" && book.videos && !Array.isArray(book.videos)) {
    for (const [key, v] of Object.entries(book.videos)) {
      if (!v || typeof v.scenes !== "object" || !v.scenes) continue;
      const scenes = {};
      for (const [base, s] of Object.entries(v.scenes)) {
        const takes = Array.isArray(s?.takes) ? [...new Set(s.takes.filter((n) => Number.isInteger(n) && n >= 1))].sort((a, b) => a - b).slice(-TAKES_PER_SCENE) : [];
        if (takes.length) scenes[base] = { takes, best: takes.includes(s.best) ? s.best : takes.at(-1), chose: Number(s.chose) || 0 };
      }
      videos[key] = { at: Number(v.at) || 0, ...(typeof v.name === "string" && v.name ? { name: v.name } : {}), scenes };
    }
  }
  const highest = {};
  if (book && typeof book.highest === "object" && book.highest && !Array.isArray(book.highest)) {
    for (const [base, n] of Object.entries(book.highest)) if (Number.isInteger(n) && n >= 1) highest[base] = n;
  }
  for (const v of Object.values(videos)) for (const [base, s] of Object.entries(v.scenes)) highest[base] = Math.max(highest[base] || 0, ...s.takes);
  const favourite = {};
  if (book && typeof book.favourite === "object" && book.favourite && !Array.isArray(book.favourite)) {
    for (const [base, f] of Object.entries(book.favourite)) {
      if (Number.isInteger(f?.take) && f.take >= 1) favourite[base] = { take: f.take, chose: Number(f.chose) || 0 };
    }
  }
  return { videos, highest, favourite };
}

/** A scene's take numbers so far under this script and the best one ([] and 0 before the first take). */
export function takesFor(book, video, base) {
  const s = Object.hasOwn(book.videos, video) && Object.hasOwn(book.videos[video].scenes, base) ? book.videos[video].scenes[base] : null;
  return s ? { takes: [...s.takes], best: s.best } : { takes: [], best: 0 };
}

/**
 * A script's scenes in order, each with its scene folder in `project` and this script's takes there:
 * [{ i, scene, folder, takes, best }], `i` the section's place in the script.
 */
export function sceneTakes(sections, project, book, video) {
  return sections.map((s, i) => {
    const scene = sceneOf(s.title);
    const folder = folderKey(project, scene.base);
    return { i, scene, folder, ...takesFor(book, video, folder) };
  });
}

/**
 * The next take number for a scene folder: above every take counted for that folder under any video,
 * as a fixed title or a revised script gives a new video key but the same folder on disk, and a name
 * must never come back.
 */
export function nextTake(book, base) {
  let most = Object.hasOwn(book.highest || {}, base) ? book.highest[base] : 0;
  for (const v of Object.values(book.videos)) if (Object.hasOwn(v.scenes, base)) most = Math.max(most, ...v.scenes[base].takes);
  return most + 1;
}

/**
 * The favourite take of a scene folder on disk, for the 0- mark: the best of the script whose best was starred
 * or recorded last (then the script recorded last), so opening another script that shares the folder never
 * moves the mark; kept in `favourite` too, so letting that script go never moves it either. 0 before any take.
 */
export function folderBest(book, base) {
  const kept = Object.hasOwn(book.favourite || {}, base) ? book.favourite[base] : null;
  let most = kept ? { best: kept.take, seen: [kept.chose, Infinity] } : null;
  for (const v of Object.values(book.videos)) {
    if (!Object.hasOwn(v.scenes, base)) continue;
    const s = v.scenes[base];
    const seen = [s.chose || 0, v.at || 0];
    if (!most || seen[0] > most.seen[0] || (seen[0] === most.seen[0] && seen[1] > most.seen[1])) most = { best: s.best, seen };
  }
  return most ? most.best : 0;
}

/** The file name a script came from, as kept with its takes ("" when none). */
export function nameOf(book, video) {
  return (Object.hasOwn(book.videos, video) && book.videos[video].name) || "";
}

function withScene(book, video, base, scene, at, name = "") {
  const v = Object.hasOwn(book.videos, video) ? book.videos[video] : { at, scenes: {} };
  const kept = name || v.name;
  const videos = { ...book.videos, [video]: { at, ...(kept ? { name: kept } : {}), scenes: { ...v.scenes, [base]: scene } } };
  const keep = Object.entries(videos).sort((a, b) => b[1].at - a[1].at).slice(0, TAKES_KEPT);
  const highest = { ...book.highest, [base]: Math.max(book.highest?.[base] || 0, ...scene.takes) };
  const was = book.favourite?.[base];
  const favourite = !was || scene.chose >= was.chose ? { ...book.favourite, [base]: { take: scene.best, chose: scene.chose } } : { ...book.favourite };
  return { videos: Object.fromEntries(keep), highest, favourite };
}

/**
 * Take number `take` of a scene (by default one above this script's newest), once: a take already
 * counted changes nothing. The new take carries the star. `at` orders the scripts (newest kept); `name` is the
 * file name the script came from, kept with its takes.
 */
export function addTake(book, video, base, at, take = (takesFor(book, video, base).takes.at(-1) || 0) + 1, name = "") {
  const { takes } = takesFor(book, video, base);
  if (takes.includes(take)) return book;
  return withScene(book, video, base, { takes: [...takes, take].sort((a, b) => a - b).slice(-TAKES_PER_SCENE), best: take, chose: at }, at, name);
}

/**
 * best-takes.md's Updated time for a script: its last take or star, whichever came later (0: no takes).
 * Read from the book, so opening the script again gives the same time and the same text.
 */
export function bestUpdated(book, video) {
  const v = Object.hasOwn(book.videos, video) ? book.videos[video] : null;
  return v ? Math.max(v.at || 0, ...Object.values(v.scenes).map((s) => s.chose || 0)) : 0;
}

/** Star a scene's take as its best, at `at` (when the star was given). */
export function starTake(book, video, base, take, at = book.videos[video]?.at || 0) {
  const s = takesFor(book, video, base);
  if (!s.takes.includes(take)) return book;
  return withScene(book, video, base, { takes: s.takes, best: take, chose: at }, book.videos[video].at);
}

/**
 * What the light shows for a scene (as the chosen mockup does): while recording the take being
 * recorded (`next`, from nextTake); otherwise the take picked on the rail, or the newest, or before
 * any the take R records next. The star shows once there is a take and nothing records: "on" when
 * the shown take is the best.
 */
export function takeView({ takes, best }, picked, recording, next = (takes.at(-1) || 0) + 1) {
  if (recording) return { take: next, star: "none" };
  const take = (takes.includes(picked) ? picked : 0) || takes.at(-1) || next;
  return { take, star: takes.length ? (best === take ? "on" : "off") : "none" };
}

/**
 * After a try that did not reach OBS: the link's next state, the misses in a row and which retry wait
 * to use (an index into OBS_DELAYS.retry; -1 for the slower tries once not found). One miss is not
 * "not found": a link that was on says `reconnecting`, one still `connecting` keeps connecting.
 */
export function obsAfterMiss(state, misses) {
  const n = misses + 1;
  if (n >= OBS_MISSES) return { state: "lost", misses: n, retry: -1 };
  return { state: state === "connecting" ? "connecting" : "reconnecting", misses: n, retry: n - 1 };
}

/**
 * The address typed in OBS's box (TOOLS-541): an IP or host name, with or without a port, also pasted
 * as ws://… from OBS's connect info. Empty is OBS on this computer (OBS_URL). Gives the host, the port
 * (OBS's own 4455 when none is typed) and the WebSocket address, or null when it is not an address:
 * only ws:// and wss://, with no name, password, path, query or fragment.
 */
export function obsAddress(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return { host: "127.0.0.1", port: 4455, url: OBS_URL };
  if (/[\s?#@]/.test(raw)) return null;
  let at;
  try { at = new URL(raw.includes("://") ? raw : `ws://${raw}`); } catch { return null; }
  if ((at.protocol !== "ws:" && at.protocol !== "wss:") || !at.hostname || at.pathname !== "/" || at.username || at.password) return null;
  // The URL drops a port that is its scheme's default (80, 443): the typed one is read from the text itself.
  const rest = raw.replace(/^wss?:\/\//i, "").replace(/\/$/, "");
  const typed = rest.match(/^(\[[^\]]*\]|[^:\]]+)(?::(\d*))?$/);
  if (!typed || typed[2] === "") return null;
  const port = typed[2] === undefined ? 4455 : Number(typed[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const host = at.hostname.toLowerCase();
  const scheme = at.protocol.slice(0, -1);
  return { host, port, url: `${scheme}://${host}:${port}` };
}

/**
 * Why the link is where it is, in the words the page shows: "blocked" when OBS was not found because the
 * browser kept the page from reaching it (Chrome's local network permission `access` is "denied", or the
 * browser refused to open the connection at all), else the link's own state.
 */
export function obsReason(link, access) {
  return link.state === "lost" && (link.blocked || access === "denied") ? "blocked" : link.state;
}

/**
 * Whether a take is under way in OBS, or may be: the page's one rule for it. A start on its way, one OBS took
 * and has not begun (`pending`), one it never answered (`maybe`), one OBS says it begins by itself (`begins`), a recording (also while the link reconnects:
 * OBS may still record), a stop OBS has not confirmed and a take let go (`left`) until OBS answers again all count. With the link off nothing is known, and nothing counts.
 */
export function takeRuns(link) {
  return link.on && Boolean(link.recording || link.starting || link.pending || link.maybe || link.stopping || link.begins || (link.left && link.state !== "on"));
}

/**
 * The names of Chrome's local network permissions an OBS address needs (Chrome 142 and later): on this
 * computer, "apps on this device" (loopback-network); elsewhere on the network, local-network. The
 * older single name, local-network-access, covers both.
 */
export function obsAccess(host) {
  const here = host === "localhost" || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);
  return [here ? "loopback-network" : "local-network", "local-network-access"];
}

/**
 * The link to OBS. States: off, connecting, on, reconnecting (also once connected again while a
 * recording from before the drop waits for OBS to say whether it still records), lost (not found; it keeps looking),
 * password (OBS asks for one and none is typed) and wrong (OBS refused the password; tried again
 * only when the password changes or `retry()` is asked). `recording` says whether OBS records: true
 * only once OBS itself said so (its started word, or its answer when asked), never from a start OBS only
 * took, as OBS answers a start before the recording begins and may then not begin at all (a folder it
 * cannot write to, a warning it shows instead). `pending` is the name of a take whose start OBS took and
 * that OBS has not said it began ("" otherwise; `problem` says "start" once OBS, asked after the usual
 * wait, still does not record it; a stop calls it off, and the link starting over (turned off or on, or a
 * password typed again) gives it up),
 * `stopping` that a stop was asked and OBS has not yet said it stopped (it is kept through a dropped
 * connection and sent again once OBS is back), `take` the take's name when the recording is a take started here (null for one started in OBS
 * itself), `maybe` the name of a take whose start got no answer, so OBS may be recording it though
 * `recording` cannot say so yet, or may still begin it ("" otherwise; a stop asked for it is held too;
 * its name stays in OBS, and OBS is asked again, until OBS records it, a stop calls it off, the next
 * take starts or the link is turned off or on),
 * `since` when it started (by `now`), `problem` "start" or "stop" when OBS refused the last
 * click, `starting` the take's name while its start is under way ("" otherwise), `calledOff` that a stop
 * was asked while it is (it stops, or is called off, once OBS answers). `began(name)` is told
 * once when OBS may have recorded under a take's name (it took the start, said it was beginning or
 * started it, or never answered), always before `ended` for that take, so the page counts it and never uses the name again; `ended(name, recorded)` once when a
 * take started here has stopped (`recorded` false: OBS never said it began that take), also a take the link
 * let go before (turned off, say): told once OBS says it does not record. `left`: whether
 * OBS still records a take let go at this address is not known yet. `asking`: the link was just turned on or is back after a drop (a page
 * that loads, too) and whether OBS records is not known: until its first word on that, a try that fails, or
 * `delays.first`. `begins`: OBS says it begins a recording not asked for here, until it records, gives up, or neither comes. Nothing here ever throws into the page or waits on it: scrolling goes on
 * whatever OBS does.
 * `url` is OBS's address (from `obsAddress`); `turn(on, password, url)` may move the link to another
 * one, and then starts over there. `blocked` says the browser refused to even open a socket to it (a
 * SecurityError, as Firefox gives for ws:// from an https page); it is cleared on each turn.
 */
export function obsLink({ WebSocket = globalThis.WebSocket, subtle = globalThis.crypto?.subtle, clock = globalThis, now = () => Date.now(), changed = () => {}, began = () => {}, ended = () => {}, url: first = OBS_URL, delays = OBS_DELAYS, Channel = globalThis.BroadcastChannel, locks = globalThis.navigator?.locks } = {}) {
  const { setTimeout: later, clearTimeout: cancel } = clock;
  let url = first;
  const link = { on: false, state: "off", misses: 0, recording: false, pending: "", stopping: false, take: null, maybe: "", since: 0, problem: "", starting: "", calledOff: false, blocked: false, left: false, asking: false, begins: false };
  let password = "";
  let sock = null;
  let ready = null; // the connection OBS has let in (identified); requests go only to that one
  let sendWhenBack = () => {}; // sends favourites OBS has not taken yet (set with markFavourite below)
  const up = () => Boolean(sock) && ready === sock;
  let checkWait = 0; // the next look at how OBS is, when its first answer after a reconnect did not come
  let timer = 0;
  let ids = 0;
  let busy = false;
  let naming = null; // the take whose StartRecord is under way (OBS reads its name as it starts)
  let unsure = null; // a take whose StartRecord got no answer: OBS may be recording it, or begin it yet (the page reads it as `maybe`)
  // The take starting here keeps the naming turn (see named) until OBS has begun it, gave it up or refused
  // it, or it was called off or given up (one OBS took or never answered keeps it while it waits for OBS):
  // OBS reads the take's name only as the recording begins, so another tab's take name must not land
  // before that. Once let go, the take's put-back of OBS's own name runs still in that turn, so another
  // tab's start waiting for it reads OBS's own name, not this take's. { name, free, armed, freed, done }:
  // `armed` once its StartRecord is on its way, `freed` once let go, `done` once the turn is over.
  let holding = null;
  function letGo(force = false) {
    const h = holding;
    if (!h || h.freed || (!force && (!h.armed || naming === h.name || unsure === h.name))) return;
    h.freed = true;
    h.free();
  }
  const setNaming = (name) => { naming = name; letGo(); };
  const setUnsure = (name) => { unsure = name; letGo(); };
  let unsureWait = 0; // the next look at whether OBS records that take
  let stopAsked = false; // a stop asked while the take was still starting
  let stopAskedAt = 0; // when it was asked
  let counted = null; // the last take told to began()
  let restoreTo = null; // OBS's own file name, to put back once the take has started
  let restoring = null; // that put-back while it is on its way to OBS
  let renaming = null; // a take's name OBS has not answered yet (held until it does, or the connection goes)
  let sentName = ""; // the last take name this tab sent to OBS
  // Takes the link let go while OBS may still have been recording them (turned off or started over, or a next
  // take in place of one OBS never answered): { name, recorded, url }. Told as ended only once the OBS at that
  // address says it does not record.
  const left = [];
  let askingWait = 0; // the end of the wait for OBS's first word (`asking`)
  let beginsWait = 0; // the look at whether OBS records what it said it begins (`begins`)
  let lastEnded = null; // the take that ended last (a late answer to its start never brings it back)
  let setting = false; // the next take's name is on its way to OBS: no put-back until that take has started
  let startedWait = 0;
  // A stop asked of a recording, held until OBS says it has stopped (also through a dropped connection):
  // { at, done, resolve, asking, taken, maybe, early }. `at` is when it was asked, `asking` says StopRecord is on
  // its way, `taken` that OBS answered it on this connection, `maybe` the take it was asked for when that
  // take's start got no answer (OBS may be recording it), `early` the take it was asked for when OBS had
  // taken that take's start and not yet said it began (the stop goes to OBS only once it has: a stop
  // before that would find nothing running, and the take would go on).
  let stopping = null;
  let stopTimer = 0; // the next look at whether OBS has stopped
  let wake = null; // a start waiting on that stop goes on at once when it is called off
  const waiting = new Map(); // the requests OBS has not answered yet
  let news = 0; // counts what OBS said or took about the recording since the page loaded (see recordStatus)
  let beginning = null; // the take OBS last said it was beginning (its "starting" word), by name
  let turns = 0; // counts turn(): a start begun before the link started over leaves nothing behind
  // Another Prompter tab in this browser (the same profile) may be starting a take, its name in OBS for now: before putting
  // OBS's own name back over a take name it did not set, a tab asks the others (BroadcastChannel; nothing
  // is stored) and leaves the name alone when one answers that a take of its own is under way. The channel and the
  // naming turns below keep one fixed name whatever the OBS address (TOOLS-541): the same OBS may be reached as
  // localhost or 127.0.0.1, and a tab may still be on the address from before it was changed.
  let peers = null;
  let peerBusy = false;
  function openPeers() {
    if (peers || !Channel) return;
    try { peers = new Channel(`prompter-obs-takes ${OBS_URL}`); } catch { return; }
    peers.onmessage = ({ data }) => {
      if (data === "busy?" && ours()) peers.postMessage("busy");
      else if (data === "busy") peerBusy = true;
    };
  }
  // Setting a take's name and putting OBS's own name back take turns across the tabs of this browser
  // (Web Locks: nothing stored), so a put-back read just before another tab's take name does not land on
  // it. A turn ends once its work is done and a take's name it sent has been answered by OBS (or the
  // connection went), even when the start gave up on it after the usual wait. `signal` gives up waiting for the
  // turn (R calls the take off). `hold`: after work that went well, the turn also waits for the promise it
  // gives (a take's start: until OBS has begun that take), and hears whether it is in a real turn. Without
  // Web Locks, or when the browser refuses them (site data blocked, a file:// copy), the work runs as
  // before, without a turn, and so does `hold` (told it has none).
  function named(work, signal, hold) {
    if (!locks) {
      const run = Promise.resolve().then(work);
      run.then(() => hold?.(false), () => {});
      return run;
    }
    return new Promise((done, fail) => {
      let ran = false;
      const turn = (lock) => {
        ran = true;
        const run = Promise.resolve().then(work);
        run.then(done, fail);
        return run.then(async () => { await renaming; await hold?.(Boolean(lock)); }, () => renaming);
      };
      let asked;
      try { asked = locks.request(`prompter-obs-name ${OBS_URL}`, signal ? { signal } : {}, turn); } catch (error) { asked = Promise.reject(error); }
      Promise.resolve(asked).catch(() => {
        if (ran) return;
        if (signal?.aborted) fail(new Error("Called off."));
        else turn();
      });
    });
  }
  function closePeers() {
    try { peers?.close(); } catch { /* already closed */ }
    peers = null;
  }
  const set = (patch) => { Object.assign(link, patch); changed(); };

  function turn(on, pass = password, to = url) {
    password = String(pass ?? "");
    link.on = on;
    link.blocked = false;
    turns++;
    const moved = on && to !== url; // another OBS: it knows nothing about a take of this one
    if (!on || moved) leave(link.take || link.pending || unsure, Boolean(link.take));
    url = to;
    link.left = left.some((t) => t.url === url);
    if (on) openPeers(); else closePeers();
    close();
    cancel(timer);
    cancel(startedWait);
    cancel(unsureWait);
    cancel(checkWait);
    cancel(askingWait);
    cancel(beginsWait);
    link.begins = false;
    setNaming(null);
    if (stopping) stopping.early = null; // a stop held for a take not begun yet: the next connect says whether OBS records
    stopAsked = false;
    if (!on) {
      stopEnded(false); // a stop still held is let go: turned off, the link leaves OBS as it is
      setUnsure(null); // and a take whose start got no answer is given up
      set({ state: "off", misses: 0, recording: false, pending: "", take: null, maybe: "", problem: "", asking: false });
      return;
    }
    if (moved) {
      stopEnded(false);
      setUnsure(null);
      Object.assign(link, { recording: false, pending: "", take: null, maybe: "" });
    }
    leave(unsure); // a take whose start got no answer: told once OBS says it does not record
    setUnsure(null);
    // A take OBS took and had not begun is given up too (its name was let go above), and told once as
    // called off: a recording OBS reports after the reconnect is OBS's own, never that take. A stop held
    // for it stays until the reconnect says whether OBS records. One OBS said it records stays.
    if (link.pending && !link.take) { finish(); link.left = true; } // OBS may still begin it: not known until it answers
    waitForAnswer();
    set({ state: "connecting", misses: 0, pending: "", maybe: "", problem: "", asking: true });
    connect();
  }

  /** `asking` never lasts longer than this, whatever OBS does. */
  function waitForAnswer() {
    cancel(askingWait);
    askingWait = later(() => { if (link.asking) set({ asking: false }); }, delays.first ?? OBS_DELAYS.first);
  }

  /** Try again now (a click on the light while OBS is not there or refused the password). */
  function retry() {
    if (!link.on || link.state === "on" || up()) return; // connected, and OBS's first answer on its way
    close();
    cancel(timer);
    set({ state: link.state === "lost" || link.state === "reconnecting" ? link.state : "connecting", misses: Math.min(link.misses, OBS_MISSES - 1) });
    connect();
  }

  function close() {
    if (!sock) return;
    const s = sock;
    sock = null;
    try { s.close(1000); } catch { /* already closing */ }
    dropped();
  }

  // The connection is gone. What was asked stays unanswered (`sent` says OBS may have done it). A stop
  // held is kept: the next connect asks OBS how things are and sends it again if OBS still records.
  // A take waiting on that stop is called off.
  function dropped() {
    for (const p of waiting.values()) { cancel(p.timer); p.fail(Object.assign(new Error("OBS is not connected."), { code: 0, sent: true })); }
    waiting.clear();
    cancel(stopTimer);
    cancel(checkWait);
    if (stopping) stopping.taken = false;
    wake?.();
  }

  function connect() {
    let s;
    try { s = new WebSocket(url, OBS_PROTOCOL); } catch (error) { if (error?.name === "SecurityError") link.blocked = true; miss(); return; }
    sock = s;
    const mine = () => sock === s;
    let identified = false;
    // OBS says hello at once; one that never finishes the handshake counts as a miss.
    const wait = later(() => { if (mine() && !identified) { close(); miss(); } }, delays.wait);
    s.onmessage = async (e) => {
      if (!mine()) return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      const d = msg?.d || {};
      if (msg.op === OP.hello) {
        const identify = { rpcVersion: 1, eventSubscriptions: OUTPUT_EVENTS };
        if (d.authentication) {
          if (!password) { cancel(wait); close(); set({ state: "password", misses: 0, asking: false }); return; }
          try { identify.authentication = await obsAuth(password, d.authentication, subtle); } catch { cancel(wait); close(); miss(); return; }
          if (!mine()) return;
        }
        s.send(JSON.stringify({ op: OP.identify, d: identify }));
      } else if (msg.op === OP.identified) {
        identified = true;
        ready = s;
        cancel(wait);
        // Back with a recording from before the drop: OBS may have stopped it meanwhile, so the link
        // stays reconnecting (never shown as recording) until OBS has said how things are (afterConnect);
        // a fresh connect (a password typed again while OBS records) stays connecting the same way.
        // The same for a take let go before (`left`): OBS may still record it.
        // A recording may also have begun in OBS itself while the link was down: not known until it answers.
        if (!link.asking) waitForAnswer();
        set({ state: link.recording || link.left ? (link.state === "connecting" ? "connecting" : "reconnecting") : "on", misses: 0, asking: true });
        afterConnect().then(tidyName);
        sendWhenBack();
      } else if (msg.op === OP.response) {
        const p = waiting.get(d.requestId);
        if (!p) return;
        waiting.delete(d.requestId);
        cancel(p.timer);
        if (d.requestStatus?.result) p.done(d.responseData || {});
        else p.fail(Object.assign(new Error(d.requestStatus?.comment || "OBS refused."), { code: d.requestStatus?.code ?? 0, refused: true }));
      } else if (msg.op === OP.event && d.eventType === "RecordStateChanged") {
        recordChanged(d.eventData || {});
      }
    };
    s.onclose = (e) => {
      if (!mine()) return;
      cancel(wait);
      sock = null;
      dropped();
      if (e.code === OBS_AUTH_FAILED) { set({ state: "wrong", misses: 0, asking: false }); return; }
      miss();
    };
    s.onerror = () => { /* a close follows */ };
  }

  function miss() {
    if (!link.on) return;
    const next = obsAfterMiss(link.state === "on" ? "on" : link.state, link.misses);
    set({ state: next.state, misses: next.misses, asking: false });
    cancel(timer);
    timer = later(() => { if (link.on && !sock) connect(); }, next.retry >= 0 ? delays.retry[next.retry] : delays.again);
  }

  // `hold`: no time limit; the request waits for OBS's answer, or for the connection to go.
  function request(requestType, requestData, hold = false) {
    return new Promise((done, fail) => {
      if (!up()) { fail(Object.assign(new Error("OBS is not connected."), { code: 0 })); return; }
      const requestId = String(++ids);
      const timer = hold ? null : later(() => { waiting.delete(requestId); fail(Object.assign(new Error("OBS did not answer."), { code: 0, sent: true })); }, delays.wait);
      waiting.set(requestId, { done, fail, timer });
      try { sock.send(JSON.stringify({ op: OP.request, d: { requestType, requestId, ...(requestData ? { requestData } : {}) } })); } catch (error) { waiting.delete(requestId); cancel(timer); fail(error); }
    });
  }

  // Whether OBS records now. OBS handles requests side by side, so an answer may have been made before
  // something OBS said or took since (a recording that began, a stop it took) and arrive after it: such
  // an old answer is thrown away and OBS is asked again, so it never undoes the newer word.
  async function recordStatus() {
    for (;;) {
      const at = news;
      const status = await request("GetRecordStatus");
      if (at === news) return status;
    }
  }

  // Back on: whether OBS records now. A take that stopped while the connection was down counts now,
  // and a stop held goes to OBS again if OBS still records that take. A take OBS has not begun yet
  // (it took the start, or never answered it) keeps waiting, its name still in OBS: OBS reads the name
  // only as the recording begins, so putting OBS's own back now would lose the take's file name.
  // `still`: the take whose start got no answer, when this is the later look at whether OBS records it.
  async function afterConnect(still = null) {
    let status;
    try { status = await recordStatus(); } catch {
      // No answer on a connection still up: asked again after the usual wait (a dropped one asks once it is back).
      if (up()) {
        if (link.state !== "on") { cancel(checkWait); checkWait = later(() => { if (up()) afterConnect(); }, delays.wait); } // whether OBS still records is not known yet
        else if (stopping && !stopping.early) watchStop();
        else if (naming) watchStart(naming);
        else if (unsure) watchUnsure(unsure);
      }
      return;
    }
    if (still && unsure !== still) return; // settled meanwhile
    // OBS's first answer since it came back: the link is on again only now, told together with what OBS says.
    const back = link.state !== "on";
    if (back) link.state = "on";
    settle(status);
    if (link.asking) set({ asking: false });
    else if (back) changed();
  }

  function settle(status) {
    const from = now() - (Number(status.outputDuration) || 0); // when OBS's recording began
    if (stopping) {
      // A recording begun after the stop was asked is another one (OBS was started again and the person
      // records in OBS itself): the take has ended, and that recording is left alone. The same for a
      // take OBS had not begun when its stop was asked (`early`); one OBS never began is called off.
      if (!status.outputActive || from > stopping.at + delays.newer) stopEnded(true);
      else if (stopping.early) { setNaming(null); cancel(startedWait); stopBegun(false); }
      else sendStop();
    }
    if (status.outputActive) for (const t of left) t.recorded ||= t.url === url; // it may be that take: told once OBS stops
    else endLeft();
    if (link.starting) return; // a take begun since: its own answers tell
    // OBS does not record yet, and no stop was asked: the take may still begin (a start is answered
    // before the recording begins, and one not answered may only be late). It keeps its name in OBS and
    // OBS is asked again; a stop asked meanwhile calls it off below, as before.
    if (!status.outputActive && !stopAsked) {
      if (naming) { watchStart(naming); return; }
      if (unsure) { watchUnsure(unsure); return; }
    }
    setNaming(null);
    cancel(startedWait);
    cancel(unsureWait);
    const maybe = unsure;
    setUnsure(null);
    link.maybe = "";
    if (status.outputActive) {
      // A take whose start got no answer, and OBS records now: that is the take. Not when a stop was
      // asked for it and OBS's recording began after that: it is another one, and is left alone.
      // A take OBS took and had not begun when the connection went (`pending`) is the one it records now.
      const took = link.pending || null;
      const other = !link.take && !took && maybe && stopAsked && from > stopAskedAt + delays.newer;
      if (other) stopAsked = false;
      const take = link.take ?? took ?? (other ? null : maybe);
      set({ recording: true, pending: "", take, since: link.recording ? link.since : from, ...(take && (take === maybe || take === took) ? { problem: "" } : {}) });
    } else {
      stopAsked = false;
      finish();
      set({ recording: false, pending: "" });
    }
    putBack();
    stopIfAsked();
  }

  function recordChanged({ outputActive, outputState }) {
    news++;
    if (outputState === "OBS_WEBSOCKET_OUTPUT_STARTED" || (outputActive && outputState !== "OBS_WEBSOCKET_OUTPUT_STOPPING")) {
      if (!link.recording) {
        // OBS says it records: only now is the take recording. A take OBS took and had not begun
        // (`pending`), or one whose start got no answer, and OBS says it started now: that is the take.
        const took = link.pending || null;
        const take = naming ?? link.take ?? took ?? unsure;
        const found = take && take === unsure;
        if (found) setUnsure(null);
        set({ recording: true, pending: "", take, since: now(), ...(found ? { maybe: "" } : {}), ...(found || (take && take === took) ? { problem: "" } : {}) });
      }
      link.begins = false;
      count(naming);
      setNaming(null);
      cancel(startedWait);
      putBack();
      stopIfAsked();
      stopBegun(true);
    } else if (outputState === "OBS_WEBSOCKET_OUTPUT_STARTING") {
      beginning = naming ?? (link.pending || null) ?? unsure; // OBS is beginning this take (it may still give it up)
      // OBS may make the take's file from here on, also when it gives the take up before its answer to
      // the start comes: counted now, before any end of the take, so the page never reuses its name.
      count(naming);
      if (!beginning) watchBegins();
    } else if (outputState === "OBS_WEBSOCKET_OUTPUT_STOPPED") {
      link.begins = false;
      // A take OBS took, said it was beginning, and gave up before it ever recorded (it could not write
      // the file, say), with no stop asked here: OBS did not start recording, and the light says so. A
      // stopped word with no beginning before it is a late one about an older recording: the take waits on.
      const waits = !link.starting && !link.recording && link.pending && !stopping && !stopAsked;
      // The same for the take starting now, before OBS's answer to its start came: that late answer finds it over.
      const gaveUp = link.starting && naming && beginning === naming && !link.recording && !stopping;
      // The same for a take whose start got no answer: OBS began it and gave it up, so it is over, and a
      // recording OBS begins later (in OBS itself) is never taken for it.
      const lost = !link.starting && unsure && beginning === unsure && !link.recording && !stopping;
      const never = (waits && beginning === link.pending) || gaveUp || lost;
      if (waits && !never) return;
      if (gaveUp) { link.pending = naming; setNaming(null); }
      if (lost) { link.pending = unsure; link.maybe = ""; cancel(unsureWait); setUnsure(null); }
      // A late word about the take before must not undo a stop asked for the one starting now.
      if (!link.starting) { setNaming(null); stopAsked = false; }
      cancel(startedWait);
      stopEnded(true);
      if (never && link.on) set({ problem: "start" });
      if (!link.starting) putBack(); // a take starting now puts OBS's own format back once it has started
    }
  }

  // OBS says it begins a recording that is not asked for here (in OBS itself, or by another window). When
  // neither its start nor its end comes within the usual wait, OBS is asked once, and that is the end of it.
  function watchBegins() {
    cancel(beginsWait);
    const mine = beginsWait = later(async () => {
      let status = null;
      try { status = await recordStatus(); } catch { /* no answer: not known, and no longer waited for */ }
      if (!link.begins || beginsWait !== mine) return;
      if (!status && ["connecting", "reconnecting"].includes(link.state)) { watchBegins(); return; } // asked again once OBS is back
      link.begins = false;
      if (status) settle(status);
      changed();
    }, delays.wait);
    set({ begins: true });
  }

  // OBS has stopped recording (the take ends, a stop held is over), or a stop held is let go
  // (`stopped` false: OBS refused it, or the link was turned off).
  function stopEnded(stopped) {
    cancel(stopTimer);
    const held = stopping;
    stopping = null;
    // A stop held for a take OBS took and never began: that take no longer waits for OBS to begin.
    if (held?.early && naming === held.early) { setNaming(null); cancel(startedWait); }
    // A stop held for a take whose start got no answer: that take is the one over now. It was recorded only
    // when OBS took the stop (it recorded then); when OBS said it does not record, it is called off.
    if (stopped && held?.maybe && !link.take && unsure === held.maybe) {
      if (held.taken) link.take = unsure;
      else link.pending = unsure;
      setUnsure(null);
      link.maybe = "";
    }
    if (stopped) { endLeft(); finish(); }
    set(stopped ? { recording: false, pending: "", stopping: false } : { stopping: false });
    // OBS's own file name goes back now: a take called off before OBS began it still had its name there.
    // Not while the next take is starting: that one puts it back once it has started.
    if (stopped && !link.starting) putBack();
    held?.resolve();
  }

  // The stop held goes to OBS: when it is asked, again once OBS is back after a drop, and again when
  // OBS still records without having answered it. True unless OBS refused it.
  async function sendStop() {
    const held = stopping;
    if (!held || held.asking || held.early || !up()) return true; // kept until OBS is back, or has begun the take
    held.asking = true;
    let refused = null;
    try {
      await request("StopRecord");
      news++;
      held.taken = true;
    } catch (error) {
      if (error.refused) refused = error; // no answer (a drop, or OBS busy) keeps the stop
    }
    held.asking = false;
    if (stopping !== held) return true; // OBS said it stopped meanwhile
    if (refused) {
      // 501 is obs-websocket's "output not running": it had stopped already.
      const gone = refused.code === 501;
      stopEnded(gone);
      if (!gone && link.on) set({ problem: "stop" });
      return gone;
    }
    if (up()) watchStop();
    return true;
  }

  // OBS answers StopRecord before the recording has finished. No word that it stopped within the usual
  // wait: OBS is asked, and asked again, and the take ends only once OBS no longer records.
  function watchStop() {
    cancel(stopTimer);
    stopTimer = later(async () => {
      const held = stopping;
      if (!held || held.asking) return;
      let status = null;
      try { status = await recordStatus(); } catch { /* slow to answer: asked again below */ }
      if (stopping !== held) return;
      if (status && !status.outputActive) { stopEnded(true); return; }
      if (!up()) return; // dropped: the next connect asks
      if (status && !held.taken) sendStop(); // OBS records and never took the stop
      else watchStop();
    }, delays.wait);
  }

  // OBS may have recorded under this take's name: the page counts it, once.
  function count(name) {
    if (!name || counted === name) return;
    counted = name;
    try { began(name); } catch { /* the page's trouble, not the link's */ }
  }

  // A stop asked while the take was starting is held as soon as OBS has taken the start (from when it
  // was asked, if OBS has not begun the take yet), and goes to OBS once OBS has said it started.
  function stopIfAsked() {
    if (!stopAsked || link.starting || !(link.recording || link.pending)) return;
    stop(); // holds it, from when it was asked
    stopAsked = false;
  }

  // OBS records the take a stop was held for before it began: the stop goes to OBS now. `seen`: OBS
  // said so on this connection, so it is that take, and a later look (after a drop) must not take it
  // for another recording because it began long after the stop was asked.
  function stopBegun(seen) {
    const held = stopping;
    if (!held?.early) return;
    held.early = null;
    if (seen) held.at = now();
    sendStop();
  }

  // A take started here has stopped, or one OBS took and never began is over: told once. `recorded`
  // says whether OBS ever said it recorded that take.
  function finish() {
    const name = link.take || link.pending;
    if (!name) return;
    const recorded = Boolean(link.take);
    link.take = null;
    link.pending = "";
    lastEnded = name;
    try { ended(name, recorded); } catch { /* the page's trouble, not the link's */ }
  }

  // The link lets a take go without knowing whether OBS records it.
  function leave(name, recorded = false, at = url) {
    if (!name) return;
    left.push({ name, recorded, url: at });
    link.left = left.some((t) => t.url === url);
  }

  /** Whether the take was let go at another OBS address than the link's now: nobody here can say whether it still records. */
  const elsewhere = (name) => left.some((t) => t.name === name && t.url !== url);

  // This OBS does not record now: the takes let go at its address are over, each told once.
  function endLeft() {
    link.left = false;
    const over = left.filter((t) => t.url === url);
    left.splice(0, left.length, ...left.filter((t) => t.url !== url));
    for (const t of over) {
      try { ended(t.name, t.recorded); } catch { /* the page's trouble, not the link's */ }
    }
  }

  // OBS answers StartRecord before the recording has begun, and reads the take's name only as it begins.
  // No word that it started within the usual wait: OBS is asked, and asked again. Only when OBS says it
  // records is the take recording (from when OBS began it); while it says it does not, the take is still
  // pending and `problem` says OBS did not start. Its own name goes back once OBS records, or once a
  // stop was asked for a take that never began (that take is called off).
  function watchStart(name) {
    cancel(startedWait);
    startedWait = later(async () => {
      if (naming !== name) return;
      let status = null;
      try { status = await recordStatus(); } catch { /* slow to answer: asked again below */ }
      if (naming !== name) return;
      if (status?.outputActive) {
        setNaming(null);
        if (!link.recording) set({ recording: true, pending: "", take: name, since: now() - (Number(status.outputDuration) || 0), problem: "" });
        putBack();
        stopIfAsked();
        stopBegun(true);
        return;
      }
      if (status && (stopAsked || stopping?.early === name)) {
        setNaming(null);
        stopAsked = false;
        stopEnded(true);
        putBack();
        return;
      }
      if (status && link.pending === name && link.problem !== "start") set({ problem: "start" });
      if (up()) watchStart(name); // dropped: the next connect asks
    }, delays.wait);
  }

  // A take whose start got no answer may still begin (OBS answered late, or was busy): its name stays in
  // OBS, and OBS is asked again after the usual wait until it records, a stop calls the take off, the
  // next take starts or the link is turned off.
  function watchUnsure(name) {
    cancel(unsureWait);
    unsureWait = later(() => {
      if (unsure !== name || !up()) return; // dropped: the next connect asks
      if (link.starting) watchUnsure(name); // the next take is on its way: it gives this one up, or fails
      else afterConnect(name);
    }, delays.wait);
  }

  // A tab closed while a take waited for OBS to begin it (or before OBS answered its start) left that
  // take's name in OBS, and OBS's own recordings would land in that scene's folder. Once connected with
  // nothing of ours waiting, OBS's default format goes back (its own one was only known to that tab).
  const ours = () => restoreTo !== null || renaming || naming || unsure || setting || stopping || link.starting || link.pending || link.take;
  async function tidyName() {
    if (ours() || !up()) return;
    let got;
    try { got = await request("GetProfileParameter", FILENAME); } catch { return; }
    if (ours() || !isTakeName(got.parameterValue)) return;
    const asked = sock;
    if (peers) {
      peerBusy = false;
      peers.postMessage("busy?");
      await new Promise((done) => { later(done, delays.peers); });
      if (peerBusy || ours() || sock !== asked || !up()) return; // another tab's take, ours, or another connection
    }
    // A tab idle when asked may have set its own take's name since: in one turn, read the name again and
    // put back only the very name read before.
    await named(async () => {
      let now;
      try { now = await request("GetProfileParameter", FILENAME); } catch { return; }
      if (now.parameterValue !== got.parameterValue || ours() || sock !== asked || !up()) return;
      restoreTo = got.defaultParameterValue && !isTakeName(got.defaultParameterValue) ? got.defaultParameterValue : OBS_FORMAT;
      await putBack(true);
    }).catch(() => {});
  }

  // A take's name goes to OBS. OBS handles requests side by side, so one it is slow with may still land
  // after a later one: it is held until OBS answers (or the connection goes), and the put-back and the
  // next take's name wait for it. The start itself gives up after the usual wait.
  function rename(value) {
    sentName = value;
    const sent = request("SetProfileParameter", { ...FILENAME, parameterValue: value }, true);
    const mark = sent.then(() => {}, () => {}).then(() => { if (renaming === mark) renaming = null; });
    renaming = mark;
    return new Promise((done, fail) => {
      const timer = later(() => fail(Object.assign(new Error("OBS did not answer."), { code: 0, sent: true })), delays.wait);
      sent.then((value) => { cancel(timer); done(value); }, (error) => { cancel(timer); fail(error); });
    });
  }

  // OBS's own file name goes back once the take has started (OBS has read the take's name by then).
  // One put-back at a time, none while a take OBS has not begun yet still needs its name there, and
  // none while the next take's name is on its way: OBS handles requests side by side, so a put-back
  // still under way could land after that name. So it is held until OBS answers it (or the connection
  // goes): one OBS is slow to answer may still do it, and a next take's name waits for it.
  // It takes its turn with the other tabs' take names (`named`), and leaves alone a take name another tab
  // has set meanwhile: that tab puts OBS's own name back once its take has started. `inTurn`: already in one.
  // While a take here holds its turn, its put-back runs in that turn (see holding), so none is begun here.
  function putBack(inTurn = false) {
    if (!inTurn && holding) return holding.done;
    if (restoreTo === null || naming || unsure || setting) return Promise.resolve();
    restoring ??= (async () => {
      if (renaming) await renaming; // a take's name OBS is slow with lands first
      const send = async () => {
        const value = restoreTo;
        if (value === null) return;
        await request("SetProfileParameter", { ...FILENAME, parameterValue: value }, true);
        if (restoreTo === value) restoreTo = null;
      };
      try {
        await (inTurn ? send() : named(async () => {
          const now = await request("GetProfileParameter", FILENAME, true); // held like the put-back itself
          // Not this tab's take name any more: another tab's take, a name the person set, or a put-back whose answer got lost.
          if (now.parameterValue !== sentName) { restoreTo = null; return; }
          await send();
        }));
      } catch { /* tried again at the next connect or take */ }
      restoring = null;
    })();
    return restoring;
  }

  /**
   * Start a take recorded under `name` (from takeName). Resolves true once OBS took it (or said it
   * started). A stop asked meanwhile calls it off, or stops it once OBS says it started. `fresh()`, when
   * given, is asked in the naming turn for the name to use after all: another tab's take of the same
   * scene may have been counted while this one waited for its turn, and its number must not be reused.
   */
  async function start(first, fresh) {
    let name = first;
    // While the take before is stopping, the next one may be asked for: it waits for that stop.
    if (link.state !== "on" || ((link.recording || link.pending) && !stopping) || busy) return false;
    busy = true;
    stopAsked = false;
    lastEnded = null;
    const turn0 = turns;
    const at = url;
    set({ problem: "", starting: name, calledOff: false });
    let ok = false;
    let asked = false;
    let mine = false; // this start read OBS's own name to put back
    let sent = false; // this take's name went to OBS
    try {
      // OBS refuses a start until the take before has really stopped, and that stop's put-back of OBS's
      // own format goes first: wait for it, then read the format.
      if (stopping) {
        const stopped = stopping.done;
        await new Promise((resolve) => { wake = resolve; stopped.then(resolve); });
        wake = null;
      }
      if (stopAsked) throw new Error("Called off.");
      // The stop did not get through (the connection dropped, or OBS refused it): no take on top of it.
      if (link.recording || link.pending) throw new Error("OBS still records.");
      // A take before whose start got no answer is given up for this one: its name in OBS is replaced now.
      if (unsure) { leave(unsure); setUnsure(null); link.maybe = ""; cancel(unsureWait); }
      // No put-back from here until this take has started, and one still on its way to OBS lands first.
      // A stop (R again) calls the take off while it waits.
      setting = true;
      if (restoring || renaming) {
        const put = Promise.all([restoring, renaming]);
        await new Promise((resolve) => { wake = resolve; put.then(resolve); });
        wake = null;
      }
      if (stopAsked) throw new Error("Called off.");
      // In its turn: never between another tab's look at the name and its put-back. R calls it off meanwhile.
      // The turn is kept until OBS has begun this take (or gave it up, refused or never answered it and it
      // was given up, or it was called off), and this take's put-back runs still in it, so no other tab's
      // take name lands before OBS has read this one, and the next tab reads OBS's own name again.
      const giveUp = new AbortController();
      wake = () => giveUp.abort();
      letGo(true); // nothing of a take before holds a turn now
      let over;
      const h = { name, free: null, armed: false, freed: false, done: new Promise((resolve) => { over = resolve; }) };
      const begun = new Promise((free) => { h.free = free; });
      holding = h;
      const drop = () => { if (holding === h) holding = null; over(); };
      try {
        await named(async () => {
          if (stopAsked) throw new Error("Called off.");
          // Picked again in the turn: another tab's take before was counted by now (once OBS took its start).
          let again = null;
          try { again = fresh?.(); } catch { /* the page's trouble: the name picked before stands */ }
          if (again && again !== name) { name = again; h.name = again; set({ starting: again }); }
          // Read in the turn: another tab's take before has put OBS's own name back by now, in its own turn.
          const got = await request("GetProfileParameter", FILENAME);
          if (restoreTo === null) {
            mine = true;
            const own = got.parameterValue;
            restoreTo = own && !isTakeName(own) ? own : (got.defaultParameterValue && !isTakeName(got.defaultParameterValue) ? got.defaultParameterValue : OBS_FORMAT);
          }
          // Another tab's take may have begun while this one waited for its turn (its name is still in OBS
          // when its put-back did not get through): OBS refuses a start while it records, and this take's
          // name must not go over that take's put-back.
          if (link.recording || (isTakeName(got.parameterValue) && (await recordStatus()).outputActive)) throw new Error("OBS still records.");
          if (stopAsked) throw new Error("Called off.");
          sent = true;
          return rename(name);
        }, giveUp.signal, async (locked) => {
          await begun;
          // No real turn (no Web Locks): the put-back looks first for another tab's take name, as any does then.
          if (!locked) { drop(); await putBack(); return; }
          try { await putBack(true); } finally { drop(); }
        });
      } catch (error) {
        drop(); // its turn never got as far as the take's name: nothing held
        throw error;
      } finally { wake = null; }
      if (stopAsked) throw new Error("Called off.");
      if (holding?.name === name) holding.armed = true;
      setNaming(name);
      setting = false;
      asked = true;
      await request("StartRecord");
      news++;
      count(name);
      // OBS began that take and stopped it again before its answer came (OBS handles requests side by
      // side): the take is over, and the late answer never brings it back.
      if (lastEnded === name) {
        stopAsked = false; // nothing left to stop
        putBack();
      } else {
        // OBS took the start. That is not yet a recording: OBS answers before the recording begins, and
        // may not begin it at all. The take is pending until OBS says it records (recordChanged, or its
        // answer when asked after the usual wait); only then does the link say recording.
        if (!link.recording) set({ pending: name });
        else if (!link.take) set({ take: name });
        // OBS reads the name as the recording begins, which may be after its answer: its own goes back
        // once OBS says it started (recordChanged), or says it records when asked after the usual wait.
        cancel(startedWait);
        if (naming === name) watchStart(name);
      }
      ok = true;
    } catch (error) {
      setting = false;
      if (naming === name) naming = null; // its turn goes below, unless the take is kept as unsure
      // OBS said it started before its answer was lost, or began and stopped it already (it stays over).
      if (link.take === name || lastEnded === name) { ok = true; if (lastEnded === name) { stopAsked = false; putBack(); } }
      else {
        // Asked to record and never answered: OBS may be recording under this name, or begin yet, so it
        // is used, and it stays in OBS (no put-back) until OBS records or the take is called off.
        // Not when the link started over meanwhile (a new password, off and on): that gives the take up.
        if (asked && error.sent) { count(name); if (turns === turn0) { unsure = name; link.maybe = name; } else leave(name, false, at); }
        if (!sent && mine) restoreTo = null; // its name never went to OBS: nothing of this take's to put back
        putBack(); // not waited for (no time limit); a put-back under way is waited for by the next take, and R calls that off
        if (link.on && !stopAsked && turns === turn0) set({ problem: "start" });
        // A stop asked for a take OBS may be recording holds until the next connect says how OBS is.
        if (unsure !== name) stopAsked = false;
      }
    } finally {
      busy = false;
      letGo(holding?.name === name && !holding.armed); // a start that never got as far as StartRecord gives its turn up
      set({ starting: "", calledOff: false });
    }
    // Not answered on a connection still up: ask OBS now whether it records that take, and again while
    // it does not (a dropped connection asks once it is back).
    if (!ok && unsure === name && up()) afterConnect();
    stopIfAsked();
    return ok;
  }

  /**
   * Stop the recording. The stop is held (`stopping`) from this moment until OBS says it has stopped:
   * OBS answers StopRecord before the recording has finished, and a connection that drops meanwhile,
   * or was down when the stop was asked, must not lose it. The take ends (and `ended` hears of it)
   * only once OBS no longer records. False when there is nothing to stop, or OBS refused.
   */
  async function stop() {
    if (link.starting) { // called off, or held once OBS has taken the start
      if (!stopAsked) stopAskedAt = now();
      stopAsked = true;
      if (!link.calledOff) set({ calledOff: true });
      wake?.();
      return true;
    }
    if (stopping) return true;
    // A take whose start got no answer: OBS may be recording it, so its stop is held like any other
    // (from when it was first asked) until OBS says how things are.
    const maybe = !link.recording && !link.pending && unsure ? unsure : null;
    if (!link.on || (!link.recording && !link.pending && !maybe)) return false;
    // With OBS out of reach only a take of ours is stopped (once OBS is back, if it still records it):
    // whether OBS still records its own recording is not known.
    if (link.state !== "on" && !link.take && !link.pending && !maybe) return false;
    // A take OBS took and has not said it began (`early`): its stop is held too, from when it was first
    // asked, so a recording OBS begins long after that (in OBS itself, after a drop) is never taken for it.
    const early = naming;
    const held = { at: (maybe || early) && stopAsked ? stopAskedAt : now(), asking: false, taken: false, maybe, early };
    stopAsked = false;
    held.done = new Promise((resolve) => { held.resolve = resolve; });
    stopping = held;
    set({ stopping: true, problem: "" });
    return sendStop();
  }

  /** Resolves once a stop held is over (at once when nothing is stopping). */
  const whenStopped = () => stopping?.done ?? Promise.resolve();

  /** The folder OBS records to ("D:\\Stream"), for the 0- mark's line in the files popover; null when OBS will not say. */
  async function recordDir() {
    try {
      const dir = (await request("GetRecordDirectory"))?.recordDirectory;
      return typeof dir === "string" && dir ? dir : null;
    } catch { return null; }
  }

  /**
   * Whether the favourite-take add-on runs in OBS (see addOnRunning): reads its time, and when there is one,
   * reads again `delays.addOn` later. Null while OBS is out of reach or will not say.
   */
  async function addOn() {
    const read = async () => (await request("GetProfileParameter", ADD_ON))?.parameterValue;
    try {
      const first = await read();
      if (typeof first !== "string" || !/^\d+$/.test(first)) return false; // the add-on never wrote a time
      await new Promise((done) => later(done, delays.addOn));
      return addOnRunning(first, await read());
    } catch { return null; }
  }

  /**
   * Tells the favourite-take add-on the favourites (TOOLS-500): `names` is a take name or a list of them,
   * newest first (see favouritesValue); `best` { project, text } is best-takes.md's text for the add-on
   * to write. What OBS has not taken yet (closed, out of reach, refused) is kept, the newest per scene,
   * and sent with the next star or as soon as the link is back. True once OBS has this star and what was owed
   * before it; "favourites" when OBS has the favourites but refused best-takes.md's text (it stays owed).
   */
  // One send at a time: each reads the list the one before it wrote, so two quick stars keep both.
  let marking = Promise.resolve();
  let owed = []; // take names not yet in OBS, newest first, one per scene folder
  const owedBest = new Map(); // project → best-takes.md text not yet in OBS, the newest last
  const folderOf = (n) => n.slice(0, n.lastIndexOf("/") + 1);
  // True when OBS took what was owed as this send started (a star that comes in meanwhile has its own send);
  // "favourites" when it took the favourites and refused the text; false when OBS refused the favourites or
  // was out of reach, even if a newer star has since taken their place.
  function sendOwed() {
    const run = marking.then(async () => {
      const names = [...owed];
      const best = [...owedBest];
      let starred = false; // the favourites are in OBS: the add-on gives the 0- whatever happens to the text
      try {
        if (names.length) {
          let value = (await request("GetProfileParameter", FAVOURITES))?.parameterValue;
          const kept = Math.max(FAVOURITES_KEPT, names.length);
          for (const n of [...names].reverse()) value = favouritesValue(value, n, kept);
          await request("SetProfileParameter", { ...FAVOURITES, parameterValue: value });
          owed = owed.filter((n) => !names.includes(n));
          starred = true;
        }
        if (best.length) {
          let value = (await request("GetProfileParameter", BEST_TAKES))?.parameterValue;
          for (const [project, text] of best) value = bestTakesValue(value, project, text);
          await request("SetProfileParameter", { ...BEST_TAKES, parameterValue: value });
          for (const [project, text] of best) if (owedBest.get(project) === text) owedBest.delete(project);
        }
        return true;
      } catch { return starred && "favourites"; /* the rest kept: sent again with the next star or when the link is back */ }
    });
    marking = run;
    return run;
  }
  function markFavourite(names, best) {
    for (const name of [names].flat().reverse()) owed = [name, ...owed.filter((n) => folderOf(n) !== folderOf(name))];
    if (best) { owedBest.delete(best.project); owedBest.set(best.project, best.text); }
    return sendOwed();
  }
  /** Drops what OBS has not taken yet ('Plain name' picked: Plain sends nothing, also once OBS is back). */
  function forgetFavourites() {
    owed = [];
    owedBest.clear();
  }
  sendWhenBack = () => { if (owed.length || owedBest.size) sendOwed(); };

  return Object.assign(link, { turn, retry, start, stop, whenStopped, elsewhere, recordDir, markFavourite, forgetFavourites, addOn });
}
