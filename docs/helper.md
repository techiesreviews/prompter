# The browser helper: install it once

The helper is a small add-on for Chrome or Edge on the computer you record with. With it, every page
your script opens gets a tab of its own on the main screen. The Prompter brings the right tab to the
front at its line, so pages never load again (the Playground keeps its state), and scrolling back
brings the earlier page back. Without it, opening the main screen opens every page at once in a
window of its own (allow pop-ups for the site), then the main screen shows each page when the reading
reaches it.

It only works on the Prompter's own site, its test copy and this computer (for testing). It does not
send anything anywhere, or keep anything after you close the browser, except the sites you said
Block to.

It can also put a spotlight on words on a page: `[Spotlight: the pricing table]` in your script
zooms the main screen in on those words. For that it needs your yes, once per site, and only for the
sites your script's spotlights use. It then looks only for those words on that page, and nothing else.

## Install (Windows, Chrome or Edge, about 2 minutes)

1. In Chrome or Edge, go to prompter.techies.tools/helper/prompter-helper.zip (the Prompter's
   Main screen menu links to it while the helper is not installed).
2. The file `prompter-helper.zip` downloads.
3. Open your **Downloads** folder, right-click `prompter-helper.zip` and choose **Extract All…**,
   then **Extract**. You now have a folder called `prompter-helper` (inside it is another folder with
   the same name: that inner one is the helper). Move it somewhere it can stay, for example
   **Documents**. Do not delete it later: the browser loads the helper from this folder.
4. In the address bar, type `chrome://extensions` (Chrome) or `edge://extensions` (Edge) and press
   Enter.
5. Turn on **Developer mode** (Chrome: the switch at the top right; Edge: the switch on the left).
6. Click **Load unpacked** and pick the inner `prompter-helper` folder (the one with `manifest.json`
   in it).
7. "Techies Prompter helper" now shows in the list. Go back to the Prompter tab and reload it (F5).
8. Press **Main screen** in the control bar, then **Open**. Once the main screen is open, the same
   button says **Open again** (without the helper it says **Close**).

If the browser later asks whether to keep developer mode extensions, choose to keep them.

## What you will see

- **Open** in the Main screen popover (the monitor button on the control bar) opens the main screen window. When the browser
  asks whether the Prompter may place windows on your screens, allow it: the window then opens full
  screen on your other screen. Otherwise drag it there and press F11.
- Right after Open, the Prompter opens each page once by itself, each in its own tab on the main
  screen, then goes back to the page at your reading line.
- While you read, the right tab comes to the front at its line. Scrolling back brings back the page
  you had before.
- If a switch does not work, your words keep scrolling, nothing pops up, the main screen stays where
  it was, and the "What happens next" strip says **Missed** with an **Open** button.
- If you close the main screen window, the button says **Open** again. A page that comes up while
  you read then says **Missed**; it never opens a new window by itself. Open it again and every page
  opens again.
- When your script has spotlights, the main screen shows a small question at the top left, one site
  at a time: **Techies helper wants to mark words on** that site. Click **Allow**, then allow it
  again in the browser's own question. Click **Block** and that site's spotlights say **Blocked** on
  their reminder; to change your mind, allow the site in the browser's site settings, or remove and add
  the helper again. Click **Allow** but then close or refuse the browser's own question, and that
  site's spotlights say **Missed**; the question comes back the next time the main screen or a script
  opens. Not answered within a minute, the pages go on, its spotlights say **Missed**, and
  the question comes back the next time the main screen opens or a script opens. It is never asked
  while OBS records, and a take that starts takes it off the main screen.
- At the spotlight's line the page zooms in on the words, with room on every side, and dims the
  rest; when that part is over it goes back. Words the page does not show say **Missed** on their
  reminder. The question asks only about the page on the main screen while a spotlight is on. If
  that page moves on to another address by itself (example.com to www.example.com, or a sign-in
  page), its spotlight says **Missed**: put the address the page ends on in your script. In Text only, reminders are hidden, so Blocked and Missed do not show there; the
  spotlight still works.
- The helper works only in Chrome, Edge or another Chromium browser on a computer, not on a phone or
  tablet.

## Update or remove it

- Update: download it again from prompter.techies.tools/helper/prompter-helper.zip. Right-click it,
  choose **Extract All…**, and as the destination pick the outer `prompter-helper` folder you kept (in
  Documents); when asked, choose to replace the files. Then click the round arrow on "Techies Prompter
  helper" in `chrome://extensions` or `edge://extensions`, and reload the Prompter.
- Remove: click **Remove** on "Techies Prompter helper" in the same page.
