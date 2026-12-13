# AGENTS.md

Astro static site · TypeScript · Tailwind CSS v4 + Visual Kei design system · Bun · Cloudflare Pages.

Before finishing, run `bun run format`, then `bun run lint`.
`bun run lint:design` (`scripts/design-rules.ts`) enforces the mechanical design and accessibility rules: colour tokens, fonts, no client JS, reduced-motion, focus states, markup attributes. Read its failure messages instead of looking for rules here, and add a check there instead of adding prose here.

What tools cannot catch:

- `src/assets/*.json` is rewritten by scheduled workflows. Never edit it.
- No new dependencies unless asked. Renovate owns the lockfile.
- Use Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `ci:`).
- The site names its author by the handle `roottool` only. Never add a real name, employer, job title, or other career or personal identifier.
- Colours come from `var(--vk-*)` in `src/styles/global.css`. Accent bars and gradients use the `*-dim` token at rest; the plain token marks emphasis. Reuse `card-base`, `vk-section-title`, `vk-divider` and `vk-animate-in` instead of rebuilding surfaces.
- Text that can contain Japanese (external data) lists `"Noto Serif JP"` second in its `font-family` stack.
- Decorative-only elements carry `aria-hidden="true"`.
- A new section is a component in `src/components/`, wired into `src/pages/index.astro`. Copy the closest of `GitHubContributions.astro` (list), `SteamSummary.astro` (grid) or `SpotifyRecent.astro` (embed).
