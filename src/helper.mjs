// The browser helper's link (TOOLS-491 step 3; Lex, 2026-11-27: "install a small helper in the
// recording browser once"). The helper is a small Chrome or Edge extension (helper/ in this repo,
// served as HELPER_ZIP) that keeps one main screen window of its own with a real tab per page: the
// Prompter brings the right tab to the front at its line, so a page opened once (the Playground) never
// loads again. Without the helper each page opens in a window of its own when the main screen opens,
// then the main screen shows each page when the reading reaches it.
// The helper's content script runs only on this site, its preview and localhost (helper/manifest.json)
// and talks with the page through window.postMessage in this tab only; the page asks it to open its
// window, show a page or show its own waiting page, spotlight words on a page, or ask about the
// script's sites, and it answers each ask. Nothing about the script goes there but the page addresses
// it shows, their sites and a spotlight's words and turn (a number).
// scripts/build.mjs inlines this file into the page, so keep it import-free and use only
// `export function`/`export const` forms. helper/content.js repeats HELPER_TAG (test/helper.test.mjs
// checks they match).

/** The field that marks a message as the helper link's: "page" from the page, "helper" from the helper. */
export const HELPER_TAG = "techies-prompter-helper";

/** How long the page waits for the helper's answer before it counts the switch as missed. */
export const HELPER_ASK_MS = 5000;

/** Where the page offers the helper for download, a zip of helper/ (scripts/build.mjs makes it). */
export const HELPER_ZIP = "/helper/prompter-helper.zip";

/**
 * Whether this browser can take the helper, from `navigator.userAgentData`: Chrome, Edge or another
 * Chromium browser on a computer. Elsewhere (Firefox, Safari, a phone, an Android tablet that says it
 * is not mobile but cannot load extensions) the page does not offer it. A tablet in desktop-site mode
 * may not say Android; it then gets a download it cannot use, nothing worse.
 */
export function helperInstallable(uaData) {
  return Boolean(uaData && uaData.mobile === false && uaData.platform !== "Android" && Array.isArray(uaData.brands)
    && uaData.brands.some((b) => b && b.brand === "Chromium"));
}

/**
 * The asks the page makes: open its window (Connect), show a page, show its waiting page, turn a
 * spotlight on or off on a page (`words`, `on`, `turn`), and ask on the main screen about the script's sites
 * (`sites`, TOOLS-491 step 5: Lex, 2026-12-03, "once per site, and only for that script's sites").
 */
export const HELPER_ASKS = { open: "open-screen", show: "show", wait: "wait", spot: "spot", sites: "sites" };

/**
 * The page's side of the link. `post(message)` sends to the helper (window.postMessage in this tab);
 * `receive(data)` takes every message the tab hears and keeps only the helper's. `onChange` hears when
 * the helper says it is here, `onScreen(open)` when its window went (closed by hand), `onSites` when a
 * site question on the main screen was answered. `ask` answers
 * `{ ok, … }`, or `{ ok: false, error }` with no helper or no answer within HELPER_ASK_MS. Each ask
 * carries `until`, when the page stops waiting for it (`now()` plus HELPER_ASK_MS, the same computer's
 * clock), and the helper skips an ask whose turn comes after that, so a page given up on never shows late.
 */
export function helperLink({ post, clock = globalThis, now = () => Date.now(), onChange = () => {}, onScreen = () => {}, onSites = () => {} }) {
  let id = 0;
  const waiting = new Map();
  const link = {
    linked: false,
    version: "",
    hello() { post({ [HELPER_TAG]: "page", type: "hello" }); },
    receive(data) {
      if (!data || typeof data !== "object" || data[HELPER_TAG] !== "helper") return;
      if (data.type === "here") {
        const was = link.linked;
        link.linked = true;
        link.version = typeof data.version === "string" ? data.version : "";
        if (!was) onChange();
      } else if (data.type === "reply") {
        const done = waiting.get(data.id);
        if (!done) return;
        const { [HELPER_TAG]: _tag, type: _type, id: _id, ...answer } = data;
        done({ ...answer, ok: data.ok === true });
      } else if (data.type === "screen" && data.open === false) onScreen(false);
      else if (data.type === "sites") onSites();
    },
    ask(type, fields = {}) {
      if (!link.linked) return Promise.resolve({ ok: false, error: "no helper" });
      const n = ++id;
      return new Promise((resolve) => {
        const timer = clock.setTimeout(() => done({ ok: false, error: "no answer" }), HELPER_ASK_MS);
        const done = (answer) => {
          clock.clearTimeout(timer);
          waiting.delete(n);
          resolve(answer);
        };
        waiting.set(n, done);
        post({ ...fields, [HELPER_TAG]: "page", type, id: n, until: now() + HELPER_ASK_MS });
      });
    },
  };
  return link;
}
