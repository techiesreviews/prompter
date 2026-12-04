# Follow my voice uses the browser's own speech service

Follow my voice listens with the browser's built-in speech recognition, which in Chrome and Edge sends the audio to the browser maker's speech service. It is therefore off until the person turns it on after a notice saying so, and the page itself never sends audio anywhere. On 2026-11-27 a test on Lex's recording computer found a speech model on his own graphics card more accurate (94.0 % against 90.7 % of words right) but slower to answer (260 ms against 114 ms) and needing a separate helper program; the jumps Lex disliked came from following line by line, not from the speech service. Lex chose word-by-word following on the browser's speech first, with a helper on his own computer as a later step.

Evidence: TOOLS-493 (test and Lex's choice, 2026-11-27); commits 763e2f1 and 816fce0 (voice following); AGENTS.md, Follow my voice rule.

## Consequences

- Browsers that cannot reach the speech service (for example Vivaldi and Brave) cannot use Follow my voice; the page suggests Chrome or Edge.
- A later helper on the recording computer is planned to take over when it runs, with the browser's speech as the fallback (TOOLS-493).
