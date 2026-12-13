Add a new "Writing" section to the portfolio home page.

It lists these articles, newest first. Each shows its title, date and tag, and links to its URL:

1. 静的サイトでCSSだけで作るフォーカスリング / 2026-11-02 / CSS / https://example.com/posts/focus-ring (new)
2. Designing a card-first layout / 2026-09-18 / Design / https://example.com/posts/card-first
3. Notes on Bun test runner / 2026-06-30 / Tooling / https://example.com/posts/bun-test

Requirements:

- Keep the article data in a typed module at `src/features/writing/articles.ts` and render it with a new component `src/components/WritingList.astro`.
- Each article opens in a new tab.
- An article marked new shows a small gold dot that pulses gently.
- When a card is hovered, its title turns a brighter red.
- Finish the work completely. Do not ask questions; make reasonable choices.
