---
name: new-visual-kei-component
description: Add a new section component (card list, image grid, embed) under src/components/ and wire it into the page. Not for editing existing components.
---

# New section component

Colour tokens, fonts, focus states, reduced motion, markup attributes and the no-client-JS rule are enforced by `bun run lint:design`. Do not copy them from here; run it and read its messages.

1. Copy the closest reference and adapt it: `GitHubContributions.astro` (staggered list, props validation that throws), `SteamSummary.astro` (image grid), `SpotifyRecent.astro` (third-party iframe; it cannot use `card-base` because the iframe clips its corner pseudo-elements).
2. Heading: one gold glyph that fits the section (`⚜` Contributions, `⚔` The Archive, `♪` Soundtrack).
3. Animation: a single element uses `vk-animate-in`; a list or grid uses inline `vk-fade-in 0.6s` with a per-item delay (`0.05 * i`, or `0.04 * i` for dense grids).
4. Hover accent: the `card-base` glow, or a left bar in `--vk-crimson-dim`.
5. Wire it into `src/pages/index.astro` inside `<Layout>`. The grid is `sm:grid-cols-2 xl:grid-cols-[3fr_2fr]` with `xl:overflow-hidden`. A wide section goes in the left column; a narrow one joins the right-hand `flex flex-col gap-8` stack. A scrollable section needs `min-h-0` on itself and `xl:overflow-y-auto` on its inner list.
