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
| Video chosen or saved in Studio | waits; a save never takes the place of a file or link that waits |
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

Opens the script of the video chosen in Studio, and waits while you are reading or recording.

Type: implicit. Risk: high. Tests: `test/browser/studio.mjs`; `test/open-script.test.mjs`, "of a file and a video chosen in Studio during a take, the last one opens" and "a file still read when a video is chosen during a take is cancelled, and one asked for after it wins" and "what Studio sends by itself, a save or the video it finds after a lost connection, cancels no file" and "any two requests, in any order" and "three in a row during a take".

**Kept in**

- `linkStudio` in `src/open-script.mjs` tracks active, told, pending, reading, saving, choices, known, seen, started, loads and batch. A chosen video also has a request in openScripts.

**States**

| State | Meaning |
| --- | --- |
| not following | active is empty |
| following | active holds a video id |
| picked | saving holds a video picked in the menu here that the menu has not answered: its request keeps its place, unsure, and holds nothing up |
| waiting | a chosen video's request waits for its turn(), or pending holds what Studio sent by itself while it could not open |
| loading | the video's script is being read |

Busy means the page scrolls, follows the voice, or the script is held (The script stays during a take).

**Must always hold**

- The script never changes while a take keeps it, or while the page scrolls.
- The newest chosen video wins.
- The reader follows the video Studio has now, whatever the order of the messages, and only a new choice gets a new turn. `test/studio-orders.test.mjs` plays 1000 random orders of picks, files, saves, takes, restarts and lists that fail to load. It checks that the menu, the reader and Studio agree at the end, that no request stays, and that later switches in Studio never replace a file.
- Only the menu's answer uses a pick's turn. `known` remembers every video picked here, and every one the menu found, until Studio tells of that switch, also across restarts. Such a message is no new choice. See “picks still unanswered at a restart are known when Studio repeats them …” in `test/studio-bar.test.mjs`.
- A video in `known` that Studio told of once stays until Studio tells of a later pick or makes a choice of its own, as the first message may have been about an earlier switch. After that, a switch to it in Studio is a new choice again. See “a new switch in Studio to a video picked here before still beats a file that waits” in `test/studio-bar.test.mjs`.
- A pick that was never saved stays in `known`. The next switch to that video in Studio is then followed, but does not overtake a file that waits.
- A pick without an answer holds nothing up, as the menu does not always say how it ended. It leaves the queue once Studio has gone on to another video. See “switching back in Studio ends a pick whose answer comes …” in `test/studio-bar.test.mjs`.
- What the menu looks up after a failed save is no new choice: a file keeps its turn. See “a failed save that finds another video in Studio keeps the turn of a file dropped after the pick …” in `test/studio-bar.test.mjs`.
- A save of the video on screen never overtakes another video that waits or is being read. See “a save of the old video in a replay never takes the place of the video Studio switched to” in `test/studio-bar.test.mjs`.
- One exception: a pick made here that waits for a take to end stays, also when the menu finds another video after a helper restart in that take, or the helper repeats a switch to it. See “three in a row during a take …” in `test/open-script.test.mjs` and “a restart in a take leaves a pick that waits for its end …” in `test/studio-bar.test.mjs`. The menu then shows the other video until the next choice.
- When a chosen video opens, it cancels earlier requests, including a file still being read. If a script opened by hand is on screen, a change in the Studio app leaves it there.
- What Studio sends by itself (a save, the video it has active at the start, or finds after a lost connection) never cancels a file or link: it waits until every request has ended.
- A page that loads with a script link holds Studio back only while that link is being unpacked. A video chosen meanwhile overtakes the link (`test/browser/studio.mjs`, "a video chosen while a reloaded link still unpacks opens").
- A video chosen again while its script is on screen counts as opened: nothing Studio sent for another video opens after it, and its own saves are followed again ("three in a row during a take").
- A click reserves a turn before Studio answers. A later choice or file wins. Studio's echo never counts as a new choice. See “a late refusal cannot replace a newer video or a dropped file” in `test/studio-bar.test.mjs`.
- A refusal gives that turn back. The picker shows the saved video. A reader following Studio returns to that video, but a local file stays open and a pending file keeps its turn. See “a refusal leaves an open file in place” and “a refusal preserves a file dropped before the pick while it is still being read” in `test/studio-bar.test.mjs`.
- After a server error or lost reply, the menu checks which video Studio saved. If the helper cannot answer either request, the choice stays local. See “a lost reply still opens a video Studio saved” and “a server error restores the saved picker without replacing a local file, then a retry works” in `test/studio-bar.test.mjs`.
- Only the menu in which the choice was made shows the refusal, while it remains open. A retry or a change in Studio clears it. See “a late refusal leaves the file open and the reopened menu clear for a retry” in `test/browser/studio.mjs` and “switching videos in Studio clears an old refusal in the open menu” in `test/studio-bar.test.mjs`.
- After a helper restart, a pick that Studio had confirmed opens on its own turn when Studio still has that video. If the event number fell, an older helper may replay several switches from zero. Follow only the current video. See “a pick Studio confirmed before it restarted opens without its answer …” in `test/studio-bar.test.mjs`. See “a restart ignores older switches in the replay and waits for a pending file” and “after a helper restart at zero the reader hears of the active video once” in `test/studio-bar.test.mjs`.
- Once the replay ends, follow the next Studio choice even if the video list fails to load. During a take, wait until the take ends. The picker can show the old video until the next Studio change or reconnect loads the list. See “after a restart a new switch survives a failed list refresh, an empty poll and a reconnect” and “after an empty replay a new Studio switch with no list waits for the take to end” in `test/studio-bar.test.mjs`.
- A chosen video with no script of its own changes nothing: what was asked for before it opens, and saves of the video on screen still come through.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| following | another video chosen | loading | reader not busy | `src/open-script.mjs` choose |
| following | another video chosen while busy | waiting | none | `src/open-script.mjs` choose |
| picked | choice refused | previous request resumes or Studio refreshes | keep a local file open | `src/open-script.mjs` followSaved, load |
| picked | the menu says it was saved, or Studio confirmed it and still has it after a restart | loading, on the pick's own turn | none | `src/open-script.mjs` finish |
| picked | Studio repeats the pick | loading, without a turn | keep a local file open and a waiting file's turn | `src/open-script.mjs` switched, followSaved |
| picked | Studio repeats the pick, then has another video | following | none | `src/open-script.mjs` switched, drop |
| waiting, chosen | Studio has another video, by a refusal or an older pick's echo | waiting for that video, on the same turn | none | `src/open-script.mjs` followSaved, aim |
| following | Studio sends a save | loading | reader not busy, no request out | `src/open-script.mjs` load |
| following | Studio sends a save while busy or while a request is out | waiting | none | `src/open-script.mjs` load |
| waiting, chosen | reader free | loading | no newer request can still open | `src/open-script.mjs` turn |
| waiting, chosen | a newer request opens | following | none | `src/open-script.mjs` turn |
| waiting, sent by Studio | reader free and every request ended | loading | the same script or the same video is still open | `src/open-script.mjs` idle |
| waiting, sent by Studio | another script opened | following | none | `src/open-script.mjs` idle |
| loading | text read | following | newest request, not busy | `src/open-script.mjs` choose, load |
| loading | reader became busy, or a newer request came | waiting | none; a chosen video is read again afterwards | `src/open-script.mjs` choose, load |
| loading | the chosen video is on screen already, unchanged | following | what Studio sent for another video is dropped | `src/open-script.mjs` choose |
| loading | no script, or Studio does not answer | following | a chosen video gives its turn back (undo), and the one chosen before it is followed again; after a save, the video on screen is read again | `src/open-script.mjs` choose, load |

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

- `src/open-script.mjs`, openScripts: now, requests (those that may still open, oldest first; an unsure one keeps its place but holds nothing up), waiters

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
- When a request opens nothing, the newest one before it that can open does.
- Every request ends: it opens, gives its turn back, or is dropped. None stays in the list.
- Timers of an old script do nothing.

**Moves**

| From | Event | To | Guard | Code |
| --- | --- | --- | --- | --- |
| none | file, link, folder or a video chosen in Studio | asked | none | `src/open-script.mjs` ask |
| asked | text ready | ended, and the script opens | the newest request, script not held | `src/app.js` openScript |
| asked | text ready during a take, or while a newer request is still being fetched | waiting | none | `src/open-script.mjs` turn |
| waiting | the take has ended, or the newer request opened nothing | ended, and the script opens | the newest request, script not held | `src/open-script.mjs` turn |
| asked | nothing to open: no sections, a broken link, a file that cannot be read | ended | the one before is the newest again | `src/app.js` gaveUp, `src/open-script.mjs` undo |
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
