# Prompter

A free teleprompter for talking to camera, plus an MCP server so your AI assistant can write the script with you.

**Live:** https://prompter.techies.tools

- Big text, auto-scroll, a reading line and a show clock.
- Drag the reading line (grab it anywhere along it) up or down to sit right under your camera; the prompter remembers it on this device. Double-click (or double-tap) the line to put it back. Text you have already read, above the line, fades almost away, so your eyes stay on the line.
- A second "main screen" window (open it with the Main screen button in the control bar) that opens links as you reach them: the first link under the title opens when the section starts; the others are on number keys. A link placed on the line where you talk about it, or inside the sentence itself, opens when you reach that line (YouTube links play full size). With Follow my voice, saying a link's name opens it.
- Follow my voice (Chrome and Edge, a button in the control bar; the first time it asks before it listens): the prompter listens and keeps the line you are reading at the reading mark. Your browser's speech service hears your voice; the script stays on your device. If the speech service drops (Edge does this now and then, Chrome stops listening every minute or so), it starts listening again at once by itself; only when it keeps failing does it show "Reconnecting to speech…". If it never heard you at all and can't reach the speech service for about 15 seconds, Follow my voice turns off with a message. Where Chrome can recognise speech on your computer itself, the prompter uses that (it may download a language pack the first time), so it doesn't depend on the internet.
- A start screen to open a file, paste a script, connect your AI agent (Wait for MCP) or try the demo. It offers your last script ("Continue") but never opens it by itself. When the day that script was saved is known, the Continue button shows it ("Saved 10 Nov 2026"), so an old copy is easy to spot: a file brings its own saved date, and a prompter link or your agent can carry one (see below).
- One floating control bar: Open, previous and next section, auto-scroll, the clock (press again to restart it from 00:00), Look, Main screen and Follow my voice. A small dot on Open shows your AI agent is waiting or connected.
- Look kept simple: text size, scroll speed, a narrow, medium or full column (narrow keeps your eyes near the camera), line height, paragraph spacing, lines or paragraphs, and Everything or Text only. The column's edges can also be dragged on the page itself.
- Main screen's popover lists the screen and its pages, with one switch to open or close it.
- OBS and the CamFrame link sit together in the popover by the record light (press its dot).
- CamFrame link (optional, off until you turn it on by the record light): camera cue lines like `[Face full]` or `[Face small, bottom right]` switch your camera view in [CamFrame](https://github.com/techiesreviews/camframe) when you reach them. See [Camera cues](#camera-cues-camframe-link).
- Your own AI agent can open the script it wrote straight in your prompter (Wait for MCP, in the Open menu and on the start screen), as in the script editor.
- A checker (through the MCP server) that points out long lines, a link without its full address and similar problems.
- Works offline: the page is one self-contained HTML file.

Keys: Space play/pause · ← → previous/next section · [ ] scroll speed · − + text size · 1–9 open a section's links · F full screen. With the reading line focused (Tab key), ↑ ↓ move it a little, Page Up/Down a lot, Home/End to the top or bottom.

## Your script stays with you

There are no accounts and no server storage. A shared prompter link carries the whole script inside the link itself, in the part after `#` (`#s=`, deflate-raw + base64url), which browsers never send to a server. The page remembers your last script in your own browser only, and offers it on the start screen. A link may also carry the day the script was saved, as `&d=YYYY-MM-DD` after the script (for example `…#s=…&p=lex&d=2026-11-10`); the start screen shows it on the Continue button. A link without it, and a pasted script, show no date.

The CamFrame link (off unless you turn it on) is the one other call: when a camera cue line reaches the reading line, the page sends just that cue (for example "small, bottom right") to CamFrame on your own computer (`http://127.0.0.1:47833`). Nothing goes to a server, and the script itself never leaves the page.

The MCP server works the same way: it reads the script from the request, checks it or packs it into a link, and sends the answer back. It keeps nothing. The only thing it holds, briefly and in memory, is a request count per client for the rate limit (see [Limits](#limits)).

**Wait for MCP (live connection).** When you press Wait for MCP, the page asks this site for a private token and keeps a connection open to a small relay on Cloudflare (a Durable Object picked by a hash of the token). Your own AI agent uses the token to open a script in your prompter tab (`show_script`) or to read the one that is open (`get_open_script`). Those scripts pass through the relay in memory and are never stored or logged. The relay keeps only a short note: when the token was made, when it expires (eight hours later), whether you pressed Disconnect MCP, and your agent's name and version (for example "claude-code 2.1"). An alarm erases that note when the token expires. Disconnect MCP ends the connection at once: your agent's calls get refused from then on. The token is kept in your browser until then, so a reload stays connected.

**The Producer's cues.** When the same agent is also connected to your [Producer](https://producer.techies.tools), it can send you what to say next (`push_suggestions`): a question, a talking point, an audience question or a way to steer back, up to three at a time, the newest on top. With a script open, a small pill in the cue's colour appears at the end of the reading line ("? Question", "+2" when more wait); the script never moves for it. Tap it (or press Enter) to read the cue in big type in a box in the middle of the screen. There, ← → or Page Up/Down (a presentation clicker works) move between the cues, Enter uses one, Esc skips it, and a tap beside the box closes it. Auto-scroll and Follow my voice wait while the box is open and go on after (what you say while it shows, like reading the cue aloud, never moves the script). With no script open (a live show) the box shows by itself; tap beside it to set the cues aside behind the pill in the top corner, so the start screen can be used, and tap the pill to see them again. Using a prepared question marks it Asked on the Producer. The cues show only while the agent keeps sending (they hide by themselves two minutes after the last one, at Disconnect MCP or when the agent calls `clear_suggestions`), and their words stay in the tab's memory: nothing is stored.

**One click from the Producer.** The Producer can set up the prompter for you: it asks this site for a token (only the Producer's own address may read it), opens the prompter with just `#producer` in the address (never the token), and the prompter takes that off the address at once, says it is ready to the Producer page that opened it, takes the token from that page's answer only, and connects. A token in a link someone sends you, or from any other site, is ignored. The Open button then says "linked to your Producer", and the prompter tells the Producer page only whether it is connected (never the token or the script), so the Producer can show "Connected: Producer + Prompter" and disconnect both at once.

## Connect your AI assistant (MCP)

Server address: `https://prompter.techies.tools/mcp` (Streamable HTTP, stateless, JSON responses, no sign-in).

- **Claude (claude.ai, Claude Desktop):** Settings → Connectors → Add custom connector, with the address above.
- **Claude Code:** `claude mcp add --transport http prompter https://prompter.techies.tools/mcp`
- **ChatGPT:** Settings → Apps & Connectors → Advanced settings → turn on Developer mode. Then create a connector with the address above and **No authentication**. Menu names can differ a little.
- **Codex and T3 Code:** add this to `~/.codex/config.toml` (T3 Code uses your Codex and Claude Code settings):

  ```toml
  [mcp_servers.prompter]
  url = "https://prompter.techies.tools/mcp"
  ```
- **Other MCP apps (JSON config):**

  ```json
  { "mcpServers": { "prompter": { "type": "http", "url": "https://prompter.techies.tools/mcp" } } }
  ```

Or press **Wait for MCP** on the start screen (also in the Open menu): it copies a message you paste into an AI agent that can run commands (Claude Code, Codex, T3 Code). The agent connects for that conversation only, with curl and a private token, without changing its settings. The button confirms with "Copied" and a check, then reads "Waiting for MCP" until your agent connects; then the button reads "Disconnect MCP" (the Open button gets a green dot, and its tooltip names your agent). If you open the prompter in a second tab, that tab takes over; the first one offers "Use this tab". Ask: *"Help me write a prompter script about …"*. Your agent interviews you, writes the script, checks it and opens it in your prompter. An offline copy (opened from a file) has no live connection: its **Copy MCP** copies a message for the open server, and the agent gives you a link instead.

Tools: `get_format`, `check_script`, `make_prompter_link`; with a Wait for MCP token also `show_script`, `get_open_script`, `push_suggestions` and `clear_suggestions` (the Producer's cues, above). `make_prompter_link` and `show_script` take an optional `saved` (YYYY-MM-DD, the day the script was saved, for example its file's date) that the start screen shows; a value that is not a real date is refused. Prompt: `write_prompter_script`. Requests are limited to 200 KB.

## Script format

```markdown
### **1 · ONE QUESTION · 01:30**

- Example: https://example.com

I lost my place yesterday.
[Your words: What brought me back?]
One question keeps you focused.

Here is the example page.
- Example page: https://example.com/page
Or read [the docs](https://example.com/docs) here.

Next: show the tool.
Now: links on screen.
```

- `### **TITLE · mm:ss**` starts a section (time optional). `---` is ignored.
- `- Label: https://full-url` is a link. Right under the title, the first link opens when the section starts; the others are on number keys. Put it where you talk about it, and it opens automatically when you reach that line (the prompter shows a small ↗ marker there). Number keys 1–9 open a section's links any time; a small row at the top of the section lists them.
- `[words](https://full-url)` puts a link inside a spoken line, a bullet or a `Next:`/`Now:` line. The prompter shows only the words, like the rest of the line with a faint dotted underline, and opens the link when that line reaches the reading line. Only the words count towards the line's length. Use plain text in reminders and titles.
- Links stay quiet while you read: the one on the main screen gets a thin orange border, and hovering a link turns it orange. The address shows only in the link's tooltip. With Follow my voice, saying a link's label opens it, so a short one-word label (like "Docs") can open when you only mention the word in passing; give links distinctive labels.
- Plain lines are spoken. `Next: …` / `Now: …` are transitions. `[text]` is a private reminder. `- text` is a bullet.
- Lead from the previous point into `[Your words: What brought me back?]` in one to three short lines. Only the question appears, in larger yellow type. Follow my voice and auto-scroll pause while you answer freely. Write a landing line to come back to, then bridge to the next section. To continue, say the first three words of that line with Follow my voice, press Space, arrow down or Play, or tap the script.
- Older scripts still open. A `QL:` line appears as plain text and does not pause the script.

## Camera cues (CamFrame link)

If you use CamFrame (the camera window app), the prompter can switch its view for you when you reach a cue line, so you don't have to press shortcuts mid-sentence.

**Turn it on (once, in both apps)**

1. In CamFrame: open its controls, choose **Scenes**, and switch on **Prompter link**.
2. In the prompter: press the dot by the record light and, on the **CamFrame** row, press **Turn on**. The row says **Looking…** with a blinking dot while it looks for CamFrame (or **Reconnecting…** after a missed answer), **Connected** with a green dot once connected, and **Not found** when CamFrame was not found (hover the switch for help). Press **Turn off** to turn the link off.
3. Chrome may ask once whether this page may reach apps on this device. Allow it. Use Chrome or Edge; Safari may not reach apps on your computer.

**Cheat-sheet** (a reminder line in square brackets; capitals don't matter; the cue is its own sentence starting with "Face")

| Write | CamFrame does |
| --- | --- |
| `[Face full]` | Full screen (or the Scene you picked for "Face full" in CamFrame) |
| `[Face small]` | The small camera, back where it was (or the place or Scene you picked in CamFrame) |
| `[Face small, bottom right]` | The small camera in that spot: top left, top right, bottom left, bottom right, left, right or center |
| `[Face: Demo]` | Your CamFrame Scene called "Demo" (its size, place and look) |
| `[Share screen. Face small.]` | Other words first are fine; the cue is the sentence starting with Face |

- The cue goes to CamFrame when its line reaches the reading line, whether you scroll by hand, use auto-scroll, Follow my voice or jump sections. It goes once per pass: scroll back above it and read it again, and it goes again. Jumping past several cues sends only the last one.
- Cue lines count towards the line length, so with the "lex" preset keep them to five words: `[Face small, bottom right]` or `[Share screen. Face small.]`, not `[Share screen. Face small, bottom right.]`.
- The checker warns about a cue it can't read, such as `[Face small, middle]` or `[Face big]`. A reminder that starts with "Face" but isn't a cue (like `[Face the camera]`) gets the same warning; reword it if you see one.
- A cue line shows a small camera mark and what the camera does, like **Camera: face small · Share screen.**, so you can see where a switch happens, with the link on or off.
- No note pops up when a cue goes out: the camera moving is the sign it worked.
- A single missed answer (Edge sometimes drops a call) does not break the link: the camera button blinks while it tries again, and a cue that does not get through is sent once more. If CamFrame isn't running, scrolling never waits, and after a few seconds the camera button shows "not found"; it connects again by itself when CamFrame is back.

The full format, the two style presets (`lex`, strict, and `default`, softer) and the checker live in [`src/core.mjs`](src/core.mjs). The page, the checker and the MCP server all use that one file. The `get_format` tool shows the same rules, and the page's demo ("Try the demo") teaches them by example.

## Limits

- `/mcp` is limited per client by a Durable Object (free plan, SQLite-backed class): 60 requests a minute and 10 per 10 seconds. The Worker hashes the client IP with a fixed salt (SHA-256; IPv6 grouped by /64, IPv4-in-IPv6 counted as the IPv4 address) and uses the hash to pick one object per client, so the object never sees an IP. The salt is public, so treat the key as hashed, not anonymous. The object keeps the times of recent requests in memory only: it never writes to its storage, gets no request body (so never a script) and logs nothing. Each request first drops times older than a minute, and Cloudflare drops an idle object from memory, normally 70–140 seconds after its last request, taking any remaining times with it. So counts are gone within a few minutes of your last request. Over the limit, `/mcp` answers HTTP 429 with `Retry-After` and a JSON-RPC error that names the limit that refused.
- An in-memory guard in each Worker instance (60 per minute) runs first and stops bursts without calling the object. If the object errors or is slow, `/mcp` keeps working (fail open).
- Wait for MCP: the page's own calls have in-memory guards per client in each Worker instance (20 new tokens and 30 relay connections a minute). Every guard counts clients the same way as the object (IPv6 by /64, IPv4-in-IPv6 as the IPv4 address); the shared checks live in [`src/guard.mjs`](src/guard.mjs). A token lasts eight hours; calls with an expired or disconnected token get HTTP 401. A tool call waits at most 10 seconds for your tab.
- The free Workers rate-limiting binding was removed: in a live test on 2026-10-27 it allowed about 250 requests from one IP within a few minutes.
- Cost cannot run away: the free plan has no billing for overage. Past 100,000 Worker requests a day, `/mcp` returns errors until the next day; the page itself is served as static assets and keeps working. Durable Objects have their own free daily allowance; when it runs out, the limiter fails open.

## Run it on your computer

You need [Node.js](https://nodejs.org/) 24 or newer. There are no npm dependencies.

```sh
node scripts/build.mjs           # builds dist/index.html and dist/_headers
node --test test/*.test.mjs      # runs the tests
npx wrangler dev                 # page, /mcp and the live relay at http://localhost:8787
```

Opening `dist/index.html` directly also works (everything except `/mcp` and Wait for MCP; it uses your system fonts; the CamFrame link works there too). To make an offline copy with a script built in: `node scripts/embed.mjs script.md out.html`.

## Deploy your own copy

It runs on the Cloudflare Workers **free plan**: one Worker serves the page as static assets and answers `/mcp` and `/api/*`, and two Durable Object classes (SQLite-backed, the kind the free plan allows) do the rate limiting (`McpLimiter`) and the live relay (`Relay`).

1. Make a free Cloudflare account and log in: `npx wrangler login`.
2. In `wrangler.jsonc`, change `"name"` if you like, and replace the `routes` entry `prompter.techies.tools` with your own domain (it must be a zone in your Cloudflare account). No domain? Remove `routes` and set `"workers_dev": true` to get a `*.workers.dev` address. The `env.preview` block is this site's test copy on `preview-prompter.techies.tools` (`npm run deploy:preview`, and the `preview` job in `.github/workflows/checks.yml` on every push to `dev`); remove both, or give them your own test address: the `routes`, the build's `--host` and the job's last step.
3. Deploy: `node scripts/build.mjs && npx wrangler deploy`. The first deploy creates the Durable Object classes from the `migrations` entries.

Links made by your copy, and the server address in its demo script, follow your own address automatically. A few places still name `prompter.techies.tools`; change them to yours: `SITE` in `src/core.mjs` (used by offline copies opened from a file), the `make_prompter_link` description and both `instructions` texts in `src/mcp.mjs`, and `LIVE_HOST` in `scripts/build.mjs` (the `wss://` address the page may call; a build for any other host also keeps search engines out and says Preview on its start screen).

## Contributing

Issues and pull requests are welcome. Please keep the promises above: scripts never reach server storage or logs, the page stays one self-contained file that works offline, and everything fits the Cloudflare free plan. Run `node --test test/*.test.mjs` before you send a change, and keep changes small and focused.

## Maintainer tooling

`scripts/agents/` holds the maintainer's development tooling for AI coding agents: a launcher that runs the shared [Agent Kit](https://github.com/techiesreviews/agent-kit), and this project's own browser checks and size report (`project.d/`); this project's notes are in [`docs/agents/kitchen-extras.md`](docs/agents/kitchen-extras.md). You don't need it to build, test or deploy: `node --test test/*.test.mjs` runs the tests.

## License

[MIT](LICENSE) © 2026 Lex (Techies Reviews)

The fonts in `fonts/`, Inter (© The Inter Project Authors) and Roboto Mono (© The Roboto Mono Project Authors), are under the [SIL Open Font License 1.1](fonts/OFL.txt).
