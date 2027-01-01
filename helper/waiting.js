// The spotlight's site question (TOOLS-491 step 5; Lex, 2026-12-03: "once per site, and only for that
// script's sites"): one site at a time, from the helper's list of questions (screen.js). Allow asks the
// browser for that one site (its own question follows); Block keeps the no. Either way the helper hears.
const card = document.querySelector(".ask");
const host = card.querySelector(".host");
let site = "";
async function drawAsk() {
  let asking = [];
  try { asking = (await chrome.storage.session.get("asking")).asking || []; } catch { asking = []; }
  const next = asking[0]?.site || "";
  if (next === site) return;
  site = next;
  card.hidden = !site;
  if (!site) return;
  host.textContent = site.replace(/^https?:\/\//, "").replace(/\/\*$/, "");
  card.querySelector('[data-a="allow"]').focus();
}
card.addEventListener("click", async (e) => {
  const button = e.target.closest("button[data-a]");
  if (!button || !site) return;
  const asked = site;
  if (button.dataset.a === "allow") {
    try { await chrome.permissions.request({ origins: [asked] }); } catch { /* the browser said no */ }
  }
  try { await chrome.runtime.sendMessage({ type: "answer", site: asked, block: button.dataset.a === "block" }); } catch { /* the helper is updating */ }
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === "session" && changes.asking) drawAsk(); });
drawAsk();
