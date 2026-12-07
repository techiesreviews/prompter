// TOOLS-555 (Lex, 2026-12-05: "I want the tool tip to be very simple when it cannot connect, something like,
// download cameframe to connect with the prompter. when clicking it, it downloads latest release of camframe"):
// the bar's CamFrame button, when CamFrame is not found, opens a download of the release GitHub marks Latest,
// the file for this computer, through the site's own /api/camframe-download (the page itself may not call GitHub).
import { test } from "node:test";
import assert from "node:assert/strict";
import "./runtime.mjs";
import { CAMFRAME_DOWNLOAD_LINK, CAMFRAME_DOWNLOAD_PATH, CAMFRAME_RELEASES, camframeComputer, camframeDownloadUrl } from "../src/camframe-download.mjs";
import { CAMFRAME_LATEST_API, camframeDownloadTarget, pickCamframeAsset } from "../src/camframe-latest.mjs";

const { default: worker } = await import("../src/worker.mjs");

const SITE = "https://prompter.techies.tools";
const DL = "https://github.com/techiesreviews/camframe/releases/download";
const asset = (tag, name) => ({ name, browser_download_url: `${DL}/${tag}/${name}` });
// The real asset names of the two releases on 2026-12-05.
const ELECTRON = { tag_name: "v0.9.0", assets: ["CamFrame-0.9.0-macOS-arm64.dmg", "CamFrame-0.9.0-macOS-arm64.zip", "CamFrame-0.9.0-macOS-x64.dmg", "CamFrame-0.9.0-macOS-x64.zip", "CamFrame-Portable-0.9.0-Windows-x64.exe", "CamFrame-Setup-0.9.0-Windows-x64.exe", "scenes.png"].map((n) => asset("v0.9.0", n)) };
const RUST = { tag_name: "rust-v0.1.0", assets: ["CamFrame-Rust-0.1.0-macOS-arm64-beta.dmg", "CamFrame-Rust-0.1.0-macOS-arm64-beta.zip", "CamFrame-Rust-0.1.0-macOS-x64-beta.dmg", "CamFrame-Rust-0.1.0-macOS-x64-beta.zip", "CamFrame-Rust-Portable-0.1.0-Windows-x64.exe", "CamFrame-Rust-Setup-0.1.0-Windows-x64.exe", "SHA256SUMS.txt"].map((n) => asset("rust-v0.1.0", n)) };

test("the tip says only Download CamFrame (Lex, 2026-12-07: \"Just make it say download camframe\")", () => {
  assert.equal(CAMFRAME_DOWNLOAD_LINK, "Download CamFrame");
  assert.equal(CAMFRAME_RELEASES, "https://github.com/techiesreviews/camframe/releases/latest");
  assert.equal(CAMFRAME_LATEST_API, "https://api.github.com/repos/techiesreviews/camframe/releases/latest");
});

test("camframeComputer: Windows, or a Mac with its chip; anything it cannot tell is empty", () => {
  const winUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const macUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  assert.equal(camframeComputer({ platform: "Windows", userAgent: winUA }), "windows");
  assert.equal(camframeComputer({ platform: "Win32", userAgent: winUA }), "windows");
  assert.equal(camframeComputer({ platform: "macOS", userAgent: macUA, arch: "arm" }), "mac-arm64");
  assert.equal(camframeComputer({ platform: "MacIntel", userAgent: macUA, arch: "x86" }), "mac-x64");
  assert.equal(camframeComputer({ platform: "MacIntel", userAgent: macUA }), "", "Safari and Firefox do not say which chip");
  assert.equal(camframeComputer({ platform: "MacIntel", userAgent: macUA, arch: "arm", touch: 5 }), "", "an iPad says Mac too, but has a touch screen");
  assert.equal(camframeComputer({ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), "");
  assert.equal(camframeComputer({}), "");
});

test("camframeDownloadUrl: the site's download for a known computer on the live site; otherwise the release page", () => {
  assert.equal(CAMFRAME_DOWNLOAD_PATH, "/api/camframe-download");
  assert.equal(camframeDownloadUrl("windows", true), "/api/camframe-download?for=windows");
  assert.equal(camframeDownloadUrl("mac-arm64", true), "/api/camframe-download?for=mac-arm64");
  assert.equal(camframeDownloadUrl("mac-x64", true), "/api/camframe-download?for=mac-x64");
  assert.equal(camframeDownloadUrl("", true), CAMFRAME_RELEASES, "a computer it cannot tell");
  assert.equal(camframeDownloadUrl("windows", false), CAMFRAME_RELEASES, "a saved copy of the page has no site to ask");
});

test("pickCamframeAsset: the installer for Windows and the disk image for each Mac chip, in both builds' names", () => {
  assert.equal(pickCamframeAsset(ELECTRON, "windows"), `${DL}/v0.9.0/CamFrame-Setup-0.9.0-Windows-x64.exe`, "the installer, not the portable one");
  assert.equal(pickCamframeAsset(ELECTRON, "mac-arm64"), `${DL}/v0.9.0/CamFrame-0.9.0-macOS-arm64.dmg`);
  assert.equal(pickCamframeAsset(ELECTRON, "mac-x64"), `${DL}/v0.9.0/CamFrame-0.9.0-macOS-x64.dmg`);
  assert.equal(pickCamframeAsset(RUST, "windows"), `${DL}/rust-v0.1.0/CamFrame-Rust-Setup-0.1.0-Windows-x64.exe`);
  assert.equal(pickCamframeAsset(RUST, "mac-arm64"), `${DL}/rust-v0.1.0/CamFrame-Rust-0.1.0-macOS-arm64-beta.dmg`);
  assert.equal(pickCamframeAsset(RUST, "mac-x64"), `${DL}/rust-v0.1.0/CamFrame-Rust-0.1.0-macOS-x64-beta.dmg`);
});

test("pickCamframeAsset: nothing for an unknown computer, a missing file, or a link that is not CamFrame's own release", () => {
  assert.equal(pickCamframeAsset(ELECTRON, "linux"), null);
  assert.equal(pickCamframeAsset({ assets: [asset("v1", "CamFrame-1.0.0-macOS-x64.dmg")] }, "windows"), null);
  assert.equal(pickCamframeAsset({ assets: [{ name: "CamFrame-Setup-1.0.0-Windows-x64.exe", browser_download_url: "https://evil.example/CamFrame-Setup-1.0.0-Windows-x64.exe" }] }, "windows"), null);
  for (const odd of [null, {}, { assets: "x" }, { assets: [null, { name: 3 }] }]) assert.equal(pickCamframeAsset(odd, "windows"), null);
});

test("camframeDownloadTarget: asks GitHub for the Latest release once, and falls back to the release page", async () => {
  const asked = [];
  const github = (body, status = 200) => async (url, init) => { asked.push([url, init.headers["User-Agent"], init.cf?.cacheTtl]); return Response.json(body, { status }); };
  assert.equal(await camframeDownloadTarget("windows", github(ELECTRON)), `${DL}/v0.9.0/CamFrame-Setup-0.9.0-Windows-x64.exe`);
  assert.deepEqual(asked, [[CAMFRAME_LATEST_API, "techies-prompter", 600]], "GitHub's API wants a User-Agent; Cloudflare keeps its answer 10 minutes");
  assert.equal(await camframeDownloadTarget("mac-arm64", github(RUST)), `${DL}/rust-v0.1.0/CamFrame-Rust-0.1.0-macOS-arm64-beta.dmg`, "whichever build GitHub marks Latest");
  assert.equal(await camframeDownloadTarget("windows", github({ message: "API rate limit exceeded" }, 403)), CAMFRAME_RELEASES, "rate limited");
  assert.equal(await camframeDownloadTarget("windows", async () => { throw new TypeError("network"); }), CAMFRAME_RELEASES, "GitHub unreachable");
  assert.equal(await camframeDownloadTarget("windows", async () => new Response("not json")), CAMFRAME_RELEASES, "a broken answer");
  assert.equal(await camframeDownloadTarget("windows", github({ assets: [] })), CAMFRAME_RELEASES, "no file for this computer");
  const before = asked.length;
  assert.equal(await camframeDownloadTarget("linux", github(ELECTRON)), CAMFRAME_RELEASES);
  assert.equal(asked.length, before, "an unknown computer does not ask GitHub at all");
});

test("worker /api/camframe-download: GET from this site redirects to the file; other websites, other methods and floods are refused", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async () => Response.json(ELECTRON);
  const env = { ASSETS: { fetch: () => new Response("asset") } };
  const ask = (query, init = {}) => worker.fetch(new Request(`${SITE}/api/camframe-download${query}`, init), env);
  const res = await ask("?for=mac-x64", { headers: { "cf-connecting-ip": "198.51.200.1" } });
  assert.deepEqual([res.status, res.headers.get("Location"), res.headers.get("Cache-Control")], [302, `${DL}/v0.9.0/CamFrame-0.9.0-macOS-x64.dmg`, "no-store"]);
  const fallback = await ask("?for=nope", { headers: { "cf-connecting-ip": "198.51.200.2" } });
  assert.deepEqual([fallback.status, fallback.headers.get("Location")], [302, CAMFRAME_RELEASES]);
  assert.equal((await ask("?for=windows", { headers: { Origin: "https://evil.example", "cf-connecting-ip": "198.51.200.3" } })).status, 403);
  const post = await ask("?for=windows", { method: "POST", headers: { "cf-connecting-ip": "198.51.200.4" } });
  assert.deepEqual([post.status, post.headers.get("Allow")], [405, "GET"]);
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await ask("?for=windows", { headers: { "cf-connecting-ip": "198.51.200.5" } })).status);
  assert.deepEqual([statuses.slice(0, 20).every((s) => s === 302), statuses[20]], [true, 429], "20 a minute per client");
});
