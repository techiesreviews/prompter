// The Techies Prompter helper's logic (TOOLS-491 step 3). Each Prompter tab gets one main screen
// window of its own: its first tab is the helper's waiting page, and each page the Prompter shows gets
// a real tab there, opened once and brought to the front again later, so it never loads again (the
// Playground keeps its state). The Prompter's own window keeps the keys: the main screen opens without
// taking the focus, and the Prompter's window gets it back after the main screen goes full screen.
// It needs no access to other tabs: it only opens tabs and windows and brings its own tabs forward.
// What it remembers (which tab shows which page address, per Prompter tab) is in the browser's session
// storage, in memory only, so a background that went to sleep picks up where it was.
// The spotlight (TOOLS-491 step 5) needs one more thing: leave to run spot.js on a page's site. The
// helper asks for nothing up front; on Connect the Prompter names its script's sites, and the main
// screen's waiting page asks the person about each one once (Allow, then the browser's own question).
// A site said no to is kept (local storage) and never asked again; Lex, 2026-12-03: "once per site,
// and only for that script's sites".

/** The Prompter's sites: the live one, its preview (new and old address), and this computer for tests. */
export function prompterSite(origin) {
  return origin === "https://prompter.techies.tools" || origin === "https://preview-prompter.techies.tools"
    || origin === "https://preview.prompter.techies.tools" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(String(origin));
}

/** A page address the helper opens: a web page only (http or https), never a browser or file page. */
export function pageAddress(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch { return ""; }
}

/**
 * Another screen's free area, where the main screen opens full screen, or null (one screen, or the
 * Prompter was not allowed to place windows): then a plain window opens and the person drags it.
 */
export function screenArea(area) {
  if (!area || typeof area !== "object") return null;
  const n = (v, min) => (Number.isInteger(v) && v >= min && v <= 100000 ? v : null);
  const out = { left: n(area.left, -100000), top: n(area.top, -100000), width: n(area.width, 200), height: n(area.height, 200) };
  return Object.values(out).every((v) => v !== null) ? out : null;
}

/**
 * A page's site as the browser's site pattern ("https://host/*", every port), or "": web pages only,
 * and never a pattern that covers more than one site.
 */
export function siteOf(url) {
  try {
    const u = new URL(url);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.hostname.includes("*")) return "";
    return `${u.protocol}//${u.hostname}/*`;
  } catch { return ""; }
}

/** A site pattern the Prompter may name: exactly one site, as siteOf writes it. */
const plainSite = (p) => typeof p === "string" && p.endsWith("/*") && siteOf(p.slice(0, -1)) === p;

/** At most this many sites are asked about at once. */
const SITES_MAX = 50;

/** The size of the plain window that opens when no other screen is known. */
export const PLAIN_WINDOW = { width: 1400, height: 900 };

export function startHelper(chrome, now = () => Date.now()) {
  const store = chrome.storage.session;
  const waitingUrl = chrome.runtime.getURL("waiting.html");
  const keyOf = (tabId) => `screen:${tabId}`;
  const load = async (tabId) => (await store.get(keyOf(tabId)))[keyOf(tabId)] || null;
  const save = (tabId, screen) => store.set({ [keyOf(tabId)]: screen });
  const tried = async (call) => { try { return await call(); } catch { return null; } };
  // The sites said no to (kept for good), the questions on the main screen ([{ site, tabIds }]), and the
  // sites whose Allow the browser's own question then refused (not asked again until the next Connect or
  // script: `later`).
  const blockedSites = async () => (await chrome.storage.local.get("blocked")).blocked || [];
  const askingNow = async () => (await store.get("asking")).asking || [];
  const saveAsking = (asking) => (asking.length ? store.set({ asking }) : store.remove("asking"));
  const laterSites = async () => (await store.get("later")).later || [];
  // A Prompter tab's questions go (a closed tab, or a take that starts); those another tab waits for stay.
  const dropAsking = async (tabId) => {
    const asking = await askingNow();
    if (!asking.some((a) => a.tabIds.includes(tabId))) return;
    await saveAsking(asking.map((a) => ({ ...a, tabIds: a.tabIds.filter((t) => t !== tabId) })).filter((a) => a.tabIds.length));
  };
  const allowed = (site) => chrome.permissions.contains({ origins: [site] });
  const late = (m) => typeof m.until === "number" && now() > m.until; // the Prompter stopped waiting

  // The Prompter tab's main screen window. With none (or it was closed), only Connect and a click (a
  // link button, a Before recording run) open one; a page that comes by itself gets null, so a window
  // closed by hand never comes back on its own, also before the Prompter has heard it went.
  async function screenFor(from, area, open) {
    const screen = await load(from.tabId);
    if (screen && await tried(() => chrome.windows.get(screen.windowId))) return screen;
    if (!open) return null;
    const place = screenArea(area);
    const win = await chrome.windows.create({ url: waitingUrl, focused: false, type: "normal", ...(place || PLAIN_WINDOW) });
    const fresh = { windowId: win.id, waitTabId: win.tabs?.[0]?.id ?? null, tabs: {} };
    await save(from.tabId, fresh);
    // On another screen it fills that screen (full screen stays while its tabs change); the Prompter's
    // window takes the keys back, so the clicker and Space keep working there.
    if (place) await tried(() => chrome.windows.update(win.id, { state: "fullscreen" }));
    await tried(() => chrome.windows.update(from.windowId, { focused: true }));
    return fresh;
  }

  // Brings a tab of the main screen forward, or opens it there when it is gone (closed by hand).
  async function front(screen, tabId, url) {
    if (tabId != null && await tried(() => chrome.tabs.update(tabId, { active: true }))) return { tabId, opened: false };
    const tab = await chrome.tabs.create({ windowId: screen.windowId, url, active: true });
    return { tabId: tab.id, opened: true };
  }

  const NO_SCREEN = { ok: false, error: "no main screen" };
  const asks = {
    async "open-screen"(from, m) {
      await screenFor(from, m.area, true);
      return { ok: true };
    },
    async show(from, m) {
      const url = pageAddress(m.url);
      if (!url) return { ok: false, error: "not a web page" };
      const screen = await screenFor(from, m.area, m.click === true);
      if (!screen) return NO_SCREEN;
      if (late(m)) return { ok: false, error: "too late" }; // a new main screen took that long
      const { tabId, opened } = await front(screen, screen.tabs[url], url);
      screen.tabs[url] = tabId;
      await save(from.tabId, screen);
      return { ok: true, opened };
    },
    async wait(from, m) {
      const screen = await screenFor(from, m.area, false);
      if (!screen) return NO_SCREEN;
      const { tabId } = await front(screen, screen.waitTabId, waitingUrl);
      screen.waitTabId = tabId;
      await save(from.tabId, screen);
      return { ok: true };
    },
    // The script's sites: which are allowed, which were said no to, and which the main screen's waiting
    // page now asks about (it comes forward with the question). Only plain sites, never a wildcard.
    // withdraw: a take started, so this tab's questions leave the waiting page (asked again later).
    // again: the Prompter asks once more because a question was answered; a site whose Allow the browser
    // then refused stays out of it (in no list). Any other ask (Connect, a script opened) asks it again.
    async sites(from, m) {
      if (m.withdraw === true) {
        await dropAsking(from.tabId);
        return { ok: true };
      }
      const named = [...new Set((Array.isArray(m.sites) ? m.sites : []).filter(plainSite))].slice(0, SITES_MAX);
      const blocked = await blockedSites();
      const later = m.again === true ? await laterSites() : [];
      if (m.again !== true) await store.remove("later");
      const answer = { ok: true, allowed: [], blocked: [], asking: [] };
      for (const site of named) {
        if (await allowed(site)) answer.allowed.push(site);
        else if (blocked.includes(site)) answer.blocked.push(site);
        else if (!later.includes(site)) answer.asking.push(site);
      }
      if (!answer.asking.length) return answer;
      const screen = await screenFor(from, m.area, false);
      if (!screen) return NO_SCREEN;
      const asking = await askingNow();
      for (const site of answer.asking) {
        const q = asking.find((a) => a.site === site);
        if (!q) asking.push({ site, tabIds: [from.tabId] });
        else if (!q.tabIds.includes(from.tabId)) q.tabIds.push(from.tabId);
      }
      await saveAsking(asking);
      const { tabId } = await front(screen, screen.waitTabId, waitingUrl);
      screen.waitTabId = tabId;
      await save(from.tabId, screen);
      return answer;
    },
    // Spotlight words on a page, or turn it off: only in the main screen's own tab for that page, only on
    // a site the person allowed. spot.js looks for the words there; nothing comes back but yes or no.
    async spot(from, m) {
      if (typeof m.words !== "string" || m.words.length > 200) return { ok: false, error: "bad words" };
      const screen = await screenFor(from, m.area, false);
      if (!screen) return NO_SCREEN;
      const url = pageAddress(m.url);
      const tabId = url ? screen.tabs[url] : undefined;
      if (tabId == null) return { ok: false, error: "missed" };
      const site = siteOf(url);
      if (!await allowed(site)) {
        // Blocked only when the person said Block; a site never asked about is asked about first.
        return { ok: false, error: (await blockedSites()).includes(site) ? "blocked" : "not asked" };
      }
      // A link that goes on to another site (example.com to www.example.com, a sign-in page) ends on a
      // site the person was never asked about. The browser shows a tab's address only for a site the
      // helper may open, so a loaded tab with no address is on such a site (one that shows it was allowed).
      const tab = await chrome.tabs.get(tabId).catch(() => null); // safe to drop: a closed tab is reported as Missed just below
      if (!tab) return { ok: false, error: "missed" };
      if (tab.status === "complete" && !tab.url) return { ok: false, error: "other site" };
      // The browser runs this only once the page has loaded, so the next ask does not wait for it (inTurn).
      // Two spotlights on one page still run in the order asked.
      return { page: spotOn(tabId, m) };
    },
  };

  async function spotOn(tabId, m) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["spot.js"] });
      // The page checks the deadline once more, so a spotlight that arrives after its lines does nothing.
      const [run] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (words, on, until, turn) => globalThis.techiesSpot?.spot(words, on, until, turn) ?? false,
        args: [m.words, m.on === true, Number.isFinite(m.until) ? m.until : null, Number.isFinite(m.turn) ? m.turn : null],
      });
      return run?.result === true ? { ok: true } : { ok: false, error: "missed" };
    } catch {
      return { ok: false, error: "missed" }; // the tab was closed, or went to another site while loading
    }
  }

  // The person's answer from the main screen's waiting page (waiting.js), after Allow (and the
  // browser's own question) or Block. Only the helper's own page can answer; the Prompter cannot.
  // Only Block is kept for good. An Allow the browser's own question refused (closed or said no) waits
  // until the next Connect or script, which asks again.
  async function answered(m) {
    const asking = await askingNow();
    const q = asking.find((a) => a.site === m.site);
    if (!q) return { ok: false, error: "not asked" };
    if (!await allowed(q.site)) {
      const kept = m.block === true ? await blockedSites() : await laterSites();
      if (!kept.includes(q.site)) {
        await (m.block === true ? chrome.storage.local.set({ blocked: [...kept, q.site] }) : store.set({ later: [...kept, q.site] }));
      }
    }
    await saveAsking(asking.filter((a) => a !== q));
    for (const tabId of q.tabIds) await tried(() => chrome.tabs.sendMessage(tabId, { type: "sites" }));
    return { ok: true };
  }

  // One ask at a time, so two quick asks never open two windows or two tabs for one page. A page whose
  // turn comes after the Prompter stopped waiting for it (`until`, the same computer's clock) is not
  // shown: the Prompter has said Missed, and the screen stays where it was. The waiting page still
  // comes, late or not, as it only ever hides a page, and so do turning a spotlight off and a take
  // withdrawing its site questions. An answer that waits for a page (`page`) comes when that page is ready,
  // after its turn: one slow page never holds up a switch to another.
  let queue = Promise.resolve();
  const inTurn = (work, reply) => {
    const run = () => work().then((answer) => { if (answer?.page) answer.page.then(reply); else reply(answer); }, () => reply({ ok: false, error: "could not switch" }));
    queue = queue.then(run, run);
    return true; // answers later
  };
  const ownPage = (sender) => Boolean(sender.tab) && sender.frameId === 0 && String(sender.url).startsWith(chrome.runtime.getURL(""));
  const neverLate = (m) => m.type === "wait" || (m.type === "spot" && m.on !== true) || (m.type === "sites" && m.withdraw === true);
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (m && m.type === "answer" && ownPage(sender)) return inTurn(() => answered(m), reply);
    const origin = sender.origin || (sender.url ? new URL(sender.url).origin : "");
    if (!sender.tab || sender.frameId !== 0 || !prompterSite(origin) || !m || !Object.hasOwn(asks, m.type)) return false;
    const from = { tabId: sender.tab.id, windowId: sender.tab.windowId };
    return inTurn(() => (!neverLate(m) && late(m) ? Promise.resolve({ ok: false, error: "too late" }) : asks[m.type](from, m)), reply);
  });

  // A main screen closed by hand: forgotten, and its Prompter tab hears so (the next Connect opens another
  // and asks again). Its questions went with its waiting page, so they go too, unless another Prompter tab
  // waits for them.
  chrome.windows.onRemoved.addListener(async (windowId) => {
    const all = await store.get(null);
    for (const [key, screen] of Object.entries(all)) {
      if (!key.startsWith("screen:") || screen?.windowId !== windowId) continue;
      await store.remove(key);
      const tabId = Number(key.slice("screen:".length));
      inTurn(() => dropAsking(tabId), () => {});
      await tried(() => chrome.tabs.sendMessage(tabId, { type: "screen", open: false }));
    }
  });
  // A Prompter tab closed: what it remembered goes (its main screen stays open until closed by hand),
  // and so do its questions that no other Prompter tab waits for.
  chrome.tabs.onRemoved.addListener((tabId) => {
    store.remove(keyOf(tabId));
    inTurn(() => dropAsking(tabId), () => {});
  });
}
