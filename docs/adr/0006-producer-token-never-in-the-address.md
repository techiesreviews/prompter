# The Producer's one-click link never puts a token in the address

The Producer opens the Prompter in one click and links it to the person's agent. It opens the page with a plain `#producer` and hands over the agent token afterwards, by a message from the window that opened it, accepted only from the Producer's exact addresses. A token in the address would have been simpler, but a link that is copied or sent on would then tie someone else's tab to the sender's agent. Chosen as option a of TOOLS-464; TOOLS-476 then made a new setup end an older Producer link quietly, without a false "disconnected".

Evidence: TOOLS-464 (option a, cue look chosen 2026-11-25); TOOLS-476 (fix merged in PR #62, 2026-11-26); AGENTS.md, one click from the Producer rule.
