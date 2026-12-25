# Code names for the Prompter's words

The words themselves, and what they mean, are in [GLOSSARY.md](../GLOSSARY.md). This list gives what the code calls each one, where that differs or helps. In code, keep these names; for something new, name it with the glossary's word.

| Word | Code name |
| --- | --- |
| script | `md`, the script text |
| title | `scriptTitle` |
| section | section (`title`, `time`, `line`) |
| PREP | `prepThenIntro` in the presets |
| line, cue (Lex's word) | `say`; the `lex` preset limits it to `maxWords` 5 |
| legacy question (silent) | `ql` |
| transition | `next` and `now` |
| point | `bullet` |
| reminder | `note` (the word is still open for Lex) |
| question | `own`, `own-words`, `data-own-words` |
| camera cue | `faceCue`, `FACE_SPOTS` |
| spotlight | `spotCue`, `spotRest`, `activeSpot`, `techiesSpot` |
| link | `link` (all three); `inline` (both kinds among the spoken lines); `inText` and `spans` (only a link in a line) |
| gap | `gap`; a divider is `skip` |
| preset | `PRESETS`, `maxWords` |
| checker | `check`; MCP tool `check_script` |
| demo | `DEMO_SCRIPT`; the agent reads `EXAMPLE_SCRIPT` in `get_format` |
| prompter link | the `#s=` fragment; MCP tool `make_prompter_link` |
| start screen | `.empty` |
| script column | `.script` |
| reading line | `.reading-line`; the fade above it is `--read-veil` |
| control bar | `.dock` ("Prompter controls") |
| snap to the line | `snapScroller` (`src/snap.mjs`) |
| screen that stays on | `keepAwake` (`src/stay-awake.mjs`) |
| show clock | `clock` |
| Look | `#look-pop` |
| Main screen popover | `#screen-pop` |
| OBS popover | `#obs-pop` |
| Files popover | `#files-pop`, opened by `#saves-btn` |
| layout | `layout` |
| What happens next | `next-up`, `SWITCH_KINDS` |
| Paste a script | `.paste-dialog` |
| pre-open | `connectAndPreopen`, `pagesToOpen` |
| Follow my voice | `follow`, `speechKeeper` |
| Retake | `retakeHearing`, `retakeLines`, `retakeSentence`, `retake`, `STORED.retakes` |
| line being read | `--text-now` |
| words already said | `--said` |
| main screen | `main-screen` |
| helper | `helper/`, `src/helper.mjs` |
| site question | `spotSites`, `askSites`, `.ask` |
| agent | `agent` |
| MCP | `/mcp`, `src/mcp.mjs`; server name `techies-prompter` |
| live relay | `relay` |
| Producer | `PRODUCER_ORIGINS` |
| Producer cue | `suggestions`, `SUGGESTION_KINDS` (`question`, `next`, `steer`, `point`, `audience`) |
| CamFrame link | `camframe` |
| camera layout | `LAYOUT_SMALL`, `LAYOUT_LARGE` |
| OBS link | `obs` |
| record light | `.rec` |
| scene | scene, `folderKey` |
| take | take; the take book's `takes` |
| take book | `STORED.takes` |
| favourite | `star`, `folderBest`; sent to the add-on by `sendFavourites` and `markFavourite`; dropped while still waiting for OBS by `forgetFavourites` |
| 0- mark | `BEST_MARK` |
| OBS add-on | `obs/techies-prompter-favourite.lua`; profile keys `FAVOURITES`, `BEST_TAKES`, `ADD_ON`; the Files popover's line `.obs-mark-addon` |
| project folder | `videoName`, `recordingName`, `projectOf` |
| scene rail, Scenes page | `.rec-rail`, `.scenes-page` |
