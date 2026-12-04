# The live relay keeps only a token note; scripts pass in memory

To let a person's own agent open a script in their open tab (Wait for MCP), the Prompter needs a meeting point on the server. Lex approved it on 2026-10-28 as the second exception to "no storage": one object per hashed agent token whose storage holds only a small note (created, expires, revoked, which agent), erased by an alarm 8 hours after the token was made. Scripts, the open script the agent reads and the Producer's cues pass through it in memory only and are never stored or logged.

Evidence: commits 43c7d36 and 9f5c0e5 (2026-10-28); AGENTS.md, live relay rule; TOOLS-151 (the Producer connects by the same relay).

## Consequences

- Disconnect MCP marks the note revoked, so the token is refused until the alarm erases it.
- Anything new that has to travel through the relay must stay in memory, like the script.
