// Which browser suites (test/browser/<name>.mjs) a change can reach, for `kit specs --affected`
// (kit pr runs it). Import-only: prompter-kit.mjs and test/specs-affected.test.mjs use it.
import { execFileSync } from "node:child_process";

/** Per suite, the changed paths that reach it; "*" for a suite not named here. Docs (.md) reach none;
 * the specs runner itself (this file, prompter-kit.mjs), the stand-ins' ports (test/specs-ports.mjs)
 * and the suites' shared helpers (test/suite-kit.mjs) reach every suite. */
const RUNNER = /^(scripts\/agents\/(prompter-kit|specs-affected)\.mjs|test\/(specs-ports|suite-kit)\.mjs)$/;
const either = (a, b) => new RegExp(`${a.source}|${b.source}`);
export const REACHES = {
  "range-field": either(/^(src\/ui\/(?!.*\.md$)|test\/browser\/range-field\.mjs$)/, RUNNER),
  page: either(/^(src\/(?!.*\.md$)|helper\/|fonts\/|scripts\/build\.mjs$|wrangler\.jsonc$|test\/browser\/page\.mjs$)/, RUNNER),
  // The browser helper (helper/, a Chrome extension) loaded in the browser: tabs on the main screen and
  // Text only's Missed when a switch fails.
  helper: either(/^(helper\/|src\/(page\.html|app\.js|core\.mjs|settings\.mjs|reading-line\.mjs|next-up\.mjs|main-screen\.mjs|helper\.mjs|spot\.mjs|open-script\.mjs)$|scripts\/build\.mjs$|test\/browser\/helper\.mjs$)/, RUNNER),
  "reading-wrap": either(/^(src\/(page\.html|app\.js|core\.mjs|settings\.mjs)$|fonts\/|scripts\/build\.mjs$|test\/browser\/reading-wrap\.mjs$)/, RUNNER),
  paragraphs: either(/^(src\/(page\.html|app\.js|core\.mjs|settings\.mjs|reading-line\.mjs|snap\.mjs)$|fonts\/|scripts\/build\.mjs$|test\/browser\/paragraphs\.mjs$)/, RUNNER),
  // The record light, plus what it checks beside the light: Text only's card, the Producer's cue through
  // /mcp and the relay, the scene at the reading line, R with Follow my voice on (its speech stand-in comes
  // from the page suite), and geometry the fonts decide.
  "record-light": either(/^(src\/(page\.html|app\.js|core\.mjs|obs\.mjs|settings\.mjs|reading-line\.mjs|next-up\.mjs|suggestions\.mjs|wire\.mjs|relay-link\.mjs|worker\.mjs|mcp\.mjs|relay\.mjs|token\.mjs|guard\.mjs|limiter\.mjs|speech\.mjs|follow\.mjs|own-words\.mjs|snap\.mjs)$|fonts\/|scripts\/build\.mjs$|wrangler\.jsonc$|test\/obs-standin\.mjs$|test\/browser\/(record-light|page)\.mjs$)/, RUNNER),
  // The 0- mark on the best take's files in the recordings folder, against the stand-in OBS.
  "best-mark": either(/^(src\/(page\.html|app\.js|core\.mjs|obs\.mjs|settings\.mjs)$|scripts\/build\.mjs$|test\/obs-standin\.mjs$|test\/browser\/best-mark\.mjs$)/, RUNNER),
  // Follow my voice after a scroll by hand (its speech stand-in comes from the page suite).
  // It also checks that the screen stays on while a script is read (src/stay-awake.mjs).
  // Snap to the line (src/snap.mjs) moves the page for a wheel, an arrow key, a touch and the scrollbar too.
  "hand-scroll": either(/^(src\/(page\.html|app\.js|core\.mjs|settings\.mjs|reading-line\.mjs|snap\.mjs|follow\.mjs|own-words\.mjs|speech\.mjs|stay-awake\.mjs)$|fonts\/|scripts\/build\.mjs$|test\/browser\/(hand-scroll|page)\.mjs$)/, RUNNER),
  // A [Your words: …] question in the script (its speech stand-in comes from the page suite), plus the
  // scene rail over it (the stand-in OBS) and the Producer's cue over it (the tab's end of the relay).
  "own-words": either(/^(src\/(page\.html|app\.js|core\.mjs|settings\.mjs|reading-line\.mjs|snap\.mjs|follow\.mjs|own-words\.mjs|open-script\.mjs|speech\.mjs|obs\.mjs|suggestions\.mjs|wire\.mjs|relay-link\.mjs)$|fonts\/|scripts\/build\.mjs$|test\/obs-standin\.mjs$|test\/browser\/(own-words|page)\.mjs$)/, RUNNER),
  // The Preview line on the test address's start screen: built in by scripts/build.mjs, gone once a script is open.
  "preview-label": either(/^(src\/(page\.html|app\.js)$|scripts\/build\.mjs$|test\/browser\/preview-label\.mjs$)/, RUNNER),
  // Studio's saves and video switches, from a stand-in Studio Helper: the place, the retake marks and the script kept.
  studio: either(/^(src\/(page\.html|app\.js|core\.mjs|settings\.mjs|reading-line\.mjs|snap\.mjs|follow\.mjs|own-words\.mjs|obs\.mjs|open-script\.mjs|prompter-suite\.mjs)$|scripts\/build\.mjs$|test\/obs-standin\.mjs$|test\/browser\/studio\.mjs$)/, RUNNER),
  // A file, a link or the agent's script that comes during a take, against the stand-in OBS and a stand-in relay.
  "take-script": either(/^(src\/(page\.html|app\.js|core\.mjs|obs\.mjs|settings\.mjs|open-script\.mjs|wire\.mjs|relay-link\.mjs)$|scripts\/build\.mjs$|test\/obs-standin\.mjs$|test\/browser\/take-script\.mjs$)/, RUNNER),
  "*": either(/^(src\/(?!.*\.md$)|test\/browser\/)/, RUNNER),
};

/** Committed, staged and unstaged changes since the branch left base, and new files not yet added (not ignored ones). */
export function changedSince(base, cwd) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const since = git("merge-base", base, "HEAD").trim();
  return [...new Set([...git("diff", "--name-only", since).split("\n"), ...git("ls-files", "--others", "--exclude-standard").split("\n")].filter(Boolean))];
}

/** The suites, of names, that any changed path reaches. */
export const suitesFor = (names, changed) => names.filter((n) => changed.some((f) => (REACHES[n] || REACHES["*"]).test(f)));
