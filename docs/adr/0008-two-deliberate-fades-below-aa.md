# Two fades stay below the AA contrast rule on purpose

Everything on the Prompter meets WCAG AA contrast, with two deliberate exceptions. Text above the reading line fades strongly because it has been read, and, with Follow my voice on, the words already said in the line being read fade just as strongly (about 1.4:1) so the words still to say stand out. For the second, Lex was shown three strengths on 2026-12-01 and picked C, the strongest, over B, which would have stayed within AA and was the recommendation.

Evidence: TOOLS-512 (Lex's pick C, 2026-12-01); AGENTS.md, reading line rule; `test/contrast.test.mjs` keeps both fades low.

## Consequences

- Do not "fix" these two fades to meet AA; a test fails if they are raised.
