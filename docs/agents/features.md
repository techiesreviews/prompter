# Feature list

Prompter features a user can notice, in plain words: how to try them and what good looks like. `kit ux` reads
this file: it picks the entries whose Files a change touches and has a reviewer judge them against the kit's house
style. Only what is built is listed; this list started with TOOLS-555, and a feature joins when a card that changes it lands.

An entry with a Steps file (`test/ux/`) is tried by `kit shots`, which takes the pictures `kit ux` judges. For the
others, screenshots come from the browser suite its Spec names.

Each entry:

```
### F-<area>-<nn> <feature name>
- Try: <steps a user takes, in plain words>
- Good: <what a user should see and feel>
- Files: <globs of the source files that make it>
- Phone: yes | no
- Spec: <path of the browser spec that pins it, or "none">
- Steps: <path of the scripted try, or "none yet (<why>)">
```

## Recording

### F-rec-01 CamFrame button in the control bar
- Try: Open the page on a computer; turn the CamFrame link on with the bar's CamFrame button while CamFrame is not running; hover or Tab to the button; move onto the tip's link (or Tab to it) and use it; then click the button itself.
- Good: The button's dot turns orange once CamFrame is not found; its tooltip, centred right above the button, says only "Download CamFrame", as a link, with no other words. The tip stays open while the pointer moves onto the link, and Tab reaches it; Esc, a click elsewhere or another popover closes it, and it does not show while a popover is open (it shows once that popover closes, if the pointer or focus is still on the button). While it shows, the Producer's cue box keeps its keys (Page Down and Up move between cues; the first Esc closes only the tip). It closes by itself once CamFrame is found. On a touch screen (no hover) the first tap on the button shows the tip and changes nothing; a tap with the tip open is the switch. The link opens the newest CamFrame for this computer in a new tab (or CamFrame's release page when the computer cannot be told) and the CamFrame link stays on, so it connects by itself once CamFrame runs. A click on the button itself downloads nothing: it turns the CamFrame link off, as it does while connected. No toast or note pops up.
- Files: `src/app.js`, `src/camframe.mjs`, `src/camframe-download.mjs`, `src/camframe-latest.mjs`, `src/page.html`
- Phone: no
- Spec: `test/browser/page.mjs`
- Steps: none yet (not written)

### F-rec-02 Star a take: the OBS add-on puts 0- on its files
- Try: Add the OBS add-on once (OBS > Tools > Scripts > +, the file `obs/techies-prompter-favourite.lua`). Turn the OBS link on, open the Files popover from the saves line and pick "0- in front" under "Best take's files". Record two takes of a scene and star one with the star button (or in the Files popover); press Stop. Then star the other take. Close OBS, star the first take again, and open OBS.
- Good: A few seconds after Stop, the starred take's files in the recordings folder start with `0-`; starring another take moves the `0-` to it. best-takes.md in the project's folder lists each scene's starred take. A star given while OBS was closed reaches it once the link is back. The choice shows where takes save. An OBS add-on link appears only when OBS reports it is missing. No Allow folder or Pick folder button, nothing pops up, and the star looks as before. With "Plain name", nothing is sent and no file is renamed.
- Files: `src/app.js`, `src/obs.mjs`, `src/page.html`, `src/settings.mjs`, `obs/techies-prompter-favourite.lua`
- Phone: yes
- Spec: `test/browser/best-mark.mjs`
- Steps: `test/ux/rec-02.steps.mjs`

### F-rec-03 The script stays during a take
- Try: Turn the OBS link on, open a script and start a take. While OBS records, choose another video in Studio, open a script file, or let your agent show a script. Stop the take. Then record again, and paste a script during that take. Last, turn OBS off during a take, turn it on again and stop the recording in OBS; open the Files popover.
- Good: Nothing changes on the prompter during the take. The newest file, or video picked in Prompter, opens by itself once OBS has stopped. A switch in Studio itself opens then too, but never instead of a file you opened; the agent hears that it can try again after the take. A script you paste yourself opens at once. After OBS was off, the take says "OBS still writing…" only until OBS is back and has stopped; then it can get its star. No pop-up or note covers the script.
- Files: `src/app.js`, `src/open-script.mjs`, `src/obs.mjs`
- Phone: no
- Spec: `test/browser/take-script.mjs`
- Steps: none yet (not written)

## Control bar

### F-bar-01 Tips and popovers next to their button
- Try: Open the page on a computer; hover or Tab to each control bar button, at the bar's left and right ends too; open Open, Look, Main screen and Follow my voice; open the OBS dot and the saves line under the record light; make the window narrow or short and try again; on a phone, upright and held sideways, open the same popovers.
- Good: Each tip shows right above its own button and each popover opens right above (or, for the OBS and Files popovers, right below) the button that opened it, never cut off at a window edge: near an edge it slides inwards, and with no room above it opens below. The Main screen popover has no Show pages button: it opens the main screen and, once open, says Main screen and Connected, with the small Close next to it when the helper is not linked. Browsers without anchor positioning still place every popover by its button.
- Files: `src/page.html`, `src/app.js`
- Phone: yes
- Spec: `test/browser/page.mjs`
- Steps: none yet (not written)

### F-bar-02 Quiet reading controls
- Try: Open Paste a script and the demo. Hover the section, clock and playback buttons. Reach a link without a main screen, then open the main screen.
- Good: The picker says "No video selected" until a video is chosen. The start screen keeps its privacy line. Paste shows the CamFrame state. Link buttons show the page name and the host on hover. Number keys and Space work without reminders. A missed link leaves the script clear. The waiting window shows Main screen and any pending permission or connection problem.
- Files: `src/page.html`, `src/app.js`, `src/main-screen.mjs`, `src/prompter-suite.mjs`, `helper/waiting.html`, `helper/waiting.js`
- Phone: yes
- Spec: `test/browser/page.mjs`
- Steps: `test/ux/bar-02.steps.mjs`

## Reading

### F-read-03 The screen stays on while you read
- Try: On a phone or tablet whose screen switches off after a short time, open a script and leave it alone for longer than that time. Then go back to the start screen and wait again.
- Good: The screen can switch off 20 minutes after the last scroll, key press, click or tap. Auto-scroll counts only while the words move. Follow my voice and recording keep the screen on and give you another 20 minutes when they stop. On the start screen the device uses its own setting. If the device refuses to keep the screen on, the script still works and no message appears.
- Files: `src/stay-awake.mjs`, `src/app.js`
- Phone: yes
- Spec: `test/browser/hand-scroll.mjs`
- Steps: none yet (not written)

### F-read-02 Say “again” to retake a sentence
- Try: Open the demo, go to INTRO and turn on Follow my voice. Read “I keep missing this line.” Pause for a second and say “again” on its own. Read on through “Every time I start again, those words trip me up.” Open the folder menu and choose Download retakes.
- Good: The first sentence comes back ready to read. The second sentence reads straight through. One mark downloads with the first line and the time. No pop-up covers the script.
- Files: `src/follow.mjs`, `src/app.js`, `src/page.html`, `src/settings.mjs`, `src/core.mjs`
- Phone: yes
- Spec: `test/browser/own-words.mjs`
- Steps: none yet (not written)

### F-read-01 The yellow question stays in the script
- Try: Open a script with `[Your words: Why did I switch?]` between two spoken lines. Turn Follow my voice on, read up to it, talk freely, then say the first three words of the next line. Do it again and go on with Space, arrow down or a tap. Try it with auto-scroll on, with two such reminders in a row, with one as the last line, and with Text only.
- Good: The question stays in the script in larger yellow type, with space before the next line and no label. Older QL lines show as plain text in place. The script waits there, whatever is said, and goes on at the next line once its first three words are heard; heard words dim. With auto-scroll, or after the last line, only a key or a tap goes on. Reading by hand with both off, the reminder stays in the script as a large line and never takes over the screen.
- Files: `src/own-words.mjs`, `src/follow.mjs`, `src/app.js`, `src/page.html`
- Phone: yes
- Spec: `test/browser/own-words.mjs`
- Steps: none yet (not written)

## Editing

### F-edit-01 Missing closing quote in a spotlight
- Try: In Paste a script, enter `### DEMO` and then `[Spotlight: "Pricing. Face full.]` on the next line. Add a closing quote after Pricing.
- Good: A warning below the script names line 2 and asks for the closing quote. It disappears when you add the quote. You can still open the script and use the camera cue either way.
- Files: `src/core.mjs`, `src/app.js`, `src/page.html`
- Phone: yes
- Spec: `test/browser/page.mjs`
- Steps: none yet (not written)

## Start screen

### F-start-02 Try the demo
- Try: Choose Try the demo. Read section 1, then choose Try a missing quote beside the spotlight in section 2. Type a double quote and choose Done.
- Good: Each numbered section leads into a yellow question, then gives you a line to come back to. The next transition leads into the following section. Section 2 shows "Eye contact" in quotes. The practice copy opens with a warning that names the line. Typing the quote at the cursor clears it. Done returns to the original demo and leaves any draft in Paste a script alone.
- Files: `src/core.mjs`, `src/app.js`, `src/page.html`
- Phone: yes
- Spec: `test/browser/page.mjs`
- Steps: none yet (not written)

### F-start-01 The test version says Preview
- Try: Open https://preview-prompter.techies.tools and look at the last line of the start screen; open the demo. Then open https://prompter.techies.tools.
- Good: On the test address the start screen's small grey last line says Preview and seven characters of the version, in the same style as the lines above it. It is gone once a script is open, so it is never in the script, over the camera picture or in a recording. The live site shows no such line.
- Files: `scripts/build.mjs`, `src/page.html`
- Phone: yes
- Spec: `test/browser/preview-label.mjs`
- Steps: none yet (not written)

## Studio

### F-studio-01 Choose a video
- Try: The Studio browser test makes the helper refuse a choice, then lets the next attempt succeed. It also restarts the helper with another video active and saves its script.
- Good: Only the open menu shows the refusal. The picker returns to the saved video. The reader keeps a file you opened yourself, whatever Studio does, until you open or pick something else in Prompter. Otherwise it follows the saved Studio script. Picking a video whose script is missing or has no sections changes nothing on screen, and corrections of the script on screen still show. After Back the start screen stays until you open or pick something, or switch videos in Studio. After a restart it follows the active video's latest script. On a phone, also on its side, the whole menu stays on the screen and scrolls when it is too tall.
- Files: `src/prompter-suite.mjs`, `src/open-script.mjs`
- Phone: yes
- Spec: `test/browser/studio.mjs`
- Steps: `test/ux/studio-01.steps.mjs`
