# An OBS add-on marks the favourite take

The browser renamed the favourite take's files in a folder the person had to allow, and the `0-` did not stick (docs/obs-zero-mark.md). On 2026-12-05 Lex chose to do it through OBS ("It is conected to OBS, so using OBS would be the best way"). OBS's remote link cannot rename a file, so a small add-on inside OBS does the `0-` mark and keeps best-takes.md. It ships on its own now, not inside the planned Draw on Screen plugin (TOOLS-522), so the mark does not wait for that to be built; it may move into one plugin later. It replaces the browser way: **Allow folder** and **Pick folder** go, and without the add-on there is no `0-`, which the Prompter says. The mark still goes on once the file is finished and moves when another take is starred.

## Considered options

- CamFrame renames the file: nothing to add to OBS, but CamFrame would have to be running.
- No renaming, only the best takes list: nothing to install, but the favourite no longer sorts first.
- Keep the browser way as a fallback: works without installing anything, but leaves two ways to go wrong.

## Consequences

- One more thing to install on the recording computer.
- The spike tried both on a test OBS (docs/spikes/tools-500-obs-addon.md): the Prompter tells the add-on through a setting in OBS's profile, and the add-on renames only after OBS has finished the file, split parts and mp4s included. It still needs one try on Windows.

Evidence: TOOLS-500; TOOLS-552 (docs/obs-zero-mark.md); Lex's answers of 2026-12-05.
