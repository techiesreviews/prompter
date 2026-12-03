# One tab per page on the main screen needs a browser helper

A web page on its own can only swap pages in one main screen window, so every page loads again and loses its state, and some sites (such as the Dutch Data Protection Authority's) cut that window off from the Prompter for good. Lex chose on 2026-11-27 to "install a small helper in the recording browser once": a Chrome and Edge add-on, loaded by hand, that gives every page its own tab and brings the right one forward at its line. It has only the permission to keep a little state for the browser session, works only on the Prompter's own sites (and this computer's local test address), reads no pages and sends nothing anywhere. Without it the Prompter works as before, with one window that swaps pages.

Evidence: TOOLS-491 (step 3, Lex's words of 2026-11-27); TOOLS-492 (the cut-off main screen); commit 1d5bd4e (2026-12-02); docs/helper.md; AGENTS.md, browser helper rule.
