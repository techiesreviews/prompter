# Feature list

Prompter features a user can notice, in plain words: how to try them and what good looks like. `kit ux` reads
this file: it picks the entries whose Files a change touches and has a reviewer judge them against the kit's house
style. Only what is built is listed; this list started with TOOLS-555, and a feature joins when a card that changes it lands.

Screenshots come from `kit specs page` (`test/browser/page.mjs`, desktop and phone). This repo has no `kit shots`
command yet, so no entry has a scripted try (Steps).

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
- Try: Open the page on a computer; turn the CamFrame link on with the bar's CamFrame button while CamFrame is not running; hover or Tab to the button; click it.
- Good: The button's dot turns orange once CamFrame is not found; its tooltip is one short line, "Download CamFrame to connect with the Prompter"; a click opens the newest CamFrame for this computer in a new tab (or CamFrame's release page when the computer cannot be told) and the link stays on, so it connects by itself once CamFrame runs. While connected, a click turns the link off as before. No toast or note pops up.
- Files: `src/app.js`, `src/camframe.mjs`, `src/camframe-download.mjs`, `src/camframe-latest.mjs`, `src/page.html`
- Phone: no
- Spec: `test/browser/page.mjs`
- Steps: none yet (no kit shots command)

## Control bar

### F-bar-01 Tips and popovers next to their button
- Try: Open the page on a computer; hover or Tab to each control bar button, at the bar's left and right ends too; open Open, Look, Main screen and Follow my voice; open the OBS dot and the saves line under the record light; make the window narrow or short and try again; on a phone, upright and held sideways, open the same popovers.
- Good: Each tip shows right above its own button and each popover opens right above (or, for the OBS and Files popovers, right below) the button that opened it, never cut off at a window edge: near an edge it slides inwards, and with no room above it opens below. The Main screen popover has no Show pages button: it opens the main screen and, once open, says Main screen and Connected, with the small Close next to it when the helper is not linked. Browsers without anchor positioning still place every popover by its button.
- Files: `src/page.html`, `src/app.js`
- Phone: yes
- Spec: `test/browser/page.mjs`
- Steps: none yet (no kit shots command)
