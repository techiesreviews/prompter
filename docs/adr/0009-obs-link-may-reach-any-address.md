# The OBS link may reach OBS at any address and port

The page's Content-Security-Policy lets it open a WebSocket to any address and port (`connect-src … ws://*:*`), not only to OBS's default `127.0.0.1:4455`. Lex's OBS was not reached ("I think it has to do with perhaps another port or another IP address"), and OBS's own Show Connect Info gives the computer's network address, not 127.0.0.1, so the person types the address OBS shows by the OBS dot. With the old list, any other address was stopped by the page itself without a word, so no address field could work. A fixed list of addresses cannot know a home network, and keeping the link to this computer alone would leave OBS on a second computer, or on another port, out of reach.

The wider rule only names where the page may connect; it sends nothing on its own. The page opens a socket only to the one address the person typed (or 127.0.0.1:4455 when the field is empty), only once they turn the OBS link on, and only obs-websocket's handshake and requests go there; the script never does. The browser still has its own say: Chrome and Edge 142 and later ask for Local network access, and some browsers refuse ws:// from an https page. The page shows those refusals as "Browser blocked OBS".

Alternatives weighed: keep `ws://127.0.0.1:4455` and `ws://localhost:4455` only (Lex's case stays broken); private network ranges only (CSP cannot name an address range); a list the build writes per person (one page serves everyone).

Evidence: TOOLS-541 (Lex, 2026-12-04); `scripts/build.mjs`, the CSP and its comment; `test/build.test.mjs` names the one wildcard allowed; Chrome's Local network access notes, https://developer.chrome.com/blog/local-network-access.

## Consequences

- `ws://*:*` is the only wildcard in the CSP; `test/build.test.mjs` fails on any other.
- Any new WebSocket in the page could reach any address, so new connections still name their own address in the code and are reviewed for it.
- A page served over https may still be refused ws:// by the browser; that shows as blocked, not as a silent failure.
- The trade-off: `ws://*:*` also matches `wss://`, so it covers secure sockets to any host on the internet, not only OBS on a home network. If any script were ever injected into the page (pasted script text is drawn as HTML, so a slip in that drawing is the likely way in), that script could send the open script or the agent token to any internet host. The old CSP, which named only our own site, CamFrame and OBS at 127.0.0.1:4455 or localhost:4455, would have stopped that. Keeping injection out (escaping the pasted text where it is drawn) is therefore the guard that matters now.
- Lex agreed on 2026-12-04, in a desk question in T3 Code, to allow the Prompter to connect to any address so it can reach OBS on another address or port, knowing this trade-off.
