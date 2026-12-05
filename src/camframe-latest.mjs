// The Worker's side of the CamFrame download (TOOLS-555): which file of the release GitHub marks Latest the
// site's CAMFRAME_DOWNLOAD_PATH redirects to. Only the Worker imports this file; the page never holds it,
// because the page may not call GitHub (its CSP and the self-contained page rule; test/build.test.mjs checks).

import { CAMFRAME_FILES, CAMFRAME_RELEASES } from "./camframe-download.mjs";

export const CAMFRAME_LATEST_API = "https://api.github.com/repos/techiesreviews/camframe/releases/latest";
const CAMFRAME_ASSETS = "https://github.com/techiesreviews/camframe/releases/download/";

/** The download link in a GitHub release for this computer, only if it points at CamFrame's own releases. */
export function pickCamframeAsset(release, computer) {
  const file = Object.hasOwn(CAMFRAME_FILES, computer) ? CAMFRAME_FILES[computer] : null;
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const found = file && assets.find((a) => typeof a?.name === "string" && file.test(a.name));
  const url = found?.browser_download_url;
  return typeof url === "string" && url.startsWith(CAMFRAME_ASSETS) ? url : null;
}

/**
 * The address to redirect to for this computer. It asks GitHub for the Latest release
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
