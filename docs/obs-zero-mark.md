# Why the favourite take's "0-" does not stick (TOOLS-552)

Lex, 2026-12-05: "It saves, but the zero-dash for the favorite one is not saved, so we need to think of another way."

This note gives the cause and the choices. Since the TOOLS-500 build the browser no longer renames anything: the star tells the OBS add-on, which puts the 0- on and keeps best-takes.md (ADR 0011, [the add-on spike](spikes/tools-500-obs-addon.md)). The rest of this note describes the old way.

## How the 0- mark works today

Two different things happen to a take's files:

- **The take's name** (`scene-02-…-take-03`) is set in OBS itself. Just before each take, the Prompter sends OBS the file name over the OBS link, and OBS writes the file under that name. This works wherever the Prompter runs, since the OBS link reaches OBS by its address.
- **The 0- mark** is done later by the browser. Once a starred take's files are done, the Prompter tab renames them in the folder the person picked with **Allow folder** or **Pick folder** in the Files popover. OBS is never asked to rename anything; its link has no way to rename a file. `best-takes.md` is written the same way, by the browser, into that same folder, and only while "0- in front" is on.

So the mark (and best-takes.md) only works when the browser can rename files in the folder where OBS writes its recordings.

## What is known and what is guessed

**Known:** Lex's "It saves" fits this split: OBS saves the takes, and only the browser's rename is missing.

**Guessed:** which of these three stopped the rename in Lex's try. The repo does not say which device the Prompter ran on, or what the Files popover said.

1. **The browser is not looking at OBS's own folder.** On LexTop, OBS records mkv files to `D:/Stream`. A browser on another computer cannot reach that folder at all, and a local folder with the same name is a different folder: renaming in it does nothing to OBS's files. The folder check only compares folder names, so it cannot tell the two apart. Then the only warning is "Check the folder", shown after 60 seconds.
2. **The mark was off.** It is off by default ("Plain name"). Chrome may also forget the folder permission after a reload; then **Allow folder** has to be clicked again, and until then nothing is renamed.
3. **The rename had no moment to happen.** It runs only while the Prompter tab is open, OBS is linked, and the file has finished writing (and remuxing, for mkv to mp4). A file that is open in a video player cannot be renamed; the Prompter quietly tries again every 10 seconds. If the tab closes first, the take keeps its plain name.

**The one check that settles it:** was the Prompter open on LexTop (the OBS computer) or on another device? And what did the Files popover's line say under "Best take's files"?

- "0- on the best take in …": the mark was on and the folder was allowed, so cause 3 (or a same-named folder that is not OBS's, cause 1).
- No line at all, with "Plain name" picked: cause 2 (the mark was off).
- "The 0- mark needs Chrome or Edge on a computer.": cause 2 (the mark cannot be turned on in that browser).
- "0- mark off: allow … again" or "no folder": cause 2.
- "Check the folder: …": cause 1.
- Prompter on another device: cause 1, whatever the line said.

## Options

1. **Keep the rename, but only on the OBS computer, and say so plainly.** On the OBS computer, the Files popover says loudly when the mark is off, the folder needs allowing again, or no folder is picked, and shows "Plain name" as a choice with a warning that no 0- will be added. Elsewhere, or when the folder is not OBS's own, it says "The best take keeps its plain name here: open the Prompter on the OBS computer to mark it." Small change. It still does nothing when the Prompter runs on another device, and it does not help when the tab closes before the file is done (cause 3): then the tab must stay open a little longer.
2. **Leave file names alone, and give Lex the list of best takes instead.** The list of each scene's starred take is kept today only in best-takes.md, written by the browser into OBS's folder and only while the 0- mark is on, so it fails for the same reasons as the rename. This option would make the list work on its own: written without the 0- choice, and kept where the Prompter can always put it (for example a **Copy best takes** button, or saved into any folder Lex picks). Works from any device. The editor reads the list instead of looking for `0-`.
3. **A small helper on the OBS computer does the rename.** The take's name is already set by OBS today; only the later 0- rename is new, and it needs something running on the OBS computer, since OBS's own link cannot rename files. Works from any device, but it is one more thing to install and keep running.

**Recommendation:** do the one check first. If the Prompter ran on LexTop and the popover showed cause 1 or 2, option 1 is enough: plainer words about the folder and the permission fix it. If it was cause 3, either keep the tab open until the file is done, or take option 2. If it ran on another device, choose between option 2 (no install, and the list is all an editor needs) and option 3 (only if the favourite must sort first in the folder itself).
