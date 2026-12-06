// The CamFrame download (TOOLS-555): when CamFrame is not found, the control bar's CamFrame button's tip says
// CAMFRAME_DOWNLOAD_TIP, and its "Download CamFrame" is a link to the newest CamFrame for this computer (a click on
// the button itself stays the switch). The page may not call GitHub (its CSP), so the link goes to the site's own
// CAMFRAME_DOWNLOAD_PATH, and the Worker answers with a redirect to the
// file of the release GitHub marks Latest. Whatever cannot be told (the computer, GitHub's answer) opens
// CamFrame's release page instead. Inlined into the page whole, so the Worker's GitHub call lives in the
// Worker-only src/camframe-latest.mjs, never here.

export const CAMFRAME_DOWNLOAD_LINK = "Download CamFrame";
export const CAMFRAME_DOWNLOAD_TIP = `${CAMFRAME_DOWNLOAD_LINK} to connect with the Prompter`;
export const CAMFRAME_DOWNLOAD_PATH = "/api/camframe-download";
export const CAMFRAME_RELEASES = "https://github.com/techiesreviews/camframe/releases/latest";

// The file each computer gets: the Windows installer (not the portable one) or the Mac disk image for its chip.
// The names match both builds (CamFrame-Setup-0.9.0-Windows-x64.exe, CamFrame-Rust-0.1.0-macOS-arm64-beta.dmg).
export const CAMFRAME_FILES = {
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

/** Where the tip's link goes: the site's download for a known computer on the live site, otherwise the release page. */
export function camframeDownloadUrl(computer, live) {
  return live && Object.hasOwn(CAMFRAME_FILES, computer) ? `${CAMFRAME_DOWNLOAD_PATH}?for=${computer}` : CAMFRAME_RELEASES;
}
