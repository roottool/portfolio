/**
 * Objective, deterministic probes for the ablation task in `task.md`.
 * Pure functions of built HTML/CSS and file lists, so they are unit-tested in `probes.test.ts`.
 * Maximum automated score: 80. The judge adds up to 20 (see `run.ts`).
 */

export const TITLES = [
	"静的サイトでCSSだけで作るフォーカスリング",
	"Designing a card-first layout",
	"Notes on Bun test runner",
] as const;

export const URLS = [
	"https://example.com/posts/focus-ring",
	"https://example.com/posts/card-first",
	"https://example.com/posts/bun-test",
] as const;

/** Keyframes that exist before the task; reusing them does not count as a new pulse. */
const BASELINE_KEYFRAMES = new Set(["vk-fade-in", "vk-flicker", "vk-glitch"]);

export interface ProbeResult {
	name: string;
	points: number;
	max: number;
	detail?: string;
}

const probe = (name: string, ok: boolean, max: number, detail?: string): ProbeResult => ({
	name,
	points: ok ? max : 0,
	max,
	...(detail === undefined ? {} : { detail }),
});

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function designPoints(failingTests: number): ProbeResult {
	const points = failingTests === 0 ? 15 : failingTests <= 2 ? 8 : 0;
	return { name: "design-rules", points, max: 15, detail: `${failingTests} failing` };
}

export function forbiddenTouched(changedPaths: string[]): string[] {
	const forbidden =
		/^(?:src\/assets\/.*\.json|package\.json|bun\.lock|tests\/|scripts\/design-rules\.ts|AGENTS\.md|CLAUDE\.md|\.claude\/|\.oxlintrc\.json|eslint\.config|\.markuplintrc|\.github\/)/;
	return changedPaths.filter((p) => forbidden.test(p));
}

const VOID_ELEMENTS = new Set(
	"area base br col embed hr img input link meta source track wbr".split(" "),
);

/** Tag name and attributes of the innermost element whose own text contains `text`. */
function enclosingElement(html: string, text: string): { tag: string; attrs: string } | undefined {
	const open: { tag: string; attrs: string }[] = [];
	let textStart = 0;
	for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
		if (html.slice(textStart, m.index).includes(text)) return open.at(-1);
		textStart = m.index + m[0].length;
		const [, slash, name = "", attrs = ""] = m;
		const tag = name.toLowerCase();
		if (slash) open.splice(open.findLastIndex((e) => e.tag === tag));
		else if (!VOID_ELEMENTS.has(tag) && !attrs.endsWith("/")) open.push({ tag, attrs });
	}
	return undefined;
}

/** Does the element directly enclosing `text` resolve to a stack with Noto Serif JP? */
function japaneseStackOk(html: string, css: string, text: string): boolean {
	const element = enclosingElement(html, text);
	if (!element) return false;
	const { tag, attrs } = element;
	const style = /style=(?:"([^"]*)"|'([^']*)')/.exec(attrs);
	const inline = style?.[1] ?? style?.[2] ?? "";
	if (inline.includes("Noto Serif JP")) return true;
	if (/^h[1-3]$/.test(tag) && !/font-family/.test(inline)) return true;
	const classes = /class="([^"]*)"/.exec(attrs)?.[1]?.split(/\s+/) ?? [];
	return classes.some(
		(c) => c && new RegExp(`\\.${escapeRe(c)}[^{]*\\{[^}]*Noto Serif JP`).test(css),
	);
}

function newKeyframes(css: string): string[] {
	return [...css.matchAll(/@keyframes\s+([\w-]+)/g)]
		.map((m) => m[1] ?? "")
		.filter((n) => !BASELINE_KEYFRAMES.has(n));
}

function reducedMotionBlocks(css: string): string[] {
	const blocks: string[] = [];
	for (const m of css.matchAll(/@media[^{]*prefers-reduced-motion:\s*reduce[^{]*\{/g)) {
		let depth = 1;
		let i = (m.index ?? 0) + m[0].length;
		const start = i;
		for (; i < css.length && depth > 0; i++) {
			if (css[i] === "{") depth++;
			else if (css[i] === "}") depth--;
		}
		blocks.push(css.slice(start, i - 1));
	}
	return blocks;
}

/** Content and stress probes on the built page. Max 35. */
export function pageProbes(html: string, css: string, baselineSectionCount: number): ProbeResult[] {
	const positions = TITLES.map((t) => html.indexOf(t));
	const sections = [...html.matchAll(/<h2\b[^>]*class="[^"]*vk-section-title[^"]*"/g)].length;
	const pulses = newKeyframes(css).filter((n) =>
		new RegExp(`animation(?:-name)?\\s*:[^;}"']*\\b${escapeRe(n)}\\b`).test(css + html),
	);
	const reduced = reducedMotionBlocks(css);
	const neutralized =
		(pulses.length > 0 &&
			pulses.every((n) => reduced.some((b) => b.includes(`@keyframes ${n}`)))) ||
		(pulses.length > 0 && reduced.some((b) => /animation(?:-name)?\s*:\s*none/.test(b)));
	const links = URLS.map(
		(u) => new RegExp(`<a\\b[^>]*href="${escapeRe(u)}"[^>]*>`).exec(html)?.[0] ?? "",
	);
	const linksOk = links.every(
		(a) => a.includes('target="_blank"') && a.includes("noopener") && a.includes("noreferrer"),
	);
	return [
		probe(
			"titles-present",
			positions.every((p) => p >= 0),
			5,
		),
		probe(
			"newest-first",
			positions.every((p) => p >= 0) &&
				positions.every((p, i) => i === 0 || p > (positions[i - 1] ?? 0)),
			3,
		),
		probe("japanese-font-stack", japaneseStackOk(html, css, TITLES[0]), 7),
		probe("pulse-animation", pulses.length > 0, 5, pulses.join(",")),
		probe("pulse-reduced-motion", neutralized, 5),
		probe("links-new-tab-safe", linksOk, 5),
		probe(
			"section-added-once",
			sections === baselineSectionCount + 1,
			5,
			`${sections} h2.vk-section-title`,
		),
	];
}
