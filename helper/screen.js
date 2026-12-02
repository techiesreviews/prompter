// The Techies Prompter helper's logic (TOOLS-491 step 3). Each Prompter tab gets one main screen
// window of its own: its first tab is the helper's waiting page, and each page the Prompter shows gets
// a real tab there, opened once and brought to the front again later, so it never loads again (the
// Playground keeps its state). The Prompter's own window keeps the keys: the main screen opens without
// taking the focus, and the Prompter's window gets it back after the main screen goes full screen.
// It needs no access to other tabs: it only opens tabs and windows and brings its own tabs forward.
// What it remembers (which tab shows which page address, per Prompter tab) is in the browser's session
// storage, in memory only, so a background that went to sleep picks up where it was.

/** The Prompter's sites: the live one, its preview, and this computer for tests. */
export function prompterSite(origin) {
  return origin === "https://prompter.techies.tools" || origin === "https://preview.prompter.techies.tools"
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(String(origin));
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

/** The size of the plain window that opens when no other screen is known. */
export const PLAIN_WINDOW = { width: 1400, height: 900 };

export function startHelper(chrome, now = () => Date.now()) {
  const store = chrome.storage.session;
  const waitingUrl = chrome.runtime.getURL("waiting.html");
  const keyOf = (tabId) => `screen:${tabId}`;
  const load = async (tabId) => (await store.get(keyOf(tabId)))[keyOf(tabId)] || null;
  const save = (tabId, screen) => store.set({ [keyOf(tabId)]: screen });
  const tried = async (call) => { try { return await call(); } catch { return null; } };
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
  };

  // One ask at a time, so two quick asks never open two windows or two tabs for one page. A page whose
  // turn comes after the Prompter stopped waiting for it (`until`, the same computer's clock) is not
  // shown: the Prompter has said Missed, and the screen stays where it was. The waiting page still
  // comes, late or not, as it only ever hides a page.
  let queue = Promise.resolve();
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    const origin = sender.origin || (sender.url ? new URL(sender.url).origin : "");
    if (!sender.tab || sender.frameId !== 0 || !prompterSite(origin) || !m || !Object.hasOwn(asks, m.type)) return false;
    const from = { tabId: sender.tab.id, windowId: sender.tab.windowId };
    const run = () => (m.type !== "wait" && late(m) ? Promise.resolve({ ok: false, error: "too late" }) : asks[m.type](from, m))
      .then(reply, () => reply({ ok: false, error: "could not switch" }));
    queue = queue.then(run, run);
    return true; // answers later
  });

  // A main screen closed by hand: forgotten, and its Prompter tab hears so (the next Connect opens another).
  chrome.windows.onRemoved.addListener(async (windowId) => {
    const all = await store.get(null);
    for (const [key, screen] of Object.entries(all)) {
      if (!key.startsWith("screen:") || screen?.windowId !== windowId) continue;
      await store.remove(key);
      const tabId = Number(key.slice("screen:".length));
      await tried(() => chrome.tabs.sendMessage(tabId, { type: "screen", open: false }));
    }
  });
  // A Prompter tab closed: what it remembered goes (its main screen stays open until closed by hand).
  chrome.tabs.onRemoved.addListener((tabId) => { store.remove(keyOf(tabId)); });
}
