# State machines

Every part of this app that moves through a fixed set of states: what the states are, what must always hold, and which moves exist. The last column of each table names the file and the function that makes the move.

An **explicit** machine is defined in one place in the code. An **implicit** one is spread over flags, timers or files, so nothing in the code stops a wrong move.

Keep this file up to date: a change that adds, removes or guards a move also changes its table here, and names the test that covers it.

## Overview

14 machines: 4 explicit, 10 implicit.

| Machine | Type | Risk | What it does |
| --- | --- | --- | --- |
| The script stays during a take | explicit | high | Keeps the open script on the prompter while OBS starts, records or stops a take, and opens what waited afterwards. |
| Recording a take in OBS | implicit | high | Follows one recording from pressing Record to OBS having stopped, also when OBS answers late, not at all, or the connection drops. |
| Following the video chosen in Studio | implicit | high | Opens the script of the video chosen in Studio, and waits while you are reading or recording. |
| Take list on the page | implicit | medium | Remembers which takes were made for each scene, which are still being written, and which one has the star. |
| Opening a script | explicit | high | Makes sure the last script asked for is the one on the prompter. |
| OBS connection | implicit | high | Finds OBS, signs in and comes back by itself after a lost connection. |
| CamFrame camera link | implicit | medium | Checks whether the camera app runs, sends it camera changes, and saves the two layouts once. |
| Agent link (page side) | implicit | low | Shows whether an agent or the Producer has introduced itself on this page's pairing. The same machine exists in script-editor and producer. |
| Relay pairing (server side) | explicit | low | The server's record of a page's connection. The same machine exists in producer, and a similar one in script-editor. |
| Cue box from the Producer | implicit | medium | Holds up to three cues, shows one over the script, and remembers which were used or skipped. |
| Main screen window | implicit | medium | Tracks the second window that shows pages to viewers: not open, open, or closed and cut off. |
| Auto-scroll and voice scroll | implicit | medium | Decides what moves the text: the timer, your voice, your hand, or nothing while a cue or your own words are up. |
| Screen that stays on | implicit | low | Asks the device to keep the screen on while you read a visible script. |
| Speech recognition keeper | explicit | medium | Restarts the browser's speech service when it stops, and gives up after 15 seconds of failures. |

## The script stays during a take

One rule for every way a script can open. `takeRuns` in `src/obs.mjs` says whether a take is under way or may be. `takeHold` in `src/open-script.mjs` says whether it keeps the open script.

Type: explicit. Risk: high. Tests: `test/open-script.test.mjs`, from "a take runs while OBS starts, records or stops one" to the end; `test/browser/take-script.mjs` (files, links, pasting, OBS off, a reload, a recording begun in OBS itself, the agent); `test/browser/studio.mjs`, "a video chosen after OBS said yes, before it records, opens only when the take has ended".

**Kept in**

- `src/open-script.mjs`, takeHold: timer, over
- `src/obs.mjs`, obsLink: link.asking, link.begins
- `src/open-script.mjs`, openScripts: requests, waiters

**States**

| State | Meaning |
| --- | --- |
| free | no take runs, or the start screen is up: a script opens at once |
| held, not known yet | the OBS link was just turned on (a page that loads with it on, too) or is back after a lost connection, and OBS has not said whether it records |
| held, sure | OBS says it records |
| held, in doubt | a take is starting or stopping, OBS says it begins a recording of its own, OBS is out of reach, or it does not answer |
| let go | the doubt has lasted ten minutes (`DOUBT_MS`) |

**Must always hold**

- Nothing but the person's own paste replaces the open script while it is held.
- Only the newest script still wanted opens afterwards.
- A script that waits always opens in the end.
- With OBS linked but not running, a page that loads opens scripts as soon as the first try to reach OBS has failed.
- While OBS says it records, and while the page scrolls or follows the voice, no time limit lets the script go.

**What each way does while the script is held**

| Way in | What happens |
| --- | --- |
| File, dropped file, video folder | waits |
| Link in the address, Back or Forward to a script | waits; a link that cannot open leaves the script and the take alone, and what waited before it still opens |
| Video picked in the menu here | waits; the newest file, link or pick opens |
| Video switched or saved in Studio | waits; never takes the place of a file or link that waits |
| Agent or Producer (`show_script`) | refused before anything changes, with "Try again after the take" |
| Paste a script | opens at once: the person did it by hand |
| Demo, Continue | only on the start screen, where nothing is held |
| Back to the start | asks OBS to stop a take started here, then shows the start screen |

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| free | the OBS link is turned on or starts over, or the page loads with it on | held, not known yet | a script is open | `src/obs.mjs` turn |
| free | OBS is back after a lost connection: a recording may have begun in OBS itself meanwhile | held, not known yet | a script is open | `src/obs.mjs` connect |
| held, not known yet | OBS says it records | held, sure | none | `src/obs.mjs` afterConnect |
| held, not known yet | OBS says it does not record, a try fails, OBS wants a password or refuses it, the connection is lost again, or ten seconds pass | free | no take is known | `src/obs.mjs` afterConnect, miss, connect, waitForAnswer |
| free | a take starts, here, in OBS itself or in another window | held, in doubt | a script is open | `src/obs.mjs` takeRuns |
| held, in doubt | OBS says it records | held, sure | connected | `src/open-script.mjs` takeHold |
| held, sure | stop asked, or connection lost | held, in doubt | none | `src/open-script.mjs` takeHold |
| held, in doubt | ten minutes pass | let go | the page does not scroll or follow the voice | `src/open-script.mjs` takeHold |
| let go | OBS says it records | held, sure | none | `src/open-script.mjs` takeHold |
| held | OBS says it stopped, or OBS is turned off | free | none | `src/app.js` scriptFree |

## Recording a take in OBS

Follows one recording from pressing Record to OBS having stopped, also when OBS answers late, not at all, or the connection drops.

Type: implicit. Risk: high. Tests: `test/obs.test.mjs`. For a take the link let go: the tests that start with "TOOLS-659". For OBS not known yet and a recording OBS begins by itself: the tests that start with "TOOLS-658".

**Kept in**

- `src/obs.mjs`, obsLink: link.starting, pending, recording, stopping, take, maybe, calledOff, left, begins
- `src/obs.mjs`, obsLink: restoreTo, unsure, counted, and the list `left`

**States**

These can overlap: the next take can be starting while the one before is stopping, and OBS can say it records before it answers the start.

| State | Meaning |
| --- | --- |
| idle | none of the fields set |
| starting | starting holds the take name: OBS is being asked, or the take waits for the stop before it |
| taken, not begun | pending holds the name: OBS said yes and has not said it records |
| recording | recording true, take holds the name (null when OBS itself started it) |
| stopping | stopping true: a stop is held until OBS says it stopped |
| maybe | maybe holds the name: the start got no answer |
| begins | begins true: OBS says it is starting a recording that was not asked for here |
| let go | the name and the OBS address are in the list `left`: the link was turned off or started over, or a next take took the place of an unanswered one, and OBS has not said it stopped |

**Must always hold**

- One take at a time.
- A take that was counted is told to the page as ended exactly once.
- A take let go is told as ended only when the OBS at its own address says it does not record.
- OBS gets its own file name back after the take starts.
- A recording started in OBS itself is never treated as our take.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| idle | Record | starting | link is on | `src/obs.mjs` start |
| idle | OBS says it begins a recording not asked for here | begins | none | `src/obs.mjs` watchBegins |
| begins | OBS says it records | recording | take is null | `src/obs.mjs` recordChanged |
| begins | OBS gives up, or, asked after the usual wait, does not record or does not answer | idle | asked again after a lost connection, until OBS counts as not found or wants a password | `src/obs.mjs` recordChanged, watchBegins |
| stopping | Record | stopping and starting | the start waits for the stop | `src/obs.mjs` start |
| starting | OBS says yes | taken, not begun | not recording already | `src/obs.mjs` start |
| starting | OBS says it records, before its answer | recording | none | `src/obs.mjs` recordChanged |
| taken, not begun | OBS says it records | recording | none | `src/obs.mjs` recordChanged |
| starting | no answer | maybe | none | `src/obs.mjs` start |
| maybe | OBS records | recording | none | `src/obs.mjs` settle, recordChanged |
| maybe | next take starts | let go | none | `src/obs.mjs` start |
| recording | Stop | stopping | none | `src/obs.mjs` stop |
| stopping | OBS says stopped | idle | none | `src/obs.mjs` stopEnded |
| taken, not begun | OBS gives up | idle | told as not recorded | `src/obs.mjs` recordChanged |
| recording, taken or maybe | link turned off | let go | the page is not told yet | `src/obs.mjs` turn |
| maybe, or starting with no answer | link started over (a new password or address, turned on again) | let go | none | `src/obs.mjs` turn, start |
| taken, not begun | link started over | idle | told at once as called off; `link.left` stays true until OBS answers, so the script stays | `src/obs.mjs` turn |
| recording, taken or maybe | the OBS address changes | let go | the page is not told | `src/obs.mjs` turn |
| let go | OBS says it does not record, or that it stopped | idle | the same address; told once | `src/obs.mjs` endLeft |

## Following the video chosen in Studio

Opens the script of the video Studio has, and waits while you are reading or recording. What a person opens or picks in Prompter wins from what Studio says.

Type: implicit. Risk: high. Tests: `test/studio-bar.test.mjs`; `test/studio-orders.test.mjs`; `test/browser/studio.mjs`; `test/open-script.test.mjs`, from "during a take the newest file or video chosen here opens afterwards" to the end.

**Kept in**

- `linkStudio` in `src/open-script.mjs`: target (the Studio video to show, "" for none), told (the video Studio last said it has), taken (the one of those already dealt with), due (there is something to show), pick (the place of the newest pick in the menu here), chosen (the request of a saved pick, with its own video), seen, shows, reading, started and batch.

**States**

| State | Meaning |
| --- | --- |
| own script | a script opened by hand is on screen: Studio changes nothing |
| following | a Studio script or the start screen is on screen: target is shown |
| picked | the menu has not answered a pick made here. Only its place is kept, a number: nothing waits for it |
| due | target, or its newest text, is not on screen yet: the reader is busy, or something asked for here comes first |
| loading | the video's script is being read |

Busy means the page scrolls, follows the voice, or the script is held (The script stays during a take).

**Every request against every event**

A request is something a person asked for here: a file, a link or a pick. "Studio's video" is no request, only the target. A script opens nothing when it is missing, cannot be read, does not answer in time, has no section or is too large: all are treated alike. "Ends" means the request leaves the list, and the one asked for before it is the newest again.

| Event | Pick not answered yet | File or link being read, or waiting | Saved pick, waiting or being read | Studio's video due or being read, no request |
| --- | --- | --- | --- | --- |
| A take begins, or the page scrolls | stays | waits; a scroll alone does not hold it | waits, read again afterwards | waits, read again afterwards |
| The take ends, nothing newer is out | stays | opens | opens | opens, unless a script opened by hand is on screen |
| Its script opens nothing | not read yet | ends | ends; the video on screen stays and is followed | the video on screen stays and is followed |
| Studio Helper never answers, or stops halfway | the save ends after 10 seconds (`ANSWER_MS`) as a lost reply does, and so does the question which video Studio has | a file, folder or link is not asked of Studio Helper, so nothing changes | as the next row | as a lost connection: the menu connects again |
| Its script never answers | its script is not asked for yet | ends after 30 seconds (`FILE_MS`: file, folder or link), with the same message as one that cannot be read | ends 10 seconds (`ANSWER_MS`) after its reading began; other events give it no more time, and an older read that answers does not take the limit away | counts as no script after 10 seconds, until Studio tells of that video again or reconnects; a video that has answered, or whose reads all failed in time, gets a fresh 10 seconds the next time |
| A newer file or link is asked for | its place is before it | waits for the newer one | waits for the newer one | waits for it |
| The newer one opens nothing | stays | its turn again | its turn again | its turn again |
| A newer request opens | its answer comes too late for a turn | ends | ends | gone with a script opened by hand; a link's own Studio video is the new target |
| A pick is saved | the newest pick only | waits; ends when the pick opens | the older pick ends | the picked video is the new target |
| A pick is refused or fails | leaves nothing | keeps its turn | keeps its turn | stays; it follows Studio when Studio has another video |
| Studio switches to another video | stays | keeps its turn | keeps its turn. When it comes, a pick that can open ends what was asked for before it, and the newer video opens in its place. If that one opens nothing, the pick opens | the new video is the target |
| Studio saves the script | nothing | nothing; a link's own video is read again once it opens | read at its turn, so always the newest text | read again |
| Studio Helper restarts | the menu never answers it | keeps its turn | keeps its turn, as with a switch | the target is the video Studio has, if that is another one |
| Back to the start screen | its answer comes too late for a turn; Studio then has the video, so it opens | ends | ends | gone: nothing opens until Studio switches or something is asked for here |
| A paste or the agent's script opens | its answer comes too late for a turn | ends | ends | gone |

**Must always hold**

- Only something a person does in Prompter gets a turn: a file, a link, or a pick in the menu here. Nothing Studio says gets one, so it can never replace a script opened by hand or take the turn of a file that waits, however late or out of order it comes. See “a file asked for here opens, also when Studio switches to another video after it” in `test/studio-bar.test.mjs`.
- A script opened by hand stays until the person opens or picks something else in Prompter.
- The reader follows one video: the one Studio named last. Nothing waits in a list, so an older one cannot come back. See “a switch back to the video on screen ends a late saved pick that waits for a take” in `test/studio-bar.test.mjs`.
- `test/studio-orders.test.mjs` plays 1000 random orders of the events in the table above, with videos that open nothing, links that unpack late, Back, and lists that fail to load. It checks that the newest file, link or pick that can open wins, also over a pick that was refused or opens nothing, that the newest text is on screen, that the menu, the reader and Studio agree at the end, that no request stays, and that later saves, restarts and switches in Studio never replace a file or the start screen by themselves.
- The script never changes while a take keeps it, or while the page scrolls.
- A pick takes its place at the click, and only the menu's answer that it was saved turns that place into a request. The menu answers for its newest pick only. Until then a file opens as if nothing was picked. See “an early Studio echo waits for the save and keeps a later file's turn” and “a late success cannot replace a newer video or a dropped file” in `test/studio-bar.test.mjs`.
- A pick that was refused, failed, or lost in a restart leaves nothing behind. See “a pick refused once and tried again leaves nothing behind when Studio switches back” and “a pick whose answer a restart discarded leaves nothing behind” in `test/studio-bar.test.mjs`.
- What the menu finds after a failed save is no choice: a file keeps its turn. See “a failed save that finds another video in Studio …” in `test/studio-bar.test.mjs`.
- A helper restart before the menu answered loses the pick when a file is open or waits: the file stays, while the menu shows the video Studio has. Without a file the reader follows Studio, so the pick still opens. See “a pick Studio confirmed before it restarted …” in `test/studio-bar.test.mjs`.
- After a restart the reader follows the video Studio has, also during a take: it opens when the take ends, as the menu shows. See “after a restart in a take the reader follows the video Studio has, as the menu does” in `test/studio-bar.test.mjs`.
- If the event number fell, an older helper may replay several switches from zero. Follow only the video in the list. See “a restart ignores older switches in the replay and waits for a pending file” and “after a helper restart at zero the reader hears of the active video once” in `test/studio-bar.test.mjs`.
- Once the replay ends, follow the next Studio switch even if the video list fails to load. The picker can show the old video until the next Studio change or reconnect loads the list. See “after a restart a new switch survives a failed list refresh, an empty poll and a reconnect” and “after an empty replay a new Studio switch with no list waits for the take to end” in `test/studio-bar.test.mjs`.
- A pick that opens, or is on screen already, ends everything asked for before it, including a file still being read.
- A video whose script is missing or opens nothing changes nothing on screen. A file asked for before it may open, and the saves of the video on screen still come through. An earlier pick does not come back. See “three in a row during a take …” in `test/open-script.test.mjs`.
- A video whose script could not be read is tried again at its next read, for example after a save or Continue, or after a lost connection. Its next read gets a fresh 10 seconds. See `test/open-script.test.mjs` and “a read that fails leaves no old clock behind …” in `test/studio-bar.test.mjs`.
- A save of the video on screen never overtakes another video that waits or is being read. See “a save of the old video in a replay never takes the place of the video Studio switched to” in `test/studio-bar.test.mjs`.
- After a reload the script from the address opens first. The video Studio has at that moment stays away, unless the link is broken. A switch in Studio meanwhile opens after it (`test/browser/studio.mjs`, "a video chosen in Studio while a reloaded link still unpacks opens after it").
- A Studio script opened by a link, a reload or Continue is read again from Studio as soon as it opens, so a save that came while the link unpacked is not lost. See “a save while the video's own link still unpacks is shown once it opens” in `test/studio-bar.test.mjs`.
- What Studio sent for a script that is gone does not open on the start screen. After Back there is no target, also when Studio switched while a link unpacked: Studio's first answer, a reconnect, an old switch in its replay, a save, a refused pick, or a link, file or folder that is read late opens nothing, only a fresh switch or something asked for here does. Back twice, or a link after it that cannot open, changes nothing about that. Nor does a pick made while Studio was away: a reconnect then opens only a video that is new to Studio. The one exception is a pick made before Back that Studio saves after it: Studio has that video then, and the menu shows it. The page's own first start screen is no Back, so there the video Studio has opens. See the table `AFTER_BACK` (“after Back comes …”), “a first start screen nobody went back to …”, “after Back the start screen stays …”, “Back, Forward and Back again …” and “after Back an old switch in the replay …” in `test/studio-bar.test.mjs`.
- A pick keeps its own video, so a switch in Studio never takes its turn for a video the person did not pick while the pick itself opens nothing. See “a pick with … gives a waiting file its turn back …” in `test/studio-bar.test.mjs`.
- The picker shows the saved video after a refusal. After a server error or lost reply, the menu checks which video Studio saved. If the helper cannot answer either request, or stays silent, the choice stays local. See “a lost reply still opens a video Studio saved” and “a server error restores the saved picker without replacing a local file, then a retry works” in `test/studio-bar.test.mjs`.
- Only the menu in which the choice was made shows the refusal, while it remains open. A retry or a change in Studio clears it. See “a late refusal leaves the file open and the reopened menu clear for a retry” in `test/browser/studio.mjs` and “switching videos in Studio clears an old refusal in the open menu” in `test/studio-bar.test.mjs`.
- The open Studio menu keeps the wheel and its keys: the arrows, Home, End, Page Up, Page Down and Space. They do not move the script or tell Follow my voice that the reader scrolled. See "the open Studio menu keeps the wheel and its keys, and the script stays in its place" and "moving through the Studio menu leaves Follow my voice alone" in `test/browser/studio.mjs`.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| any | a click in the menu here | picked | none | `src/open-script.mjs` linkStudio, change |
| picked | the menu says it was saved | due, with a request at the click's place | nothing newer has opened | `src/open-script.mjs` videoselect |
| picked | the menu says it was refused | due, for the video Studio has | not with an own script or after Back, unless Studio switched | `src/open-script.mjs` videorefused |
| picked | the helper restarts, or another pick | the menu never answers the earlier pick | none | `src/prompter-suite.mjs` _saveVideoPick |
| following | Studio switches, or has another video after a restart | due | none | `src/open-script.mjs` aim, helperready |
| following | the target or the video on screen is saved | due | none | `src/open-script.mjs` helperevent |
| due | the reader is free and nothing asked for here comes first | loading | none | `src/open-script.mjs` show |
| due | a script is opened by hand | own script | none | `src/open-script.mjs` follow |
| loading | text read | following | still free, the same script on screen | `src/open-script.mjs` show |
| loading | the reader became busy, or something else came | due, and read again afterwards | none | `src/open-script.mjs` show |
| loading | no script, one that opens nothing, or Studio does not answer | following; a pick gives its turn back | none | `src/open-script.mjs` show |
| loading | a saved pick can open, but Studio has switched since | following the newer video, or the pick if that one opens nothing | none | `src/open-script.mjs` show |
| following | a Studio script opens by a link or Continue | due, to read its newest text | none | `src/open-script.mjs` follow |
| any | Back to the start screen, also before Studio's first answer | following, with no target | a script was open or asked for before | `src/open-script.mjs` close, follow, helperready |
| own script | Studio switches or saves | own script | none | `src/open-script.mjs` show |
| own script | a pick here was saved | due | nothing newer has opened | `src/open-script.mjs` videoselect |

## OBS connection

Finds OBS, signs in and comes back by itself after a lost connection.

Type: implicit. Risk: high. Tests: test/obs.test.mjs.

**Kept in**

- `src/obs.mjs`, link.on, state, misses
- `src/obs.mjs`, sock
- `src/obs.mjs`, ready

**States**

| State | Meaning |
| --- | --- |
| off | on false |
| connecting | state connecting |
| on | state on, ready equals sock |
| reconnecting | one or two misses |
| lost | three misses, tries every 10 seconds |
| password | OBS asks for a password |
| wrong | password refused |

**Must always hold**

- Requests go only to a signed-in connection.
- After a reconnect OBS is asked what it is doing before the page says anything.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| off | turn on | connecting | none | `src/obs.mjs` turn |
| connecting | signed in | on | none | `src/obs.mjs` afterConnect |
| on | connection closes | reconnecting | none | `src/obs.mjs` miss |
| reconnecting | third miss | lost | none | `src/obs.mjs` obsAfterMiss |
| lost | OBS answers | on | none | `src/obs.mjs` afterConnect |
| on | turn off | off | none | `src/obs.mjs` turn |

## Opening a script

Makes sure the last script asked for is the one on the prompter.

Type: explicit. Risk: high. Tests: `test/open-script.test.mjs`; "any two requests, in any order" there tries every pair of file, link, chosen video, save and agent, working or failing, in both orders of reading, with and without a take.

**Kept in**

- `src/open-script.mjs`, openScripts: now, requests (those that may still open, oldest first), waiters, asked (the last place given out), past (the newest place whose turn has gone)

**States**

The open script and each request have their own state.

| State | Meaning |
| --- | --- |
| empty | scriptState with no text |
| open | now holds the script |
| asked | a request is in the list: its script is being fetched |
| waiting | a turn() is out: the script is ready, and a take or a newer request comes first |
| ended | the request is no longer in the list |

**Must always hold**

- An older request never replaces a newer script.
- When a request opens nothing, the newest one before it that can open does. A pick in the Studio menu ends the pick before it.
- Everything asked of Studio Helper, by this page or by the menu, goes through `studioSend`: 10 seconds for each whole answer, and for the wait for news the 25 seconds it asks for on top. The build gives the menu that fetch in place of the browser's (`scripts/build.mjs`). A person's own choice of a file or folder has no limit. Packing a script into its link has 30 seconds (`FILE_MS`): the script is on screen by then, and without its link the address is the plain one, see "a script whose link never gets ready opens …" in `test/browser/studio.mjs`. See "everything the page asks Studio Helper, a file, a folder or a link has a time limit" in `test/build.test.mjs`, and “a save in the menu that never answers ends …” and “Studio is followed again after …” in `test/studio-bar.test.mjs`.
- Every request ends: it opens, gives its turn back, or is dropped. None stays in the list. Everything a request fetches goes through `inTime` or `limit`, so one that never gets an answer ends as a failed one does. The time covers the fetching only: a script that is there waits for a take as long as it takes. See “a fetch that never answers …” in `test/open-script.test.mjs`, “a saved pick whose script never answers ends …” in `test/studio-bar.test.mjs` and "… never answers" in `test/browser/studio.mjs`.
- Timers of an old script do nothing.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| none | file, link or folder | asked | none | `src/open-script.mjs` ask |
| none | a pick in the Studio menu here was saved | asked, at the place of its click | nothing newer has opened | `src/open-script.mjs` place, ask |
| asked | text ready | ended, and the script opens | the newest request, script not held | `src/app.js` openScript |
| asked | text ready during a take, or while a newer request is still being fetched | waiting | none | `src/open-script.mjs` turn |
| waiting | the take has ended, or the newer request opened nothing | ended, and the script opens | the newest request, script not held | `src/open-script.mjs` turn |
| asked | nothing to open: no sections, a broken link, a file that cannot be read, no answer in time | ended | the one before is the newest again | `src/app.js` gaveUp, `src/open-script.mjs` undo |
| asked or waiting | a newer request opens, a paste, or back to the start | ended | none | `src/open-script.mjs` replace |
| open | a broken link | empty | it is the newest request, and no take keeps the script or kept it when the link was opened; older requests stay | `src/app.js` route |
| open | back to the start | empty | none | `src/open-script.mjs` close |

## Take list on the page

Remembers which takes were made for each scene, which are still being written, and which one has the star.

Type: implicit. Risk: medium. Tests: `test/browser/record-light.mjs`; `test/browser/take-script.mjs`, "a take left recording when OBS was turned off can get its star once OBS is back and has stopped"; `test/obs.test.mjs` for the link's messages.

**Kept in**

- `src/app.js`, takeOf

**States**

| State | Meaning |
| --- | --- |
| asked | entry with counted false |
| counted | entry with counted true: the take number is used |
| not confirmed | entry with counted true, left at another OBS address: the list says "Not confirmed by OBS" and its star is free |
| ended | entry removed |

**Must always hold**

- Every counted take is removed when it ends, also when OBS was turned off meanwhile: then once OBS is back and says so.
- In the takes list, a take still being written cannot get a star; every finished take can.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| asked | OBS was asked to record | counted | none | `src/app.js` countTake |
| asked | start refused | ended | not counted | `src/app.js` toggleTake |
| counted | OBS link says ended | ended | none | `src/app.js` takeEnded |
| counted | the link moves to another OBS address | not confirmed | none | `src/obs.mjs` elsewhere |
| not confirmed | the link is back at the take's own address | counted | none | `src/obs.mjs` elsewhere |

## CamFrame camera link

Checks whether the camera app runs, sends it camera changes, and saves the two layouts once.

Type: implicit. Risk: medium. Tests: test/camframe-link.test.mjs and test/camframe.test.mjs.

**Kept in**

- `src/camframe.mjs`, link { on, state, misses, session }
- `src/camframe.mjs`, seq
- `src/camframe.mjs`, cueSeq
- `src/camframe.mjs`, layouts

**States**

| State | Meaning |
| --- | --- |
| off | on false |
| looking | turned on, nothing heard yet |
| on | last check answered |
| reconnecting | one or two misses |
| lost | three misses |
| saving layouts | layouts.busy equals session |

**Must always hold**

- An older answer never replaces a newer one.
- A camera change for a script line that passed is dropped.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| off | turn on | looking | none | `src/camframe.mjs` turn |
| looking | answer | on | newest check | `src/camframe.mjs` camframeAfterCheck |
| on | missed check | reconnecting | none | `src/camframe.mjs` camframeAfterCheck |
| reconnecting | third miss | lost | none | `src/camframe.mjs` camframeAfterCheck |
| on | turn off | off | none | `src/camframe.mjs` turn |

## Cue box from the Producer

Holds up to three cues, shows one over the script, and remembers which were used or skipped.

Type: implicit. Risk: medium. Tests: test/suggestions.test.mjs.

**Kept in**

- `src/suggestions.mjs`, items
- `src/suggestions.mjs`, opened
- `src/suggestions.mjs`, aside
- `src/app.js`, askShowing

**States**

| State | Meaning |
| --- | --- |
| empty | no items |
| waiting | items, box closed |
| showing | askShowing true |
| set aside | aside true in a live show |

**Must always hold**

- The cue being read is not swapped for a new one.
- A used or skipped cue does not come back.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| empty | push | waiting | none | `src/suggestions.mjs` push |
| waiting | open, or live show | showing | none | `src/suggestions.mjs` boxOpen |
| showing | Used | waiting | none | `src/suggestions.mjs` use |
| showing | Skip | showing | more items | `src/suggestions.mjs` skip |
| showing | Close | set aside | live show | `src/suggestions.mjs` close |
| set aside | new cue | showing | none | `src/suggestions.mjs` push |

## Main screen window

Tracks the second window that shows pages to viewers: not open, open, or closed and cut off.

Type: implicit. Risk: medium. Tests: test/main-screen.test.mjs, test/helper.test.mjs and browser tests.

**Kept in**

- `src/app.js`, mainWin
- `src/app.js`, helperScreen
- `src/app.js`, helperOpening
- `src/app.js`, helperSeq
- `src/app.js`, connectBtn.dataset.on (true, false, cut)
- `src/app.js`, prepRun

**States**

| State | Meaning |
| --- | --- |
| not open | dataset.on false |
| opening | helperOpening true |
| open | dataset.on true |
| cut off | dataset.on cut |
| opening pages early | prepRun set |

**Must always hold**

- No page opens early while a take runs or may run (`takeRuns` in `src/obs.mjs`).
- A page of an old script never appears after a new one opened.
- The browser helper opens the main screen only for the live Prompter, `preview-prompter.techies.tools`, `localhost` or `127.0.0.1` (`test/helper.test.mjs`, "only the live site, current preview and local tests can ask the helper to open the main screen").

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| not open | Connect | open | window allowed | `src/app.js` connect |
| open | window gone | cut off | none | `src/app.js` connect |
| cut off | Connect | open | none | `src/app.js` connect |
| open | Connect and pre-open | opening pages early | no take runs | `src/app.js` connectAndPreopen |
| opening pages early | take starts or new script | open | none | `src/app.js` dropPrep |

## Auto-scroll and voice scroll

Decides what moves the text: the timer, your voice, your hand, or nothing while a cue or your own words are up.

Type: implicit. Risk: medium. Tests: test/follow.test.mjs, test/own-words.test.mjs and browser tests.

**Kept in**

- `src/app.js`, autoOn
- `src/app.js`, voiceOn
- `src/app.js`, askShowing

**States**

| State | Meaning |
| --- | --- |
| still | autoOn and voiceOn false |
| auto | autoOn true |
| auto, waiting | autoOn true while a cue box or own words are up |
| voice | voiceOn true |
| voice, held | voiceOn true while a hand scroll or cue box holds it |

**Must always hold**

- Only one thing moves the text at a time.
- After a cue closes the text goes on from where it was.
- When you scroll by hand, Snap to the line measures the current layout on each step and settle.
  A nudge during a glide counts from the destination in pixels, even if a line wraps differently.
  The tests in `test/snap.test.mjs` compare nearby stops with the whole page and check a wrap change mid-glide.
  `test/browser/hand-scroll.mjs` checks wheel steps across a reminder and along wrapped rows in Everything and Text only.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| still | Play | auto | none | `src/app.js` setAuto |
| auto | cue box opens | auto, waiting | none | `src/app.js` runAuto |
| still | voice on | voice | none | `src/app.js` startVoice |
| voice | hand scroll or cue box | voice, held | none | `src/app.js` voiceCatchUp |
| voice | voice off or fatal error | still | none | `src/app.js` stopVoice |

## Screen that stays on

The page asks for one wake lock, the browser's way to keep the screen on. The device can refuse or take it back.

Type: implicit. Risk: low. Tests: `test/stay-awake.test.mjs` and `test/browser/hand-scroll.mjs`.

- “auto-scroll at the bottom: count idle time from the last real movement” also covers a Your words question and a Producer cue.
- “a request interrupted by hiding is refused after the reader returns” and its counterpart cover both orders.
- “a lock granted while hidden goes back and the reader gets a fresh one on return” checks a late grant.
- The browser checks Play at the bottom and Open then Back to the start.

**Kept in**

- `src/stay-awake.mjs` keeps `lock`, `asking`, `interrupted`, `refusedAt`, `lastUse` and `wasBusy`.

**States**

| State | Meaning |
| --- | --- |
| Off | The page holds no lock and can ask when reading resumes. |
| Asking | The browser has yet to answer. |
| Interrupted | The tab hid or the script closed while the browser was answering. |
| Waiting | The browser refused a visible script less than a minute ago. |
| On | The page holds a lock. |

**Must always hold**

- Hold at most one lock and make at most one request at a time.
- Give the lock back when the script closes or the tab hides, even if the answer comes late.
- Only actual scrolling counts as movement. Play can stay on while the text stands still.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| Off | Open a script, return to its tab or resume reading | Asking | Script visible and no refusal in the last minute | `src/stay-awake.mjs` check |
| Asking or interrupted | Browser agrees | On | Still reading, otherwise release immediately | `src/stay-awake.mjs` check |
| Asking | Tab hides or script closes | Interrupted | Wait for that answer before asking again | `src/stay-awake.mjs` check |
| Interrupted | Browser refuses | Off or asking again | Ask again immediately if the reader has returned | `src/stay-awake.mjs` check |
| Asking | Browser refuses while the script stays visible | Waiting | Wait 60 seconds even if the reader switches tabs | `src/stay-awake.mjs` check |
| Waiting | Minute passes | Off or asking again | Ask only if still reading | `src/stay-awake.mjs` check |
| On | Scroll, key press, click or tap | On | Restart the 20 minutes. Auto-scroll counts only when the text moves. | `src/app.js` awake.used |
| On | Tab hides, script closes, browser releases the lock or 20 idle minutes pass | Off | Follow my voice and recording restart the idle timer when they stop | `src/stay-awake.mjs` wanted, letGo |

## Speech recognition keeper

Restarts the browser's speech service when it stops, and gives up after 15 seconds of failures.

Type: explicit. Risk: medium. Tests: test/speech.test.mjs.

**Kept in**

- `src/speech.mjs`, s { on, rec, gen, fails, failingSince, reconnecting, local }

**States**

| State | Meaning |
| --- | --- |
| off | on false |
| listening | rec set |
| restarting | reconnecting true |
| given up | on false after a fatal error |

**Must always hold**

- A retired session's late words are dropped.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| off | start | listening | none | `src/speech.mjs` start |
| listening | session ends | restarting | none | `src/speech.mjs` ended |
| restarting | new session | listening | none | `src/speech.mjs` spawn |
| restarting | fails too long | given up | none | `src/speech.mjs` give |
| listening | stop | off | none | `src/speech.mjs` stop |

## Agent link (page side)

Shows whether an agent or the Producer has introduced itself on this page's pairing. The same machine exists in script-editor and producer.

Type: implicit. Risk: low. Tests: test/relay-link.test.mjs and test/link.test.mjs.

**Kept in**

- `src/relay-link.mjs`, link { token, producer, ws, state, retry, failed }
- `src/relay-link.mjs`, tokenWait

**States**

| State | Meaning |
| --- | --- |
| off | no token |
| waiting | token, no agent heard |
| on | an agent has introduced itself or made a call on this pairing; it stays on while the agent is quiet |
| elsewhere | another tab took the link |
| failed | failed true: no token could be fetched |

**Must always hold**

- One token at a time.
- A replaced token is revoked.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| off | Wait for MCP | waiting | token fetched | `src/relay-link.mjs` waitForAgent |
| off | Producer hands over a token | waiting | only from the page that opened this tab | `src/relay-link.mjs` adopt |
| waiting | agent heard | on | none | `src/relay-link.mjs` onMessage |
| on | another tab | elsewhere | none | `src/relay-link.mjs` connect |
| elsewhere | Use here | waiting | none | `src/relay-link.mjs` useHere |
| on | Disconnect or expiry | off | none | `src/relay-link.mjs` forget |
| on | connection drops | on | reconnects by itself | `src/relay-link.mjs` connect |

## Relay pairing (server side)

The server's record of a page's connection. The same machine exists in producer, and a similar one in script-editor.

Type: explicit. Risk: low. Tests: test/relay.test.mjs.

**Kept in**

- `src/relay.mjs`, stored meta { createdAt, expiresAt, revoked, agent }
- `src/relay.mjs`, pending calls

**States**

| State | Meaning |
| --- | --- |
| none | no meta |
| valid | meta, not revoked, not expired |
| revoked | revoked true until its alarm |
| expired | time passed |

**Must always hold**

- A revoked token never works again.
- Only the newest tab gets calls.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| none | tab connects | valid | token is young | `src/relay.mjs` fetch |
| valid | Disconnect | revoked | none | `src/relay.mjs` webSocketMessage |
| valid | time passes | expired | none | `src/relay.mjs` alarm |
