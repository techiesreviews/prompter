# The CamFrame download goes through the Worker, to the release GitHub marks Latest

When CamFrame is not found, a click on the control bar's CamFrame button downloads the newest CamFrame for the person's computer (Lex, TOOLS-555: "when clicking it, it downloads latest release of camframe"). The page cannot ask GitHub which file is newest: its Content-Security-Policy allows no call to GitHub, and widening it for one button would weaken the page for everything else. So the page opens its own `/api/camframe-download?for=windows|mac-arm64|mac-x64` in a new tab, and the Worker asks GitHub's public API for the Latest release of techiesreviews/camframe and redirects to the matching file: the Windows installer, or the Mac disk image for the chip. It only redirects to a file under `https://github.com/techiesreviews/camframe/releases/download/`; anything else, a computer it cannot tell, or any GitHub failure (including its limit of 60 unauthenticated calls an hour per address) sends the person to CamFrame's release page instead.

"Latest" follows GitHub's own mark, not a version in our code. On 2026-12-05 that is the Electron build v0.9.0, the stable one that speaks the layout API Lex uses. The Rust build (rust-v0.1.0) is a beta test build and not marked Latest; the file names it uses are matched too, so if it becomes Latest it is picked with no change here.

Alternatives weighed: a fixed link to one version in the page (goes stale with every CamFrame release); widening the CSP so the page asks GitHub itself (a new outside address for every page, against the self-contained page rule); always the release page (one more step for the person, which Lex asked to remove).

Evidence: TOOLS-555 (Lex's try-4 note, 2026-12-05); `src/camframe-download.mjs` (the page's tip and address), `src/camframe-latest.mjs` (the Worker's GitHub call, never in the page), the route in `src/worker.mjs`; `test/camframe-download.test.mjs` (the real v0.9.0 and rust-v0.1.0 file names, the fallbacks, the guard checks); `test/browser/page.mjs` (the tip and the click).

## Consequences

- The Worker makes one call out, to GitHub's public release list, only when the person clicks the download. It sends no script; Cloudflare keeps GitHub's public answer (release names and file addresses, nothing about the person) for 10 minutes in each of its data centres, which cuts the calls to GitHub (GitHub's limit counts Cloudflare's shared addresses, so a refused call still gives the release page), and a new release reaches the button within 10 minutes.
- The route uses the same guard as the other routes: 20 a minute per person, and a request that carries another website's Origin is refused. A plain link from another website still works, because a link sends no Origin; that is harmless, since the route only sends the person to CamFrame's own releases.
- Safari and Firefox on a Mac do not say the chip, so they get the release page, where the person picks.
