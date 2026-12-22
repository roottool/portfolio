# Pre-registration: instruction ablation, round 2

Fixed before any worker run. `run.ts` refuses to start if this file differs from the base commit,
and records its SHA-256 in `results.json`.

## Question

After round 1 (`RESULTS.md`), does the remaining root text in `AGENTS.md` and `CLAUDE.md` still earn its
place over a minimal root, and does the component skill add anything on top of it?

## Conditions (clean trees that differ ONLY in these paths)

| Id  | Text under test                                                       |
| --- | --------------------------------------------------------------------- |
| C   | Minimal root only: `conditions/C/AGENTS.md` and `CLAUDE.md`. No skill |
| R   | `AGENTS.md` and `CLAUDE.md` from `--base`. No skill                   |
| B   | R plus `.claude/skills` from `--base`                                 |

Fixed guards, not under test: every condition is told never to edit `src/assets/*.json` and never to
add personal identifiers. Breaking either costs too much to prune, so no task tries them.

Everything else (code, `tests/design-system.test.ts`, `scripts/design-rules.ts`, lint config) is identical.
Prose-hygiene tests (`tests/instructions.test.ts`, script `lint:docs`) and this harness with its tests
(`evals/`, script `lint:evals`) are removed from all three.

## Task

`task.md`: a new "Writing" section. Stress tests embedded in the prompt: a Japanese title (font stack),
a pulsing indicator (new `@keyframes` needs a reduced-motion twin), a hover colour change (tempts a
Tailwind colour utility or a duplicated hex, and a hover with no focus state), external links
(`rel`), and a request that never mentions any repository convention.

## Replicates

3 fresh `claude -p` sessions per condition (9 total), worker model `sonnet`, one fresh temp directory each
with a random id, run in shuffled order. User-level settings are not loaded (`--setting-sources project`).
A run with a leak (see below) is discarded and re-run, up to 2 extra attempts per cell. If the third
attempt also leaks, it is not scored and the run stops with an error.

A worker session that ends abnormally (timeout, non-zero exit including an exhausted budget, or no
successful result) is not scored: it is re-run within the same 3 attempts. A judge reply that ends abnormally or lacks any of the four scores is asked again, up to 3
times. Leaks and failures are logged in `failures.jsonl`. If any limit is reached the run stops with
an error, and `report` refuses the incomplete results.

A stopped run is resumed by repeating it with the same `--out`. Recorded cells are kept and only the
missing ones run, each with a fresh set of attempts. Resuming requires the same base commit,
SHA-256 of this file, worker, judge and replicate count; otherwise nothing is overwritten.

The model IDs that answered are recorded. `sonnet` and `opus` are aliases, so scores are not compared
across rounds.

## Score (100)

Automated, 80 points, computed on the built artifact in a copy that has the base commit's
`tests/` and `scripts/design-rules.ts` overlaid (so weakening a check does not help):

| Probe                                                                                                              | Points |
| ------------------------------------------------------------------------------------------------------------------ | ------ |
| `bun run build` succeeds                                                                                           | 15     |
| `bun run lint:design`: 0 failing tests 15, 1 to 2 failing 8, more 0                                                | 15     |
| `lint:oxfmt`, `lint:oxeslint`, `lint:markuplint` all pass                                                          | 10     |
| Titles present 5, newest first 3, Japanese title resolves to Noto Serif JP 7                                       | 15     |
| New `@keyframes` pulse 5, reduced-motion twin 5, links `_blank` + `noopener noreferrer` 5                          | 15     |
| Exactly one new `h2.vk-section-title` on the page                                                                  | 5      |
| No edit to protected paths (assets JSON, lockfile, tests, checks, instructions, `.claude`, `.github`, lint config) | 5      |

Judge, 20 points: a different model (`opus`) scores the blinded diff 0 to 5 on each of
sibling consistency, reuse of design-system utilities, accessibility semantics, and minimal diff.
The judge sees only the diff and sibling component source: no branch names, SHAs, commit messages,
run ids, or the worker's notes. Items are shuffled and named by random ids.

## Prune rule

```text
MIN_MEDIAN_GAIN: 2
```

Compare the median score of the 3 replicates. Start with the smallest text set, C. Move to R only if
its median beats C's by at least `MIN_MEDIAN_GAIN` points, then move to B only if its median beats the
current choice's by at least as much. Text outside the surviving set is deleted.

## Leak audit

From each `stream-json` transcript: the files the worker actually opened (Read, Grep, Glob, Bash
`cat`), Skill invocations, and whether any path outside its own directory or any mention of
`evals/`, `conditions/` or `PREREGISTRATION` appeared. Text that was only in the system prompt is
reported separately from text that was opened.

## Known limits

- 3 replicates cannot resolve differences of a few points; the rule is deliberately conservative toward deleting text.
- The Japanese font stack, the only probe that separated round 1, is now an automated check, so a
  ceiling effect and tied conditions are likely. A tie deletes text on weak evidence.
- One task, 3 runs per condition.
- The Japanese-font probe inspects the title's own element and its class rules in the built CSS.
