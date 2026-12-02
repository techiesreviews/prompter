// The Techies Prompter helper, in the Prompter's own tab (manifest.json limits it to the Prompter's
// sites). It passes the page's asks to the helper's background (background.js) and its answers back,
// through window.postMessage in this tab only. Only the ask's type, the page address, the screen
// area, until when the page waits for the answer and whether a click asked for it go on; nothing
// else the page holds.
// The tag matches HELPER_TAG in the Prompter's src/helper.mjs.
(() => {
  const TAG = "techies-prompter-helper";
  const say = (message) => window.postMessage({ ...message, [TAG]: "helper" }, location.origin);
  const here = () => say({ type: "here", version: chrome.runtime.getManifest().version });
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m !== "object" || m[TAG] !== "page") return;
    if (m.type === "hello") { here(); return; }
    const failed = () => say({ type: "reply", id: m.id, ok: false, error: "helper not answering" });
    let sent;
    try {
      sent = chrome.runtime.sendMessage({ type: m.type, url: m.url, area: m.area, until: m.until, click: m.click === true });
    } catch {
      failed(); // the helper was turned off or updated since this tab loaded
      return;
    }
    sent.then((answer) => say({ ok: false, ...(answer || {}), type: "reply", id: m.id }), failed);
  });
  chrome.runtime.onMessage.addListener((m) => {
    if (m && m.type === "screen") say({ type: "screen", open: m.open === true });
  });
  here();
})();
