# TOOLS-500 spike: can a small OBS add-on mark the favourite take?

Date: 2026-12-05. Decision record: [ADR 0011](../adr/0011-an-obs-add-on-marks-the-favourite-take.md).

**Answer: yes.** A Lua script of about 200 lines, added once in OBS > Tools > Scripts, can be told which take is the favourite over the link the Prompter already has, and it can put `0-` in front of that take's files once OBS has finished with them. It was tried for real on OBS 32.1.0 (Linux, a throwaway test OBS with its own settings), and it still needs one try on Lex's Windows computer (see "What Lex must try").

What was built:

- The add-on: [obs/techies-prompter-favourite.lua](../../obs/techies-prompter-favourite.lua).
- The Prompter-side call: `markFavourite(name)` on the OBS link, and `favouritesValue`, in [src/obs.mjs](../../src/obs.mjs). Since the TOOLS-500 build, the star button calls it.
- Tests that need no OBS: [test/obs.test.mjs](../../test/obs.test.mjs) for the Prompter call, and [test/obs-addon.test.mjs](../../test/obs-addon.test.mjs), which runs the add-on under LuaJIT against a stand-in for OBS ([test/obs-addon/fake.lua](../../test/obs-addon/fake.lua), 33 cases in [test/obs-addon/cases.lua](../../test/obs-addon/cases.lua)). The checks on GitHub install LuaJIT for them.

## Question 1: how does the Prompter tell the add-on which take is the favourite?

**What works: a setting in OBS's profile.** The Prompter writes it with obs-websocket's `SetProfileParameter`, which it can already send; the add-on reads it every two seconds with `config_get_string(obs_frontend_get_profile_config(), "TechiesPrompter", "Favourites")`.

- The value lists take names, newest first, one per scene folder, joined by `|`, at most 20: `melapress/02-intro/scene-02-intro-take-03|melapress/01-hook/scene-01-hook-take-01`.
- A scene folder with nothing after its slash (`melapress/02-intro/`) means that scene has no favourite any more; the add-on takes the `0-` off its takes.
- `markFavourite` reads the old value first and keeps the other scenes' favourites, so starring in one scene does not undo another.
- OBS saves the profile setting itself, so the favourite is still known after OBS restarts, and it follows the profile (another profile, another list).
- The add-on never needs the OBS websocket password: it is inside OBS and reads OBS's own settings.

**What does not work, and why:**

- **A custom event (`BroadcastCustomEvent`).** obs-websocket sends it only to other websocket clients. A Lua script is not one, so to hear it the script would have to connect to the websocket server itself, which means storing the websocket password in the script's settings.
- **A vendor request (`CallVendorRequest`).** A vendor must be registered from C through obs-websocket's plugin API; Lua scripts cannot register one. It fits the planned C plugin (TOOLS-522), not a script.
- **A hidden setting on a source** (`SetInputSettings` on a source the script owns). It would work, but it needs a source in every scene collection, it shows up in the person's source list, and OBS warns about an unknown source once the script is removed.
- **`SetPersistentData`.** obs-websocket keeps this in its own file, which scripts cannot read.

Lua was chosen over Python because OBS on Windows needs a separate Python install for Python scripts; Lua is built in.

## Question 2: can the add-on rename the recording safely, only after OBS has closed it?

**Yes, with these rules.** The add-on renames a take's files only when all of these hold:

1. OBS is not recording (or has paused) that take. The add-on asks OBS's recording output which file it writes now (`obs_frontend_get_recording_output`, then the output's `path` setting), and holds back the take that file belongs to, split parts included. While OBS records but does not say which file, every favourite waits for Stop.
2. None of the take's files changed size since the last look, two seconds before.
3. With "Automatically remux to mp4" on, each mkv has its mp4 next to it (or three minutes have passed without one).
4. The new name is not already taken. The add-on never replaces a file.

It also never touches anything outside the scene folders the Prompter names, and it takes the mark off the scene's other takes under the same rules.

### Finding: the file name cannot tell which take is recording

The first version held back "the take whose name OBS is using as its file name format". That never fired. The Prompter's `start()` sets OBS's file name format to the take's name and **puts OBS's own format back as soon as the take has started** (`%CCYY-%MM-%DD %hh-%mm-%ss`), so by the time the add-on looks, the format no longer names the take. The size rule (2) hid this for a running take, but not for a paused one:

- Old version, take 05, remux off: paused at 2.4 s and starred. The file read 0 bytes during the pause (OBS had not yet written its buffer out), so the size did not change, and the add-on renamed the open file to `0-scene-02-test-take-05.mkv` at 3.9 s, while OBS was still recording. OBS carried on writing into the renamed file (2,979,882 bytes after Stop). On Linux and macOS renaming an open file works, so nothing broke, but on Windows the rename fails while the file is open (the add-on then logs one warning and tries again), and no other program should see a half-written favourite.
- Fixed version (rule 1, from the recording output), take 06, the same steps: no rename during 12 seconds of pause; `0-` put on at 20.1 s, 3.7 s after Stop. Starring take 06 also took the wrong mark off take 05.

### The cases tried

| Case | What happened on the test OBS (fixed version) |
| --- | --- |
| After Stop, remux on | Takes 01 and 02 recorded; take 01 starred as take 02 stopped. `0-` on take 01's mkv and mp4 3.6 s later. Starring take 02 moved the mark within 0.5 s (both finished). |
| Starred while recording | Take 03 starred as it started: the mark came off take 02 within 0.5 s (finished); take 03 was left alone for the whole take and marked 4.8 s after Stop, after its mp4 appeared (1.3 s after Stop). |
| Paused, remux off | Take 06: not renamed during the pause; marked 3.7 s after Stop. |
| Paused, remux on | Take 07: not renamed during the pause; mp4 there 1.2 s after Stop; mkv and mp4 marked together 3.7 s after Stop. |
| Split recording | Take 04, split asked twice (at 3 s and 6 s): OBS made one extra part, `scene-03-test-take-04 (2).mkv`, because a manual split waits for the next keyframe and the second request folded into the first. Auto remux made an mp4 for each part. All four files got the `0-` together, 4.8 s after Stop. |
| Remux to mp4 | Covered above: the mark waits for the mp4 and goes on both names at once, so the mkv and mp4 never disagree. |

Nothing went to the OBS log from the add-on in any run (no warnings), and `markFavourite` returned true each time.

### Things to know

- **Old takes recorded with remux off, while remux is now on, keep their mark for up to three minutes after another take is starred.** The add-on cannot tell an mkv whose mp4 is still coming from one that will never get one, so it waits its three-minute limit. Seen on the test OBS: take 06 (remux off) kept its `0-` after take 07 (remux on) was starred, until the three minutes ran out, and then lost it. Most people leave remux always on or always off, so this should be rare.
- **The mark is only as fast as the add-on's look:** every two seconds, plus two seconds of "size did not change", so about 2 to 4 seconds after OBS is done.
- **Windows:** a file still open cannot be renamed. Rule 1 should mean the add-on never tries, but if something else holds the file open (a player, a backup tool), the add-on logs one warning and tries again every two seconds.

## How it was tested for real

A throwaway OBS 32.1.0 was unpacked at user level only (no system install, nothing else removed), with its own settings folder, a profile and scene collection called "Spike", and its websocket server on port 4466 with no password, running under a virtual screen (xvfb). The add-on was loaded from this branch. Small scripts drove it with the Prompter's own `obsLink` (start, stop, markFavourite) plus plain websocket requests for pause, split and the remux setting, and listed the record folder every half second. No real OBS settings or passwords were used or read.

## Proof

- Prompter can tell the add-on the favourite: met — `markFavourite` writes the profile setting over the existing link; the add-on read it within one look in every run; no password involved.
- Custom event, vendor request and source setting: not met — each needs the websocket password, C code, or a visible source (reasons above).
- Rename only after OBS closes the file, starred after Stop: met — `0-` on mkv and mp4 3.6 s after the star.
- Rename only after OBS closes the file, starred while recording or paused: met (fixed version) — no rename until Stop; the first version renamed a paused take's open file, which is why rule 1 now reads the recording output.
- Split recording: met — every part, and every part's mp4, marked together after Stop.
- Remux to mp4: met — the mark waits for the mp4 and goes on mkv and mp4 together.
- Tests without OBS: met — 33 add-on cases under LuaJIT and the Prompter-side tests pass (full suite 548/548 at review round 1; the round-2 run is in the PR).
- Windows: not tried — no Windows computer here; see below.

## What Lex must try on LexTop (Windows)

The star button now tells the add-on (TOOLS-500 build). The full try:

1. **Install the add-on.** Download it from <https://github.com/techiesreviews/prompter/blob/dev/obs/techies-prompter-favourite.lua> (the download button, top right of the file). In OBS: Tools > Scripts > `+`, and pick the downloaded file. It should appear with its description, and "Script Log" should show no red text. (The Prompter's Files popover also shows this link and step, but only while OBS says the add-on is not running.)
2. **Turn the mark on.** In the Prompter on LexTop, turn the OBS link on, open the Files popover from the saves line, and pick "0- in front" under "Best take's files". The extra line about the add-on should not be there.
3. **Star a take.** Record two takes of one scene. Star the first take with the star button, then press Stop. About 2 to 4 seconds after Stop, that take's files in the recordings folder should start with `0-` (the mkv, and the mp4 too if OBS remuxes).
4. **Move the star.** Star the second take. The `0-` should leave the first take's files and go on the second take's.
5. **While recording.** Start a third take and star it while it records (also try pausing). Nothing should be renamed until you press Stop.
6. **best-takes.md.** Open the project's folder next to the scene folders: best-takes.md should list each scene's starred take. Only the add-on writes it.
7. **OBS closed.** Close OBS, star another take in the Prompter, then open OBS again. Once the record light says OBS is connected, the `0-` should move to that take.
8. **Plain name.** Pick "Plain name". The line under it says marks already given stay. Starring now renames nothing.

## Open questions for later

Answered by the TOOLS-500 build:

- **The Files popover.** Allow folder and Pick folder are gone (ADR 0011). The add-on writes the time into `TechiesPrompter/AddOn` on every look; the Prompter reads it over the link and shows "Add the OBS add-on to get the 0- mark" with its link only when the time is missing or does not move between two reads three seconds apart.
- **The Plain / 0- choice.** With Plain the Prompter sends nothing, and a line next to the choice says marks already given stay.
- **Starring while OBS is closed or out of reach.** The Prompter keeps the favourites it could not send and sends them once the link is back.
- **best-takes.md.** The add-on writes it from the text the Prompter sends (`TechiesPrompter/BestTakes`: one entry per project, at most five, so two scripts open one after the other each keep their file), only into a project folder its favourites name and that is already there. The browser no longer writes it.
