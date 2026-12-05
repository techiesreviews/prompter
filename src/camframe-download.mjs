// The CamFrame download (TOOLS-555): when CamFrame is not found, the control bar's CamFrame button says
// CAMFRAME_DOWNLOAD_TIP and a click opens the newest CamFrame for this computer. The page may not call GitHub
// (its CSP), so it opens the site's own CAMFRAME_DOWNLOAD_PATH, and the Worker answers with a redirect to the
// file of the release GitHub marks Latest. Whatever cannot be told (the computer, GitHub's answer) opens
// CamFrame's release page instead. Inlined into the page (camframeComputer, camframeDownloadUrl) and used by
// the Worker (camframeDownloadTarget).

export const CAMFRAME_DOWNLOAD_TIP = "Download CamFrame to connect with the Prompter";
export const CAMFRAME_DOWNLOAD_PATH = "/api/camframe-download";
export const CAMFRAME_RELEASES = "https://github.com/techiesreviews/camframe/releases/latest";
export const CAMFRAME_LATEST_API = "https://api.github.com/repos/techiesreviews/camframe/releases/latest";
const CAMFRAME_ASSETS = "https://github.com/techiesreviews/camframe/releases/download/";

// The file each computer gets: the Windows installer (not the portable one) or the Mac disk image for its chip.
// The names match both builds (CamFrame-Setup-0.9.0-Windows-x64.exe, CamFrame-Rust-0.1.0-macOS-arm64-beta.dmg).
const CAMFRAME_FILES = {
  windows: /-Setup-[^/]*-Windows-x64\.exe$/,
  "mac-arm64": /-macOS-arm64(-beta)?\.dmg$/,
  "mac-x64": /-macOS-x64(-beta)?\.dmg$/,
};

/**
 * "windows", "mac-arm64", "mac-x64", or "" when it cannot tell. `arch` is the browser's
 * userAgentData architecture ("arm" or "x86"), which only Chromium browsers give: on a Mac without it the
 * chip is unknown. An iPad also says Mac, so a touch screen is not a Mac.
 */
export function camframeComputer({ platform = "", userAgent = "", arch = "", touch = 0 } = {}) {
  if (/^Win/i.test(platform) || /Windows NT/.test(userAgent)) return "windows";
  const mac = /^Mac/i.test(platform) || /Macintosh/.test(userAgent);
  if (!mac || touch > 1) return "";
  return arch === "arm" ? "mac-arm64" : arch === "x86" ? "mac-x64" : "";
}

/** Where the click goes: the site's download for a known computer on the live site, otherwise the release page. */
export function camframeDownloadUrl(computer, live) {
  return live && Object.hasOwn(CAMFRAME_FILES, computer) ? `${CAMFRAME_DOWNLOAD_PATH}?for=${computer}` : CAMFRAME_RELEASES;
}

/** The download link in a GitHub release for this computer, only if it points at CamFrame's own releases. */
export function pickCamframeAsset(release, computer) {
  const file = Object.hasOwn(CAMFRAME_FILES, computer) ? CAMFRAME_FILES[computer] : null;
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const found = file && assets.find((a) => typeof a?.name === "string" && file.test(a.name));
  const url = found?.browser_download_url;
  return typeof url === "string" && url.startsWith(CAMFRAME_ASSETS) ? url : null;
}

/**
 * The Worker's side: the address to redirect to for this computer. It asks GitHub for the Latest release
 * (public release facts, never a script); anything that goes wrong gives the release page.
 */
export async function camframeDownloadTarget(computer, fetchFn = fetch) {
  if (!Object.hasOwn(CAMFRAME_FILES, computer)) return CAMFRAME_RELEASES;
  try {
    // Cloudflare keeps GitHub's answer for 10 minutes, which cuts the calls to GitHub; when GitHub refuses one, the click gets the release page.
    const res = await fetchFn(CAMFRAME_LATEST_API, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "techies-prompter" },
      cf: { cacheTtl: 600, cacheEverything: true },
    });
    if (!res.ok) return CAMFRAME_RELEASES;
    return pickCamframeAsset(await res.json(), computer) ?? CAMFRAME_RELEASES;
  } catch {
    return CAMFRAME_RELEASES;
  }
}
