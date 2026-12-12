#!/usr/bin/env node
// Waits until an address answers with a given commit's build (the data-version scripts/build.mjs puts in a
// preview page). Exits 1 when it still does not after about two minutes.
// Usage: node scripts/check-version.mjs <url> <full commit>
import { setTimeout as sleep } from "node:timers/promises";

export async function waitForVersion(url, version, { tries = 24, waitMs = 5000 } = {}) {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`not a commit: ${version}`);
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(waitMs);
    try {
      const res = await fetch(url, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(10_000) });
      if (res.ok && (await res.text()).includes(`data-version="${version}"`)) return true;
    } catch {
      // No answer yet: a new address can take a moment.
    }
  }
  return false;
}

if (import.meta.main) {
  const [url, version = ""] = process.argv.slice(2);
  const there = await waitForVersion(url, version);
  console.log(there ? `${url} answers with ${version}` : `${url} does NOT answer with ${version}`);
  process.exitCode = there ? 0 : 1;
}
