import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { changedSince, REACHES, suitesFor } from "../scripts/agents/specs-affected.mjs";

// `kit specs --affected` (run by kit pr) runs the browser suites a change can reach.
const suites = readdirSync(new URL("browser/", import.meta.url)).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4));
const reached = (file) => suitesFor(suites, [file]).toSorted();

test("each change runs the browser suites it can reach, and docs run none", () => {
  assert.deepEqual(reached("src/ui/range-field.css"), ["page", "range-field"], "the slider is on the page too");
  assert.deepEqual(reached("src/page.html"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "reading-wrap", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("src/app.js"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "reading-wrap", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("src/core.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "reading-wrap", "record-light", "studio", "take-script"], "take names come from the section titles core reads");
  assert.deepEqual(reached("src/settings.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "reading-wrap", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("src/reading-line.mjs"), ["hand-scroll", "helper", "own-words", "page", "paragraphs", "record-light", "studio"], "the record light shows the scene at the reading line");
  for (const file of ["src/next-up.mjs", "src/suggestions.mjs", "src/wire.mjs", "src/relay-link.mjs", "src/worker.mjs", "src/mcp.mjs", "src/relay.mjs"]) {
    assert.ok(reached(file).includes("record-light"), `${file}: the record light suite checks Text only's card and the Producer's cue beside the light`);
  }
  assert.deepEqual(reached("src/obs.mjs"), ["best-mark", "own-words", "page", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("test/obs-standin.mjs"), ["best-mark", "own-words", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("test/browser/record-light.mjs"), ["record-light"]);
  assert.deepEqual(reached("test/browser/best-mark.mjs"), ["best-mark"]);
  assert.deepEqual(reached("test/browser/preview-label.mjs"), ["preview-label"]);
  assert.deepEqual(reached("src/open-script.mjs"), ["helper", "own-words", "page", "studio", "take-script"], "the spotlight's state lives in the open script");
  assert.deepEqual(reached("src/snap.mjs"), ["hand-scroll", "own-words", "page", "paragraphs", "record-light", "studio"], "snap to the line moves the page for every scroll by hand, and the record light's rail keeps its own wheel");
  assert.deepEqual(reached("fonts/inter-latin.woff2"), ["hand-scroll", "own-words", "page", "paragraphs", "reading-wrap", "record-light"]);
  assert.deepEqual(reached("scripts/build.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "reading-wrap", "record-light", "studio", "take-script"]);
  assert.deepEqual(reached("wrangler.jsonc"), ["page", "record-light"], "the record light suite runs the Worker for the cue box");
  assert.deepEqual(reached("test/browser/page.mjs"), ["hand-scroll", "own-words", "page", "record-light"], "the record light and hand scroll suites take their speech stand-in from the page suite");
  for (const file of ["src/speech.mjs", "src/follow.mjs"]) assert.ok(reached(file).includes("record-light"), `${file}: the record light suite checks R while Follow my voice is on`);
  for (const file of ["src/speech.mjs", "src/follow.mjs"]) assert.ok(reached(file).includes("hand-scroll"), `${file}: the hand scroll suite checks Follow my voice after a scroll by hand`);
  for (const file of ["src/speech.mjs", "src/follow.mjs"]) assert.ok(reached(file).includes("own-words"), `${file}: the own words suite checks that Follow my voice stops there`);
  for (const file of ["src/suggestions.mjs", "src/wire.mjs", "src/relay-link.mjs"]) assert.ok(reached(file).includes("own-words"), `${file}: the own words suite opens the Producer's cue over a reminder`);
  assert.deepEqual(reached("src/own-words.mjs"), ["hand-scroll", "own-words", "page", "record-light", "studio"], "every speech result goes through it");
  assert.deepEqual(reached("src/stay-awake.mjs"), ["hand-scroll", "page"], "the hand scroll suite checks that the screen stays on while a script is read");
  assert.deepEqual(reached("test/browser/own-words.mjs"), ["own-words"]);
  assert.deepEqual(reached("test/browser/hand-scroll.mjs"), ["hand-scroll"]);
  assert.deepEqual(reached("test/browser/helper.mjs"), ["helper"]);
  assert.deepEqual(reached("helper/screen.js"), ["helper", "page"], "the page suite downloads the helper's zip");
  for (const file of ["src/spot.mjs", "src/open-script.mjs"]) assert.ok(reached(file).includes("helper"), `${file}: the helper suite lights a spotlight on the main screen`);
  for (const file of ["src/helper.mjs", "src/main-screen.mjs", "src/next-up.mjs"]) assert.ok(reached(file).includes("helper"), `${file}: the helper suite switches tabs and checks Text only's Missed`);
  assert.deepEqual(reached("test/browser/paragraphs.mjs"), ["paragraphs"]);
  assert.deepEqual(reached("test/browser/range-field.mjs"), ["range-field"]);
  assert.deepEqual(reached("test/browser/reading-wrap.mjs"), ["reading-wrap"]);
  assert.deepEqual(reached("test/browser/studio.mjs"), ["studio"]);
  assert.deepEqual(reached("test/browser/take-script.mjs"), ["take-script"]);
  assert.deepEqual(reached("scripts/agents/prompter-kit.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "range-field", "reading-wrap", "record-light", "studio", "take-script"], "the runner reaches every suite");
  assert.deepEqual(reached("test/specs-ports.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "range-field", "reading-wrap", "record-light", "studio", "take-script"], "the stand-ins' ports reach every suite");
  assert.deepEqual(reached("test/suite-kit.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "range-field", "reading-wrap", "record-light", "studio", "take-script"], "the suites' shared helpers reach every suite");
  assert.deepEqual(reached("scripts/agents/specs-affected.mjs"), ["best-mark", "hand-scroll", "helper", "own-words", "page", "paragraphs", "preview-label", "range-field", "reading-wrap", "record-light", "studio", "take-script"]);
  for (const doc of ["src/ui/README.md", "docs/agents/kitchen-extras.md", "README.md"]) assert.deepEqual(reached(doc), [], doc);
  assert.deepEqual(suitesFor(["new-suite"], ["src/app.js"]), ["new-suite"], "a suite not named is reached by src/");
});

test("every browser suite has its own line", () => {
  for (const name of suites) assert.ok(name in REACHES, `${name}.mjs: add it to REACHES in scripts/agents/specs-affected.mjs`);
});

test("changes not yet committed count: staged, unstaged and new files, but not ignored ones", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "prompter-affected-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repo, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  for (const file of [".gitignore", "base.txt", "staged.txt", "edited.txt"]) writeFileSync(join(repo, file), file === ".gitignore" ? "ignored.txt\n" : "1\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("switch", "-q", "-c", "work");
  writeFileSync(join(repo, "committed.txt"), "1\n");
  git("add", "committed.txt");
  git("commit", "-q", "-m", "work");
  writeFileSync(join(repo, "staged.txt"), "2\n");
  git("add", "staged.txt");
  writeFileSync(join(repo, "edited.txt"), "2\n");
  writeFileSync(join(repo, "new.txt"), "1\n");
  writeFileSync(join(repo, "ignored.txt"), "1\n");
  assert.deepEqual(changedSince("main", repo).toSorted(), ["committed.txt", "edited.txt", "new.txt", "staged.txt"]);
});

test("kit specs --affected compares with origin/<branches.land> by default, origin/main without one", (t) => {
  const root = new URL("..", import.meta.url);
  const kit = fileURLToPath(new URL("scripts/agents/prompter-kit.mjs", root));
  const help = execFileSync(process.execPath, [kit, "specs", "--help"], { encoding: "utf8" });
  const { branches } = JSON.parse(readFileSync(new URL("scripts/agents/kit.json", root), "utf8"));
  assert.ok(help.includes(`default origin/${branches.land},`), help);
  for (const [land, base] of [["dev", "origin/dev"], [undefined, "origin/main"]]) {
    const repo = mkdtempSync(join(tmpdir(), "prompter-specs-base-"));
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repo, stdio: "ignore" });
    mkdirSync(join(repo, "scripts/agents"), { recursive: true });
    mkdirSync(join(repo, "test/browser"), { recursive: true });
    copyFileSync(fileURLToPath(new URL("scripts/agents/specs-affected.mjs", root)), join(repo, "scripts/agents/specs-affected.mjs"));
    writeFileSync(join(repo, "scripts/agents/kit.json"), JSON.stringify(land ? { branches: { land } } : {}));
    writeFileSync(join(repo, "test/browser/page.mjs"), "\n");
    writeFileSync(join(repo, ".gitignore"), ".scratch/\n");
    git("init", "-q", "-b", "work");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    git("update-ref", `refs/remotes/${base}`, "HEAD");
    writeFileSync(join(repo, "notes.md"), "docs only\n");
    const out = execFileSync(process.execPath, [kit, "specs", "--affected"], { encoding: "utf8", env: { ...process.env, KIT_ROOT: repo } });
    assert.ok(out.includes(`affected since ${base}: no browser suite`), out);
  }
});
