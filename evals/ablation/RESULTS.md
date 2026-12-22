# Ablation results

## Round 1 (2026-12-13)

Run under `PREREGISTRATION.md` as of `9a36ecdb` (sha256 `f0fae645…eda4c0`): worker `sonnet`, judge `opus`, 3 replicates per condition, no leaks.

| Cond | Text bytes | Scores (auto+judge) | Median |
| ---- | ---------- | ------------------- | ------ |
| A    | 22,053     | 98, 90, 96          | 96     |
| B    | 2,878      | 97, 97, 97          | 97     |
| C    | 111        | 88, 90, 90          | 90     |

Decisions by the pre-registered rule (gain of at least 2): B beats C by 7, so B is kept. A does not beat B (-1), so the A-only text is deleted.

### What the transcripts show

- Every worker read `src/styles/global.css`; 4 of 9 also read `scripts/design-rules.ts`. `AGENTS.md` and `SKILL.md` were never opened with a tool; they were in the prompt or loaded via the Skill tool (1 call per run in A and B).
- Build, `lint:design`, lint, reduced-motion, link attributes and protected paths were full marks in all 9 runs. Those rules are enforced by checks, not prose.
- The only probe that separated the sets was `japanese-font-stack`. Failures: C 3/3, A 1/3, B 0/3.
  C's whole deficit is that probe (7 points) plus one judge point. A failed it once despite 22 KB of prose; B never did, with one bullet.

### Follow-up

The recurring failure became `dataTextHasJapaneseFallback` in `scripts/design-rules.ts`, and its prose bullet was deleted.
The existing components that the new check flagged were fixed. Re-running B against C afterwards would show whether the remaining root text still earns its place.

Limits: 3 replicates, one task, ceiling effect on the mechanical probes, and B bundles root text with the skill.
