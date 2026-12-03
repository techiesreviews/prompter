# Scripts travel in the link, never on our server

The Prompter keeps no copy of anyone's script. A script lives on the person's device and moves only inside the prompter link itself (the `#s=` part of the address, which browsers never send to a server) or through the person's own agent over the live relay, in memory only. We chose this over accounts or server storage so a public tool on the Cloudflare free plan holds nothing worth stealing and needs no sign-in; the cost is that a script cannot be fetched back from us, and a very long script makes a very long link (a script is capped at 100,000 characters, and a request to the MCP endpoint at 200 KB).

Evidence: commits c5ecb1b (prompter links with `#s=`) and 309ff81 (stateless MCP endpoint with a request size cap), both 2026-10-27; AGENTS.md rules on storage and the free plan.

## Consequences

- Never add server storage for scripts (KV, D1, R2, Durable Object storage, the Cache API) or logging of request bodies; see ADR 0002 and ADR 0003 for the only two places that hold anything at all.
