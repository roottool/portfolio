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

## Round 2 (2026-12-23)

Run under `PREREGISTRATION.md` as of `2fdaa97e` (sha256 `5abf5558…b9d372`): worker `claude-sonnet-5-6`, judge `claude-opus-5-6`, 3 replicates per condition.

| Cond | Text bytes | Scores (auto+judge)                | Median |
| ---- | ---------- | ---------------------------------- | ------ |
| C    | 329        | 89 (73+16), 97 (80+17), 96 (80+16) | 96     |
| R    | 1,419      | 96 (80+16), 96 (80+16), 98 (80+18) | 96     |
| B    | 2,796      | 96 (80+16), 96 (80+16), 96 (80+16) | 96     |

Decisions by the pre-registered rule (gain of at least 2): R beats C by 0 and B beats C by 0, so C is kept.

### Deviation from the pre-registration

`AGENTS.md` keeps two lines on top of C: no new dependencies unless asked, and Conventional Commits.
The task exercised neither adding a dependency nor committing, so the run says nothing about them.

### What the transcripts show

- C1 lost `japanese-font-stack` to a scoring bug. Its `<h3>` had Noto Serif JP, but two `<span>` children (new-item dot and screen-reader label) preceded the title, so the probe did not find the element.
  Scored correctly, C1 is 96. The median and the decision are unchanged. The table keeps the original score. The probe is fixed; round 2 was not re-scored.
- Two runs were discarded as leaks and re-run (R2, B3), both false positives of the audit: R2 read a tool-results file of its own session, and in B3 a `sed` argument was taken for a path.
- B invoked the skill in all 3 runs without scoring higher. In the 6 runs without it, every worker still copied `card-base` and the heading shape from existing components.

Limits: one task, 3 replicates, and the mechanical probes are at their ceiling. This is a failure to detect a difference, not evidence that there is none.
