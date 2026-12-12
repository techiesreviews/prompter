# Kitchen extras: prompter

`scripts/agents/kit rulebook` prints the shared rulebook, then this file. Where they differ, this
file wins.

## Branches, checks and the shared file

- **Landing branch `dev`, release branch `main`** (`branches` in `scripts/agents/kit.json`). Every
  change lands on `dev` through `scripts/agents/kit pr`; `main` only takes `dev`, through
  `scripts/agents/kit pr --release --base main`. The live site is built from `main`. The preview,
  https://preview.prompter.techies.tools, is its own Worker (`techies-prompter-preview`, `env.preview`
  in `wrangler.jsonc`); `npm run deploy:preview` puts the working folder's build there and never
  touches the live Worker.
- **Checks:** `kit unit` (all of `test/*.test.mjs`, about 2 s; `--affected` for a quick pass) on
  every change. The tests build the page themselves.
- **Own check commands** (`scripts/agents/project.d/`):
  - `kit specs [suite]`, the browser checks, for any change to the page, the Worker's pages or
    `src/ui/`; `kit pr` runs the suites a change reaches (`--affected`). Each file in
    `test/browser/` is one suite: `page.mjs` is the whole page (about 30 s, local `wrangler dev`),
    `range-field.mjs` the shared slider on its own (about 2 s, no server), and `reading-wrap.mjs`
    long unbroken script text and section titles (a few seconds, local server), `paragraphs.mjs`
    the Lines and Paragraphs layouts, `own-words.mjs` the `[Your words: …]` reminder,
    `hand-scroll.mjs` Follow my voice after a scroll by hand
    (wheel, keys, scrollbar, a clicker), and `record-light.mjs` the OBS link and record light
    against a stand-in OBS (`test/obs-standin.mjs`, with and without a made-up password; never a
    real OBS), and `best-mark.mjs` the best take's 0- mark against the stand-in OBS and a folder in
    the browser's own private storage (a stand-in folder picker; never a real disk), and
    `helper.mjs` the browser helper (`helper/`) loaded into Chromium: tabs on the main screen and
    Missed when a switch fails (about 20 s, local server). Run the small
    suite while working and the whole set before landing. What a suite checks lives in its file,
    not here.
    Screenshots and close-ups (`*-close-up-*`, `range-field-*`) land in the evidence folder; open the
    close-ups first, they are a fraction of a full page.
  - `kit size` when the page or the Worker grows: bytes of the built page and the Worker sources.
- **Shared file:** none.
- **Docs the shared rulebook names:** no runner guide, issue tracker guide, UX rulebook or
  routines yet. Design rules: `AGENTS.md` and the kit's house style. The shared slider:
  `src/ui/README.md`.

## Visible changes

- **Feature list:** none. **Screenshots:** `kit specs` (the page suite at desktop 1366×900 and mobile
  390×844; the range-field suite's close-ups smaller).
- Colours: `test/contrast.test.mjs` checks every text colour of the page and of each shared
  component in `src/ui/`; a component's new colour fails until it is listed there (`UI_COLOURS`).

## After a merge

- None by default. A test build for Lex goes to the preview (`npm run deploy:preview`, from the
  branch or `dev`), then a check that it loads:
  `curl -s https://preview.prompter.techies.tools/ | grep -c <a string the change added>`.

## Microphone, voice and CamFrame tests

- Run them on https://preview.prompter.techies.tools or on `http://localhost` (`npx --no-install
  --package wrangler wrangler dev`, or the server `kit specs` starts), never on a `file://` copy: a
  file page asks for the microphone again after every restart and has no relay, while localhost
  and the preview are secure contexts whose permission sticks. CamFrame accepts the live site,
  the preview and localhost (`originAllowed` in CamFrame's `src/prompter-link.js`).

## Release

- **Lex lets the lead ship a finished feature without asking (2026-10-28):** after the checks and
  the review pass, land it on `dev`, then from a clean checkout of the new `origin/dev` release it
  to `main` (`scripts/agents/kit pr --release --base main` opens the pull request but does not merge it),
  merge that pull request once CI passes, then from a clean checkout of the new `origin/main`:
  `scripts/agents/kit release-check && node scripts/build.mjs && npx --no-install --package
  wrangler wrangler deploy`, and send Lex the live link. It deploys only the `techies-prompter`
  Worker on `prompter.techies.tools`; never touch other Workers (for example `lex-prompter`),
  routes or domains.
- First-hour check: `curl -s https://prompter.techies.tools/ | grep -c <a string the change added>`.

## Reviews

- Claude Opus stays the main reviewer (`kit review`, and `kit pr`'s review), then the kit's second look.
  Since 2026-11-09 (Lex) GPT, through Codex, may take the second look or a review asked on purpose
  (`kit review --second gpt`). The second look's models and their order are in `second-look.json` in
  the kit's own folder (`scripts/agents/kit --home` prints it).

## Other

- **Tooling stays outside the repo:** Playwright from `"playwright"` in `scripts/agents/kit.json`
  (or `KIT_PLAYWRIGHT_MODULE`), with Chromium installed for it; Wrangler already cached
  (`npx --no-install --package wrangler`). Nothing is installed here. `mainRoot` and `playwright` in
  `scripts/agents/kit.json` are Lex's folders; on another computer set `KIT_MAIN_ROOT` and
  `KIT_PLAYWRIGHT_MODULE` instead of editing them.
- `.scratch/`, `dist/` and `.wrangler/` are git-ignored; only `dist/` is uploaded.
