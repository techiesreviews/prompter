# Kitchen extras: prompter

`scripts/agents/kit rulebook` prints the shared rulebook, then this file. Where they differ, this
file wins.

## Branches, checks and the shared file

- **Landing branch `dev`, release branch `main`** (`branches` in `scripts/agents/kit.json`). Every
  change lands on `dev` through `scripts/agents/kit pr`; `main` only takes `dev`, through
  `scripts/agents/kit pr --release --base main`. The live site changes only by hand, after Lex's go
  (see Release).
- **The test address**, https://preview-prompter.techies.tools, is its own Worker
  (`techies-prompter-preview`, `env.preview` in `wrangler.jsonc`) with its own data. A push to `dev` runs
  the tests and then puts that commit there (`.github/workflows/checks.yml`); when the tests fail, the
  version that was there stays. Its start screen says Preview and the commit. `npm run deploy:preview` puts
  the working folder's build there by hand and never touches the live Worker. The old address,
  https://preview.prompter.techies.tools, shows the same build. Of the two preview addresses,
  only https://preview-prompter.techies.tools can use the browser helper.
- **Checks:** `kit unit` (all of `test/*.test.mjs`, about 2 s; `--affected` for a quick pass) on
  every change. The tests build the page themselves.
- **Own check commands** (`scripts/agents/project.d/`):
  - `kit specs [suite]`, the browser checks, for any change to the page, the Worker's pages or
    `src/ui/`; `kit pr` runs the suites a change reaches (`--affected`). Each file in
    `test/browser/` is one suite: `page.mjs` is the whole page (in parts that run side by side, local `wrangler dev`),
    `range-field.mjs` the shared slider on its own (about 2 s, no server), and `reading-wrap.mjs`
    long unbroken script text and section titles (a few seconds, local server), `paragraphs.mjs`
    the Lines and Paragraphs layouts, `own-words.mjs` the `[Your words: …]` reminder,
    `hand-scroll.mjs` Follow my voice after a scroll by hand
    (wheel, keys, scrollbar, a clicker) and the screen that stays on, and `record-light.mjs` the OBS link and record light
    against a stand-in OBS (`test/obs-standin.mjs`, with and without a made-up password; never a
    real OBS), `studio.mjs` Studio's saves and video switches against a stand-in Studio Helper,
    `take-script.mjs` the scripts that come during a take (a slow file, a link, the agent),
    and `best-mark.mjs` the best take's 0- mark against the stand-in OBS and a folder in the
    browser's own private storage (a stand-in folder picker; never a real disk),
    `preview-label.mjs` the test address's version line on the start screen (about 2 s), and
    `helper.mjs` the browser helper (`helper/`) loaded into Chromium: tabs on the main screen and
    Missed when a switch fails (about 20 s, local server). Run the small
    suite while working and the whole set before landing. What a suite checks lives in its file,
    not here.
    The whole set runs as jobs (a suite, or a part of one: `page.mjs`, `record-light.mjs`,
    `hand-scroll.mjs` and `own-words.mjs` export `parts`) shared by four browsers, one job at a time
    in each. Each browser has its own local server and its own ports for the OBS and CamFrame
    stand-ins: Chromium maps the page's fixed 127.0.0.1:4455 and 127.0.0.1:47833 to them
    (`test/specs-ports.mjs`; a suite that starts a Chromium of its own adds `PORT_ARGS`). A new
    suite or part goes in `SPECS_PORTS` and `SPECS_COST` in `scripts/agents/prompter-kit.mjs`.
    More jobs at once in a browser (`KIT_SPECS_SLOTS`) failed now and then on a busy machine.
    `kit specs --help` names the settings.
    Screenshots and close-ups (`*-close-up-*`, `range-field-*`) land in the evidence folder; open the
    close-ups first, they are a fraction of a full page.
  - `kit shots --steps test/ux/<name>.steps.mjs --out DIR` for one feature's pictures at 390 and 1280 px;
    `kit ux` runs it for each feature with a Steps file.
  - `kit specs` and `kit shots` take this computer's browser lock themselves and wait for another
    project's run. Never wrap them in `flock` on that lock by hand: they would wait for it forever.
  - `kit size` when the page or the Worker grows: bytes of the built page and the Worker sources.
- **Shared file:** none.
- **Docs the shared rulebook names:** no runner guide, issue tracker guide or routines yet.
  Design rules: `AGENTS.md`, the kit's house style and `docs/agents/ux-rulebook.md`. The shared slider:
  `src/ui/README.md`.

## Visible changes

- **Feature list:** `docs/agents/features.md`. **Screenshots:** `kit specs` (the page suite at desktop 1366×900 and mobile
  390×844; the range-field suite's close-ups smaller).
- Colours: `test/contrast.test.mjs` checks every text colour of the page and of each shared
  component in `src/ui/`; a component's new colour fails until it is listed there (`UI_COLOURS`).

## After a merge

- The push to `dev` updates the test address and checks that the new commit answers; look that the
  `preview` job of its `checks` run passed. When it failed on missing Cloudflare secrets, nothing was
  updated: once they are there, re-run the failed job of the newest `dev` run (a run of an older commit
  leaves the test address alone and says so). By hand, from a clean checkout of `origin/dev`:
  `npm run deploy:preview`, then
  `node scripts/check-version.mjs https://preview-prompter.techies.tools "$(git rev-parse HEAD)"`.

## Microphone, voice and CamFrame tests

- Run them on https://preview-prompter.techies.tools or on `http://localhost` (`npx --no-install
  --package wrangler wrangler dev`, or the server `kit specs` starts), never on a `file://` copy: a
  file page asks for the microphone again after every restart and has no relay, while localhost
  and the preview are secure contexts whose permission sticks. CamFrame accepts only the live site
  and localhost (`originAllowed` in CamFrame's `src/prompter-link.js`), so test its link on localhost.

## Release

Nothing goes live without Lex's go, in his own words, for that version (Lex, 2026-12-12). What goes live
is the exact commit Lex tried on the test address.

1. Before asking, read which commit the test address shows; that is the one Lex tries and says go to:
   `curl -s https://preview-prompter.techies.tools/ | grep -o 'data-version="[^"]*"'`.
   A `+` at the end means a build by hand with uncommitted changes: never release that one. When `dev` has
   moved on since Lex tried it, the test address shows the newer commit, so ask Lex to try that one.
2. After Lex's go, from a clean checkout of `origin/dev` at that commit:
   `scripts/agents/kit pr --release --base main`. It opens the pull request and, once its checks pass,
   merges it by itself (`--no-merge` stops before the merge).
   Then make a clean folder at `main`: `git fetch origin && git worktree add --detach .scratch/live
   origin/main`. In that folder `git diff --quiet <commit> HEAD` must succeed: `main` holds the same files
   as the tried commit. If it fails, stop.
3. Write down the version that is live now, for the way back:
   `npx --yes wrangler@4.173.1 deployments status --env ""`.
4. Put it live from `.scratch/live`, as one command, so a changed folder or a newer `main` stops it:
   `scripts/agents/kit release-check && npx --yes wrangler@4.173.1 deploy --env "" --message "<commit>"`.
   It changes only the `techies-prompter` Worker on `prompter.techies.tools`; never touch other Workers
   (for example `lex-prompter`), routes or domains.
5. Check, in the same folder, that the live page is the page just built:
   `curl -s https://prompter.techies.tools/ | cmp - dist/index.html && echo live`. Send Lex the live link
   and remove the folder (`git worktree remove .scratch/live`).

**The way back**, when the new version is wrong: `npx --yes wrangler@4.173.1 rollback <version from step 3>
--env "" --message "<why>"`, then open the site. It takes seconds and needs no build. With `--env preview`
the same command takes the test address back. Cloudflare refuses to go back past a change to `migrations`
in `wrangler.jsonc`; then fix forward instead.

## Reviews

- Claude Opus and Codex take turns: one builds, the other reviews, and they swap on the next job (Lex,
  2026-12-12). The job's brief names both; the builder sets the reviewer with `ASE_REVIEW_MODEL`.

## Other

- **Tooling stays outside the repo:** Playwright from `"playwright"` in `scripts/agents/kit.json`
  (or `KIT_PLAYWRIGHT_MODULE`), with Chromium installed for it; Wrangler already cached
  (`npx --no-install --package wrangler`). Nothing is installed here. `mainRoot` and `playwright` in
  `scripts/agents/kit.json` are Lex's folders; on another computer set `KIT_MAIN_ROOT` and
  `KIT_PLAYWRIGHT_MODULE` instead of editing them.
- `.scratch/`, `dist/` and `.wrangler/` are git-ignored; only `dist/` is uploaded.
