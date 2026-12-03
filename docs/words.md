# Words for the Prompter

What things are called in the Prompter (https://prompter.techies.tools). Taken from its screens, its code and Lex's scripts playbook, 2026-12-02 (TOOLS-516). Add a word here when a step brings in a new thing a person sees; Lex's choice of a word stands until he changes it.

Each line reads: **the word on screen or in speech** — what it means. *Not:* words to avoid for it. `code:` what the code calls it, where that differs or helps.

## The script

**script** — the whole text the person reads. *Not:* document, file, content. `code:` `md`, the script text.

**title** — the `# Title` line above the first section; it names the video. `code:` `scriptTitle`.

**section** — one `### **TITLE · mm:ss**` part of the script, with its start time. It is also what Previous section and Next section jump between. *Not:* chapter, block, slide. `code:` section (`title`, `time`, `line`).

**PREP** — the first section: preparation, read before the show. It needs no number or time. `code:` `prepThenIntro` in the presets.

**INTRO** — the opening section after PREP. It needs no number and is scene 00 when recording.

**line** — one short spoken line of the script. Lex calls the short lines he says out loud *cues* (see the next entry). `code:` `say`.

**cue (Lex's word)** — a short speaking line, about five words, that reminds Lex what to say. *Not:* bullet, prompt, note. `code:` `say` lines; the `lex` preset limits them to `maxWords` 5. Careful: in the code and on screen, "cue" also means a camera cue or a Producer cue (below). Say which one.

**main question** — the `QL:` line that opens a section in the `lex` preset. The `lex` preset requires it; Lex's newer cue drafts use the `default` preset, where it is optional, and leave it out (playbook entry of 2026-11-03). *Not:* title, hook. `code:` `ql`, `requireQL`.

**transition** — two lines at a section's end: `Next: …` then `Now: …`. `code:` `next` and `now`.

**point** — a list line that starts with `-` or `*`; shown with an orange dot. *Not:* bullet in screens and messages to Lex. `code:` `bullet`.

**reminder** — a line in square brackets, `[like this]`, that is for Lex and is not said aloud: small and muted on screen. Open for Lex: whether this is called *reminder* or *note*. The screens, docs and Lex's playbook say reminder; the code says `note`. Keep both as they are until he picks. `code:` `note`.

**camera cue** — a reminder that starts with Face and moves CamFrame's camera: `[Face full]`, `[Face small, bottom right]` or `[Face: Scene name]`. *Not:* camera direction, face note. `code:` `faceCue`, `FACE_SPOTS`.

**link** — a page the script opens on the main screen. Three placements: a **top link**, a `- Label: url` line near the section's start (the first opens when the section starts, the others on keys 1 to 9); a **link line**, the same line placed among the spoken lines (opens when the reader reaches it); and a **link in a line**, `[words](https://…)` inside a spoken line (opens at that line). *Not:* URL, hyperlink. `code:` `link` (all three), `inline` (both kinds that sit among the spoken lines), `inText` and `spans` (only a link in a line).

**gap** — a blank line; it starts a new paragraph. `---` is only a divider and is skipped. `code:` `gap`, `skip`.

**preset** — a named set of rules the checker applies. **lex**: five words a line, a main question per section, strict order. **default**: ten words a line, looser. `code:` `PRESETS`, `maxWords`.

**checker** — the check of a script against its preset. `code:` `check`, MCP tool `check_script`.

**demo** — the built-in example script, "Try the demo". `code:` `DEMO_SCRIPT`. The agent reads a shorter example, `EXAMPLE_SCRIPT`, in `get_format`.

## Screens and controls

**start screen** — what the plain address shows: "Your teleprompter", with Continue, Open a script file, Paste a script, Wait for MCP and Try the demo. It never opens a script by itself. `code:` `.empty`.

**Continue** — reopens the last script on this device, with the date it was saved when known.

**script column** — the centred column of words. `code:` `.script`.

**reading line** — the line across the screen where the words are read; it can be dragged to camera height. Text above it fades because it is already read. *Not:* cursor, marker, focus line. `code:` `.reading-line`, `--read-veil`.

**control bar** — the floating bar at the bottom: Open, previous, play, next, clock, Settings. *Not:* toolbar, dock. `code:` `.dock` ("Prompter controls").

**auto-scroll** — the script moving by itself at the chosen speed; the play button, or Space. *Not:* play mode.

**snap to the line** — how scrolling by hand moves: a wheel click, an arrow key or a small swipe glides one line onto the reading line; a flick moves several lines and lands on one; a touch or the scrollbar settles onto the nearest line when it stops. *Not:* snap mode, step scroll. `code:` `snapScroller` (src/snap.mjs).

**show clock** — the timer in the control bar. *Not:* stopwatch. `code:` `clock`.

**Settings** — the popover for text size, scroll speed, width, line height, paragraph spacing, layout, show, and the four big buttons.

**width** — how wide the script column is, 20 to 100 % of the window, with steps **Narrow**, **Medium** and **Full**.

**layout** — **Lines** (a row ends only at a comma, full stop or other closing mark) or **Paragraphs** (lines flow on as one block). `code:` `layout`.

**Show** — **Everything**, or **Text only**, where reminders, camera cues and links are hidden and only the words to say are drawn. In Text only the strip below appears.

**What happens next** — the quiet strip, only in Text only, listing what happens next, each row with a kind word: **Camera**, **Page** or **You** (a reminder for the reader's own hands); a failed one says **Missed** with an **Open** button. `code:` `next-up`, `SWITCH_KINDS`.

**Open** — the control bar's menu for opening a script (a file, a paste, the share link) and the agent block.

**Paste a script** — the dialog where a script is pasted, with the **Camera cues** list to insert one. `code:` `.paste-dialog`.

**pre-open** — on Connect main screen, every page the script uses opens once on the main screen by itself before the take, then the main screen goes back to the reading line's page. A link picked by hand meanwhile stops it (the main screen keeps that link; the next Connect starts it again and ends on the reading line's page). Nothing pre-opens while OBS records. No dialog; the status line reads the progress. *Not:* Before recording (the old dialog; its list is on the Producer now). `code:` `connectAndPreopen`, `pagesToOpen`.

## Following and the main screen

**Follow my voice** — the reader's voice moves the script, line by line, using the browser's speech recognition. Opt-in. *Not:* voice control, speech mode, auto-follow. `code:` `follow`, `speechKeeper`.

**line being read** — with Follow my voice on, the line the reader is saying now, pure white. `code:` `--text-now`.

**main screen** — the second window or screen that shows the script's links to the viewers. *Not:* second screen, presentation window, secondary display. `code:` `main-screen`.

**Connect main screen** — opens it. **Reconnect** and **Open a new main screen** do the same after it was closed or cut off. **Main screen cut off** is the state when a page cuts the window off from the Prompter.

**helper** — the small Chrome and Edge extension that makes the main screen a window with one tab per page. `code:` `helper/`, `src/helper.mjs`.

## The agent and the Producer

**agent** — the person's own AI that talks to the Prompter through MCP. *Not:* bot, assistant, model. `code:` `agent`.

**MCP** — the connection by which the agent reaches the Prompter. Buttons: **Wait for MCP**, **Copy MCP**, **Disconnect MCP**. The server's title is "Prompter" (`code:` name `techies-prompter`). `code:` `/mcp`, `src/mcp.mjs`.

**agent tools** — `get_format`, `check_script`, `make_prompter_link`, `show_script`, `get_open_script`, `push_suggestions`, `clear_suggestions`, and the prompt `write_prompter_script`. Names stay as written.

**live relay** — the temporary link that carries a script from the agent to the open tab, in memory only. *Not:* sync, upload, cloud. `code:` `relay`.

**Producer** — Lex's own app (a separate page) that sends cues to the Prompter through the agent. `code:` `PRODUCER_ORIGINS`.

**Producer cue** — a short suggestion from the Producer: ? Question, ★ Talking point, @ Audience, ↩ Steer back; a next item shows as a question. Shown as a small **pill** at the reading line, opened in the **cue box** with **Use** and **Skip**. Not the same as a camera cue or Lex's speaking cues. `code:` `suggestions`, `SUGGESTION_KINDS` (`question`, `next`, `steer`, `point`, `audience`).

## Recording

**CamFrame link** — the connection to CamFrame on the person's computer; it moves the camera for camera cues. `code:` `camframe`.

**camera layout** — one of the two CamFrame Scenes the Prompter can make: "Live small corner" and "Live right large". `code:` `LAYOUT_SMALL`, `LAYOUT_LARGE`.

**OBS link** — the connection to OBS on the person's computer, to start and stop recording. `code:` `obs`.

**record light** — the small light at the top centre showing the scene and take ("S2 · T1") and whether OBS records. R, Enter or a click starts and stops a take. *Not:* record button. `code:` `.rec`.

**scene** — one section as a recording folder (INTRO is scene 00). Not the same as a CamFrame Scene. `code:` scene, `folderKey`.

**take** — one recording of a scene; numbered per project and scene. *Not:* attempt, clip, recording (for a single take). `code:` take, the take book `takes`.

**take book** — the list kept on the device of which takes were recorded and which is starred. `code:` `STORED.takes`.

**favourite** — the starred take of a scene, shown as ★ (gold). *Not:* best, pick, keeper in screens. `code:` `star`, `folderBest`.

**0- mark** — the option "Best take's files: 0- in front" that puts `0-` in front of the favourite take's file names so it sorts first. `code:` `BEST_MARK`.

**project folder** — the folder a script's takes go into, named after its title, its file name, or its first part. `code:` `videoName`, `recordingName`, `projectOf`.

**scene rail** — the thin strip on the left edge with a dot per take. **Scenes page** — the dialog listing every scene with its takes. `code:` `.rec-rail`, `.scenes-page`.

## Words to avoid everywhere

- "back end" for WordPress: say **WordPress Dashboard** (Lex, 2026-10-30).
- "cue" with no hint of which: say speaking cue, camera cue or Producer cue.
- "note" on screen for a reminder, until Lex decides.
- "second screen" or "presentation" for the main screen.
- "sync", "cloud" or "upload" for the script: it stays on the device or travels only through the agent's live relay.
