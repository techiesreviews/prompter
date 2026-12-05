# Why the favourite take's "0-" does not stick (TOOLS-552)

Lex, 2026-12-05: "It saves, but the zero-dash for the favorite one is not saved, so we need to think of another way."

This note gives the cause and the choices. How a take is marked has not changed yet; Lex picks one of the options first.

## How the 0- mark works today

When a take is starred and **Best take's files: 0- in front** is chosen, the Prompter tab renames that take's files in the recordings folder so the name starts with `0-`. The rename is done by the browser, through the folder the person allowed with **Allow folder** in the Files popover. OBS itself is never asked to rename anything.

So the mark only works when the browser can rename files in the folder where OBS writes its recordings.

## Why it does not stick in Lex's setup

1. **The browser is not looking at OBS's own folder.** The OBS link reaches OBS by address. On LexTop, OBS records mkv files to `D:/Stream`. A browser on another computer cannot reach that folder at all, and a local folder with the same name is a different folder: renaming in it does nothing to OBS's files. The folder check only compares folder names, so it cannot tell the two apart. The only warning is "Check the folder", shown after 60 seconds. The 2026-12-02 try showed the wrong folder.
2. **It is easy to have it switched off without knowing.** The mark is off by default ("Plain name"). Chrome also forgets the folder permission after every reload, so **Allow folder** has to be clicked again each time. Until then, nothing is renamed and nothing says so loudly.
3. **The rename only happens at certain moments.** It runs only while the Prompter tab is open, OBS is linked, and the file has finished writing (and remuxing, for mkv to mp4). A file that is open in a video player cannot be renamed; the Prompter quietly tries again every 10 seconds. If the tab closes first, the take keeps its plain name.

## Options

1. **Rename only when the browser runs on the OBS computer, and say so plainly otherwise.** When the folder is not OBS's own, the Files popover says "This folder is not OBS's recordings folder, so the best take keeps its plain name." Keeps today's idea, and is honest about when it works. Still fails when the Prompter runs on another device, which is Lex's usual setup.
2. **Leave file names alone, and rely on best-takes.md.** The favourite is already written to `best-takes.md` in the project folder, listing each scene's starred take. The editor (Lex or the fleet) reads that list instead of looking for `0-`. Nothing to rename, so nothing can fail. Needs only a clear line in the Files popover pointing to the list.
3. **Have the OBS computer do it.** Either OBS names the take when it starts recording (the Prompter sets the file name through the OBS link before each take, so the name is right from the start, and a starred take gets a small rename later on the OBS side), or a small helper on the OBS computer does the rename. Works from any device, but is more to build and, for the helper, one more thing to install.

**Recommendation:** option 2 now (it already works and needs no new parts), and option 3 later if Lex still wants the favourite to sort first in the folder.
