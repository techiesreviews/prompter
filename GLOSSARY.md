# Prompter

The Prompter (https://prompter.techies.tools) is a public teleprompter: a person reads a script on one screen while the pages the script needs show on a main screen, and their own AI agent can write and send scripts to it. These are the words for what a person sees and says; Lex's choice of a word stands until he changes it. What the code calls each thing is in [docs/code-names.md](docs/code-names.md); the decisions behind the Prompter are in [docs/adr/](docs/adr/).

## Language

### The script

**Script**:
The whole text the person reads, from its title to its last line.
_Avoid_: document, file, content

**Title**:
The `# Title` line above the first section; it names the video.

**Section**:
One `### **TITLE · mm:ss**` part of the script, with its start time; Previous section and Next section jump between them.
_Avoid_: chapter, block, slide

**PREP**:
The first section: preparation, read before the show, with no number or time.

**INTRO**:
The opening section after PREP; it has no number and is scene 00 when recording.

**Line**:
One short spoken line of the script.

**Cue (Lex's word)**:
A short speaking line, about five words, that reminds Lex what to say. Always say which cue is meant: a speaking cue, a camera cue or a Producer cue.
_Avoid_: bullet, prompt, note

**Transition**:
The two lines at a section's end, `Next: …` then `Now: …`.

**Point**:
A list line that starts with `-` or `*`, shown with an orange dot.
_Avoid_: bullet (in screens and messages to Lex)

**Reminder**:
A line in square brackets, `[like this]`, meant for the reader and not said aloud; muted on screen, half the text size and never under 18px (TOOLS-552). Still open for Lex: reminder or note (see the open questions at the end).
_Avoid_: note (on screen, until Lex decides)

**Question**:
Write `[Your words: Why did I switch?]` after a short lead-in. Only the question appears, in larger yellow type, even in Text only. Follow my voice and auto-scroll wait while you answer freely. Leave room in the script for a landing line and a bridge to the next section. Say the first three words of the landing line with Follow my voice, press Space, arrow down or Play, or tap the script. With auto-scroll or no next line, use a key or tap. Older `QL:` lines stay in place as plain text and cause no pause.
_Avoid_: own-words cue, talking point

**Camera cue**:
A reminder that starts with Face and moves the CamFrame camera, such as `[Face full]`, `[Face small, bottom right]` or `[Face: Scene name]`.
_Avoid_: camera direction, face note

**Spotlight**:
A reminder that starts with Spotlight: and names words on the section's page, such as `[Spotlight: the pricing table]`. With the helper, the main screen zooms in on those words with room on every side and dims the rest while its lines are read, then goes back. It happens by itself, so Text only's strip does not list it as a **You** row. Its reminder says **Blocked** (the site was said no to) or **Missed** (the words were not on the page, the answer came too late, or the site question was not answered); Text only hides reminders, so there it shows neither, and the spotlight still runs.
_Avoid_: highlight, zoom cue

**Link**:
A page the script opens on the main screen. It comes in three placements: a **top link** (a `- Label: url` line near a section's start), a **link line** (the same line among the spoken lines) and a **link in a line** (`[words](https://…)` inside a spoken line).
_Avoid_: URL, hyperlink

**Gap**:
A blank line, which starts a new paragraph; a `---` line is only a divider and is skipped.

**Preset**:
A named set of rules the checker applies: **lex** (five words a line, strict order) or **default** (ten words a line, looser).

**Checker**:
The check of a script against its preset, which lists errors and warnings.

**Demo**:
The built-in example script behind "Try the demo". In section 2, "Try a missing quote" opens a practice copy with one quote missing. Done returns to the unchanged demo.

**Prompter link**:
An address of the Prompter with a whole script packed inside it, so opening it opens that script and nothing is stored anywhere. Careful: CamFrame also has a setting called "Prompter link" (see the open questions).
_Avoid_: sync link, upload link

### Screens and controls

**Start screen**:
What the plain address shows: "Your teleprompter", with Continue, Open a script file, Paste a script, Wait for MCP and Try the demo. When Studio Helper is connected, the active video’s script opens automatically.

### Open video folder…

Choose a video folder on this device. Prompter looks in `05 Script and notes` or the folder itself for `prompter.md`, then `script.md` if the first file is missing. Browsers that can open folders show this choice at the start and in Open.

### Studio Helper

An optional app on LexTop that shares the active video across Techies apps. Prompter picks up saved changes to `prompter.md` while you’re paused. A change during a take opens when the take ends, as a file or a link opened during a take does. A correction keeps your place and the retake marks, and updates still come through after you reload the page. Opening your own script stops those updates until you choose a video again.

**Continue**:
The start screen button that reopens the last script on this device, with the day it was saved when known.

**Test address**:
https://preview-prompter.techies.tools, where a new version waits for Lex to try it. Its start screen ends with "Preview" and the version; the live site shows neither.
_Avoid_: staging, beta

**Script column**:
The centred column of words.

**Reading line**:
The line across the screen where the words are read; it can be dragged to camera height, and text above it fades because it has been read.
_Avoid_: cursor, marker, focus line

**Control bar**:
The floating bar at the bottom: Open, previous, play, next, clock, Look, Main screen, Follow my voice and CamFrame (not on a phone).
_Avoid_: toolbar, dock

**Auto-scroll**:
The script moving by itself at the chosen speed, started with the play button or Space.
_Avoid_: play mode

**Screen that stays on**:
While you read, Prompter asks the device to keep the screen on. After 20 minutes without a scroll, key press, click or tap, the screen can switch off unless Follow my voice or a recording is running. Auto-scroll counts only while the words move.

**Snap to the line**:
How scrolling by hand settles: each small scroll glides one line onto the reading line, a flick moves several lines and lands on one, and a touch settles on the nearest line.
_Avoid_: snap mode, step scroll

**Techies apps**:
The first button in the control bar. Open another Techies app or choose a shared theme. Prompter stays dark.

**Show clock**:
The timer in the control bar.
_Avoid_: stopwatch

**Look**:
The control bar's popover for text size, scroll speed, width, line height, paragraph spacing, layout and Show.
_Avoid_: Settings

**Main screen popover**:
Opens from the control bar's Main screen button: opens the main screen; once it is open it says only Main screen and Connected (and any page that did not open). It sits right above its button, like every tip and popover of the control bar.

**OBS popover**:
Opens from the dot by the record light: the OBS link, its address and its password.

**Files popover**:
Opens from the saves line under the record light: the project folder, each scene's takes with their star, best-takes.md and the CamFrame link.

**Saves line**:
The line under the record light (with OBS off, under OBS's dot) that reads "Saves to" and the project folder; it opens the Files popover. On a phone or a narrow window it shows only the folder, so words on screen call it **the folder line** there.
_Avoid_: Saves to button

**Width**:
How wide the script column is, from 20 to 100 % of the window, with the steps **Narrow**, **Medium** and **Full**.

**Layout**:
**Lines** (a row ends only at a comma, full stop or other closing mark) or **Paragraphs** (lines flow on as one block).

**Show**:
**Everything**, or **Text only**, where reminders, camera cues and links are hidden and only the words to say are drawn, along with each **question**.

**What happens next**:
The quiet strip, only in Text only, listing what comes next, each row with a kind word: **Camera**, **Page** or **You** (something for the reader's own hands). One that failed says **Missed**, with an **Open** button.

**Open**:
The control bar's menu for opening a script (a file or a paste), copying the open script's prompter link (Copy link), and the agent.

**Paste a script**:
The dialog where a script is pasted, with the **Camera cues** list to insert one.

**Pre-open**:
On opening the main screen, every page the script uses opens once by itself, all at once, before the take (a tab each in the helper's window, or a window of its own each without the helper), then the main screen goes back to the reading line's page. Only a page that did not open is named, with its reason and a **Retry** button.
_Avoid_: Before recording (the old dialog, now on the Producer)

**Install the helper**:
The one short link in the Main screen popover to the browser helper's download, shown only while the helper is not linked and the browser can take it.
_Avoid_: helper instructions, install text

### Following and the main screen

**Follow my voice**:
The reader's voice moves the script along, using the browser's speech recognition; it is off until the person turns it on.
_Avoid_: voice control, speech mode, auto-follow

**Retake**:
With Follow my voice on, pause for a second and say “again” by itself. The reading line returns to the start of the sentence you just spoke. Open → Download retakes saves the marks for this script as a JSON file. Each mark gives the line, the first word to repeat, and the time. While OBS is connected and recording, it also gives the elapsed milliseconds and the take name if known.

**Line being read**:
With Follow my voice on, the line the reader is saying now, drawn pure white.

**Words already said**:
With Follow my voice on, the words of the line being read that the reader has already spoken; they fade as strongly as the lines already read, so the words still to say stand out.

**Main screen**:
The second window that shows the script's pages to the viewers.
_Avoid_: second screen, presentation window, secondary display

**Open the main screen**:
The Main screen popover's **Open** button (**Open on <screen name>** when the browser names the other screen). Once open it goes, and the popover says **Connected**. Without the helper a small **Close** sits next to Connected: it closes the main screen's window cleanly (no cut-off note), and nothing opens by itself until the next Open. A window closed by hand instead counts as **Main screen cut off**; with the helper, closing its window by hand is the way to close it, and there is no button. **Open a new main screen**, the cut-off note's button, does the same after it was cut off.
_Avoid_: Connect main screen, Reconnect (the old buttons)

**Main screen cut off**:
The state when a page has cut the main screen off from the Prompter for good, so only a new main screen helps; the Main screen popover then says "Closed or cut off".

**Helper**:
The small Chrome and Edge add-on, installed once by hand, that gives every page on the main screen a tab of its own.

**Site question**:
The helper's own question on the main screen's waiting page, one site at a time, before the browser's: **Techies helper wants to mark words on** a site, **Allow** or **Block**. Asked once per site, only for the sites the open script's spotlights use, when the main screen opens and when a script opens, never during a take; a take that starts takes it off the waiting page. Unanswered, the page goes on after a minute and the question waits until the main screen opens again or a script opens.
_Avoid_: permission prompt (that is the browser's own question after Allow)

### The agent and the Producer

**Agent**:
The person's own AI that talks to the Prompter through MCP.
_Avoid_: bot, assistant, model

**MCP**:
The connection by which the agent reaches the Prompter, with the buttons **Wait for MCP**, **Copy MCP** and **Disconnect MCP**; the agent sees it as "Prompter".

**Agent tools**:
The actions the agent can take on the Prompter: `get_format`, `check_script`, `make_prompter_link`, `show_script`, `get_open_script`, `push_suggestions`, `clear_suggestions`, and the prompt `write_prompter_script`. The names stay as written.

**Live relay**:
The temporary connection that carries a script between the agent and the open tab, held in memory only and never stored.
_Avoid_: sync, upload, cloud

**Producer**:
Lex's own separate app that sends Producer cues to the Prompter through the agent.

**Producer cue**:
A short suggestion from the Producer: ? Question, ★ Talking point, @ Audience or ↩ Steer back. It waits as a small **pill** at the reading line and opens in the **cue box** with **Use** and **Skip**.
_Avoid_: cue (alone)

**Live show**:
A show run from the Producer with no script open, where Producer cues show in their box by themselves.

### Recording

**CamFrame link**:
The connection to CamFrame on the person's computer, which moves the camera for camera cues. Turned on and off from the control bar's CamFrame button or its row in the Files popover.

**CamFrame download**:
What the control bar's CamFrame button does while CamFrame is not found: its tip, centred right above the button, is only the link "Download CamFrame", which opens the newest CamFrame for this computer (the release GitHub marks Latest), or CamFrame's release page when the computer cannot be told. A click on the button itself never downloads; it stays the link's switch (on a touch screen, which has no hover, the first tap shows the tip instead).

**Camera layout**:
One of the two CamFrame Scenes the Prompter can make: "Live small corner" and "Live right large".

**OBS link**:
The connection to OBS, on this computer or another one at the OBS address, to start and stop recording.

**OBS address**:
Where the OBS link finds OBS: the IP and port from OBS's Show Connect Info, such as 192.168.1.20:4455. Empty means this computer, 127.0.0.1:4455.

**Record light**:
The small light at the top centre that shows the scene and take ("S2 · T1") and whether OBS is recording; R, Enter or a click starts and stops a take.
_Avoid_: record button

**Scene**:
One section as a recording folder; INTRO is scene 00. Not the same as a CamFrame Scene.

**Take**:
One recording of a scene, numbered per project and scene.
_Avoid_: attempt, clip, recording (for a single take)

**Take book**:
The list kept on this device of which takes were recorded and which one is starred.

**Favourite**:
The starred take of a scene, shown as a gold ★.
_Avoid_: best, pick, keeper (in screens)

**0- mark**:
The choice "Best take's files: 0- in front", which puts `0-` before the favourite take's file names so it sorts first in its folder. The Prompter tells the OBS add-on, which does the renaming (ADR 0011); without the add-on there is no 0-, and the Files popover says so in one line with the add-on's link. With "Plain name" the Prompter sends nothing, so marks already given stay.

**OBS add-on**:
The small file added to OBS once, on the recording computer, that puts the 0- mark on the favourite take's files and keeps best-takes.md. It is the only thing that writes best-takes.md, and only in project folders the Prompter named. It tells the Prompter it is running by writing the time into OBS's settings on each two-second look.
_Avoid_: helper (that is the browser add-on), plugin

**Project folder**:
The folder a script's takes go into, named after its title, its file name or its first part.

**Scene rail**:
The thin strip on the left edge with a dot per take.

**Scenes page**:
The dialog listing every scene with its takes.

## Words to avoid everywhere

- "back end" for WordPress: say **WordPress Dashboard** (Lex, 2026-10-30).
- "cue" with no hint of which: say speaking cue, camera cue or Producer cue.
- "note" on screen for a reminder, until Lex decides.
- "second screen" or "presentation" for the main screen.
- "sync", "cloud" or "upload" for the script: it stays on the device, or travels in a prompter link or the agent's live relay.

## Open questions for Lex

- **Reminder or note?** A `[bracketed]` line is called a reminder on screen and in the playbook, but note in the code. Both stay as they are until Lex picks one.
- **What is the script link called?** The code and the agent call the address with a script inside it a prompter link; the old word list called it the share link; the Open menu says only Copy link. Which word should screens use?
- **Two things called "Prompter link".** The address with a script inside it, and CamFrame's setting that lets CamFrame talk to the Prompter, share one name. Should one of them get another name?
