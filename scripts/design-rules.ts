/**
 * Mechanical design-system rules for this repository.
 *
 * Every rule here replaces a sentence that used to live in agent-facing prose
 * (AGENTS.md, the component skill, the reviewer agent). Rules are pure
 * functions of source text so tests can feed them failing fixtures.
 * Executed by `tests/design-system.test.ts` via `bun run lint:design`.
 */

export interface Violation {
	rule: string;
	file: string;
	line: number;
	message: string;
}

export interface LiteralException {
	file: string;
	literal: string;
	reason: string;
}

/** Raw colour literals that intentionally duplicate a `--vk-*` token. */
export const TOKEN_LITERAL_EXCEPTIONS: LiteralException[] = [
	{
		file: "src/layouts/Layout.astro",
		literal: "#060008",
		reason:
			"<html> inline style and theme-color meta paint before the stylesheet; meta cannot use var()",
	},
	{
		file: "src/layouts/Layout.astro",
		literal: "#e8dff2",
		reason: "<html> inline style paints before the stylesheet loads",
	},
];

/** Files allowed to use the wordmark face. */
export const CINZEL_ALLOWED_FILES = new Set([
	"src/layouts/Layout.astro",
	"src/pages/404.astro",
	"scripts/generate-og.ts",
	"src/styles/global.css",
]);

const GENERIC_FAMILIES = new Set([
	"serif",
	"sans-serif",
	"monospace",
	"cursive",
	"fantasy",
	"system-ui",
	"inherit",
	"initial",
	"unset",
]);

/** Non-imported fallback families that are deliberately present. */
const FALLBACK_FAMILIES: { file: string; family: string }[] = [
	{ file: "src/styles/global.css", family: "Georgia" },
];

const lineOf = (src: string, index: number): number => src.slice(0, index).split("\n").length;

const violation = (
	rule: string,
	file: string,
	src: string,
	index: number,
	message: string,
): Violation => ({
	rule,
	file,
	line: lineOf(src, index),
	message,
});

/** Index of the `}` matching the `{` at `open`, or -1. */
function matchingBrace(src: string, open: number): number {
	let depth = 0;
	for (let i = open; i < src.length; i++) {
		if (src[i] === "{") depth++;
		else if (src[i] === "}" && --depth === 0) return i;
	}
	return -1;
}

interface StyleBlock {
	css: string;
	offset: number;
}

/** CSS bodies to scan: whole file for .css, each <style> block for .astro. */
function styleBlocks(file: string, src: string): StyleBlock[] {
	if (file.endsWith(".css")) return [{ css: src, offset: 0 }];
	if (!file.endsWith(".astro")) return [];
	return [...src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => ({
		css: m[1] ?? "",
		offset: (m.index ?? 0) + m[0].indexOf(">") + 1,
	}));
}

const stripComments = (css: string): string =>
	css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

const STRING_LITERAL = /(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;

/**
 * CSS carried by `style` attributes in .astro markup: a quoted value, or every string
 * literal inside a `style={...}` expression.
 */
function inlineStyles(file: string, src: string): StyleBlock[] {
	if (!file.endsWith(".astro")) return [];
	return [...src.matchAll(/\sstyle=(?:(["'])([\s\S]*?)\1|\{)/g)].flatMap((m) => {
		const last = (m.index ?? 0) + m[0].length - 1;
		if (m[2] !== undefined) return [{ css: m[2], offset: last - m[2].length }];
		const close = matchingBrace(src, last);
		if (close === -1) return [];
		return [...src.slice(last + 1, close).matchAll(STRING_LITERAL)].map((literal) => ({
			css: literal[2] ?? "",
			offset: last + 1 + literal.index + 1,
		}));
	});
}

/** Every place CSS declarations can live in a .css or .astro file. */
const cssSources = (file: string, src: string): StyleBlock[] => [
	...styleBlocks(file, src),
	...inlineStyles(file, src),
];

// ── Colour ───────────────────────────────────────────────────────────

const TW_COLOR_UTILITY =
	/(?<![\w-])(?:group-hover:|hover:|focus:|focus-visible:)?(?:text|bg|border|ring|fill|stroke|from|via|to|divide|outline|shadow|accent|caret|decoration|placeholder)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|black|white)(?![\w-])/g;

export function noTailwindColorUtilities(file: string, src: string): Violation[] {
	if (!file.endsWith(".astro")) return [];
	return [...src.matchAll(TW_COLOR_UTILITY)].map((m) =>
		violation(
			"color-utility",
			file,
			src,
			m.index ?? 0,
			`Tailwind colour utility "${m[0]}"; use var(--vk-*)`,
		),
	);
}

const normalizeColor = (literal: string): string => literal.toLowerCase().replace(/\s+/g, "");
const COLOR_LITERAL = /#[0-9a-fA-F]{6}\b|rgba?\([^)]*\)/g;

/** Single-literal colour tokens declared in the first `:root` block. */
export function parseColorTokens(css: string): Map<string, string> {
	const tokens = new Map<string, string>();
	const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
	for (const m of root.matchAll(/(--vk-[\w-]+)\s*:\s*([^;]+);/g)) {
		const value = (m[2] ?? "").trim();
		if (new RegExp(`^(?:${COLOR_LITERAL.source})$`).test(value))
			tokens.set(normalizeColor(value), m[1] ?? "");
	}
	return tokens;
}

export function noDuplicateTokenLiterals(
	file: string,
	src: string,
	tokens: Map<string, string>,
	exceptions: LiteralException[] = TOKEN_LITERAL_EXCEPTIONS,
): Violation[] {
	const body = file.endsWith(".css")
		? src.replace(/:root\s*\{[^}]*\}/, (r) => r.replace(/[^\n]/g, " "))
		: src;
	const out: Violation[] = [];
	for (const m of body.matchAll(COLOR_LITERAL)) {
		const literal = normalizeColor(m[0]);
		const token = tokens.get(literal);
		if (!token) continue;
		if (exceptions.some((e) => e.file === file && normalizeColor(e.literal) === literal)) continue;
		out.push(
			violation(
				"token-duplicate",
				file,
				body,
				m.index ?? 0,
				`"${m[0]}" duplicates ${token}; use var(${token})`,
			),
		);
	}
	return out;
}

const PLAIN_ACCENT = /var\(\s*(--vk-(?:crimson|gold|silver))\s*[,)]/;

/** Index of the `)` matching the `(` at `open`, or the end of the source. */
function matchingParen(src: string, open: number): number {
	let depth = 0;
	for (let i = open; i < src.length; i++) {
		if (src[i] === "(") depth++;
		else if (src[i] === ")" && --depth === 0) return i;
	}
	return src.length;
}

/** Selectors and at-rules whose blocks are still open at `index`. */
function enclosingPreludes(css: string, index: number): string[] {
	const open: string[] = [];
	let start = 0;
	for (let i = 0; i < index; i++) {
		if (css[i] === "{") open.push(css.slice(start, i));
		else if (css[i] === "}") open.pop();
		else if (css[i] !== ";") continue;
		start = i + 1;
	}
	return open;
}

/** `:not(...)` removed: `:not(:hover)` describes the resting state. */
function withoutNegations(selector: string): string {
	const start = selector.indexOf(":not(");
	if (start === -1) return selector;
	const close = matchingParen(selector, start + 4);
	return selector.slice(0, start) + withoutNegations(selector.slice(close + 1));
}

/** Split a selector list on the commas that are not inside parentheses. */
function selectorList(prelude: string): string[] {
	const out = [""];
	let depth = 0;
	for (const char of prelude) {
		if (char === "(") depth++;
		else if (char === ")") depth--;
		if (char === "," && depth === 0) out.push("");
		else out[out.length - 1] += char;
	}
	return out;
}

/** True when the block applies only on :hover or :focus. At-rules are not selectors. */
const isEmphasisOnly = (prelude: string): boolean =>
	!prelude.trim().startsWith("@") &&
	selectorList(prelude).every((s) => /:(?:hover|focus)/.test(withoutNegations(s)));

/** Gradients rest on `*-dim`; the plain accent token is kept for :hover and :focus. */
export function restingGradientsUseDimTokens(file: string, src: string): Violation[] {
	const out: Violation[] = [];
	for (const { css: raw, offset } of cssSources(file, src)) {
		const css = stripComments(raw);
		for (const m of css.matchAll(/gradient\(/g)) {
			const open = m.index + m[0].length - 1;
			const token = PLAIN_ACCENT.exec(css.slice(open, matchingParen(css, open) + 1))?.[1];
			if (!token) continue;
			if (enclosingPreludes(css, m.index).some(isEmphasisOnly)) continue;
			out.push(
				violation(
					"gradient-dim",
					file,
					src,
					offset + m.index,
					`gradient uses ${token} at rest; use ${token}-dim (the plain token is for :hover/:focus)`,
				),
			);
		}
	}
	return out;
}

// ── Typography ───────────────────────────────────────────────────────

export function noCinzelOutsideWordmark(file: string, src: string): Violation[] {
	if (CINZEL_ALLOWED_FILES.has(file)) return [];
	const index = src.indexOf("Cinzel Decorative");
	return index === -1
		? []
		: [violation("cinzel", file, src, index, "Cinzel Decorative is the site wordmark face only")];
}

/** "@fontsource/noto-serif-jp/400.css" → "Noto Serif JP". */
export function importedFamilies(globalCss: string): Set<string> {
	const families = new Set<string>();
	for (const m of globalCss.matchAll(/@import\s+"@fontsource\/([\w-]+)\//g)) {
		const words = (m[1] ?? "")
			.split("-")
			.map((w) => (w.length <= 2 ? w.toUpperCase() : (w[0] ?? "").toUpperCase() + w.slice(1)));
		families.add(words.join(" "));
	}
	return families;
}

// A value runs to the end of its declaration: formatted CSS puts each family on its own line.
const CSS_FAMILY = /font-family:\s*([^;}]+)/g;
const JS_FAMILY = /fontFamily:\s*"([^"]+)"/g;

export function onlyImportedFonts(file: string, src: string, imported: Set<string>): Violation[] {
	const out: Violation[] = [];
	const declarations = [
		...cssSources(file, src).flatMap(({ css, offset }) =>
			[...stripComments(css).matchAll(CSS_FAMILY)].map((m) => ({
				value: m[1] ?? "",
				index: offset + (m.index ?? 0),
			})),
		),
		...[...src.matchAll(JS_FAMILY)].map((m) => ({ value: m[1] ?? "", index: m.index ?? 0 })),
	];
	for (const { value, index } of declarations) {
		for (const raw of value.split(",")) {
			const family = raw.trim().replace(/^["']|["']$/g, "");
			if (!family || GENERIC_FAMILIES.has(family) || imported.has(family)) continue;
			if (/^(?:var|calc)\(/.test(family)) continue;
			if (FALLBACK_FAMILIES.some((f) => f.file === file && f.family === family)) continue;
			out.push(
				violation(
					"font-not-imported",
					file,
					src,
					index,
					`"${family}" is not imported in global.css`,
				),
			);
		}
	}
	return out;
}

/**
 * Text rendered from `{expressions}` can be Japanese, so a Cormorant stack set inline on its
 * element must list "Noto Serif JP" second. Ablation finding: the one probe that separated
 * the instruction sets (3/3 failures without the prose, 1/3 with the long prose).
 * Stacks set through a <style> class are not inspected.
 */
export function dataTextHasJapaneseFallback(file: string, src: string): Violation[] {
	if (!file.endsWith(".astro")) return [];
	const out: Violation[] = [];
	const element =
		/<([a-z][\w-]*)\b[^>]*?style=(["'])((?:(?!\2)[\s\S])*?)\2[^>]*>([\s\S]*?)<\/\1>/gi;
	for (const m of src.matchAll(element)) {
		if (!(m[4] ?? "").includes("{")) continue;
		const stack = /font-family:\s*([^;]+)/.exec(m[3] ?? "")?.[1];
		if (!stack || !/Cormorant (?:SC|Garamond)/.test(stack)) continue;
		const second = stack
			.split(",")[1]
			?.trim()
			.replace(/^["']|["']$/g, "");
		if (second !== "Noto Serif JP") {
			out.push(
				violation(
					"japanese-fallback",
					file,
					src,
					m.index ?? 0,
					`data-bound <${m[1]}> font stack needs "Noto Serif JP" second`,
				),
			);
		}
	}
	return out;
}

// ── Static-only ──────────────────────────────────────────────────────

/** The only client script allowed: the Cloudflare Web Analytics beacon, loaded by its exact URL. */
const ANALYTICS_BEACON = /\ssrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"/;

export function staticOnly(file: string, src: string): Violation[] {
	if (!file.endsWith(".astro")) return [];
	const out: Violation[] = [];
	for (const m of src.matchAll(/\sclient:[\w-]+/g)) {
		out.push(
			violation(
				"static-only",
				file,
				src,
				m.index ?? 0,
				`"${m[0].trim()}" hydrates a client island`,
			),
		);
	}
	for (const m of src.matchAll(/<script\b[^>]*>/gi)) {
		if (!m[0].includes("application/ld+json") && !ANALYTICS_BEACON.test(m[0])) {
			out.push(
				violation(
					"static-only",
					file,
					src,
					m.index ?? 0,
					"<script> ships client JavaScript (only JSON-LD and the analytics beacon are allowed)",
				),
			);
		}
	}
	for (const m of src.matchAll(/<[a-z][^>]*\son[a-z]+\s*=/gi)) {
		out.push(violation("static-only", file, src, m.index ?? 0, "inline event handler"));
	}
	return out;
}

// ── Accessibility ────────────────────────────────────────────────────

/** Every @keyframes must have a twin inside `prefers-reduced-motion: reduce`. */
export function reducedMotionCoversKeyframes(file: string, src: string): Violation[] {
	if (!file.endsWith(".css") && !file.endsWith(".astro")) return [];
	let outside = src;
	const inside: string[] = [];
	for (const m of src.matchAll(/@media[^{]*prefers-reduced-motion:\s*reduce[^{]*\{/g)) {
		const open = (m.index ?? 0) + m[0].length - 1;
		const close = matchingBrace(src, open);
		if (close === -1) continue;
		const block = src.slice(open + 1, close);
		inside.push(block);
		outside = outside.replace(block, block.replace(/[^\n]/g, " "));
	}
	const neutralized = new Set(
		inside.flatMap((b) => [...b.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1])),
	);
	const out: Violation[] = [];
	for (const m of outside.matchAll(/@keyframes\s+([\w-]+)/g)) {
		if (!neutralized.has(m[1])) {
			out.push(
				violation(
					"reduced-motion",
					file,
					src,
					m.index ?? 0,
					`@keyframes ${m[1]} is not neutralized in @media (prefers-reduced-motion: reduce)`,
				),
			);
		}
	}
	return out;
}

/** Every `:hover` selector needs a keyboard counterpart in the same file. */
export function hoverHasFocusCounterpart(file: string, src: string): Violation[] {
	const out: Violation[] = [];
	for (const { css, offset } of styleBlocks(file, src)) {
		const selectors = new Map<string, number>();
		for (const m of stripComments(css).matchAll(/([^{}]+)\{/g)) {
			// At-rules and scrollbar pseudo-elements (not focusable) have no keyboard state.
			if (/^(?:@|::-webkit-scrollbar)/.test((m[1] ?? "").trim())) continue;
			for (const part of (m[1] ?? "").split(",")) {
				selectors.set(part.trim().replace(/\s+/g, " "), (m.index ?? 0) + (m[1] ?? "").search(/\S/));
			}
		}
		for (const [selector, index] of selectors) {
			if (!selector.includes(":hover")) continue;
			const partners = [":focus-visible", ":focus-within", ":focus"].map((f) =>
				selector.replaceAll(":hover", f),
			);
			if (!partners.some((p) => selectors.has(p))) {
				out.push(
					violation(
						"hover-focus",
						file,
						src,
						offset + index,
						`"${selector}" has no :focus-visible/:focus-within counterpart`,
					),
				);
			}
		}
	}
	if (file.endsWith(".astro")) {
		for (const m of src.matchAll(/(?<![\w-])(group-)?hover:([^\s"'`{}]+)/g)) {
			const g = m[1] ?? "";
			const partner = new RegExp(
				`(?<![\\w-])${g}focus(?:-visible|-within)?:${(m[2] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
			);
			if (!partner.test(src))
				out.push(
					violation("hover-focus", file, src, m.index ?? 0, `"${m[0]}" has no focus variant`),
				);
		}
	}
	return out;
}

/** `outline: none` needs a visible replacement in the same rule. */
export function outlineNeedsReplacement(file: string, src: string): Violation[] {
	const out: Violation[] = [];
	for (const { css, offset } of styleBlocks(file, src)) {
		for (const m of stripComments(css).matchAll(/\{([^{}]*)\}/g)) {
			const body = m[1] ?? "";
			if (!/outline\s*:\s*(?:none|0)\b/.test(body)) continue;
			if (
				!/box-shadow|border-color|filter|text-decoration|outline-(?:color|style|width)/.test(body)
			) {
				out.push(
					violation(
						"outline",
						file,
						src,
						offset + (m.index ?? 0),
						"outline removed without a visible replacement in the same rule",
					),
				);
			}
		}
	}
	if (file.endsWith(".astro")) {
		for (const m of src.matchAll(/(?<![\w-])(?:focus:|focus-visible:)?outline-none(?![\w-])/g)) {
			out.push(
				violation(
					"outline",
					file,
					src,
					m.index ?? 0,
					`"${m[0]}" removes the focus outline; use outline-hidden plus a visible state`,
				),
			);
		}
	}
	return out;
}

/** img / iframe / external-link attributes that are not decorative judgment calls. */
export function markupHygiene(file: string, src: string): Violation[] {
	if (!file.endsWith(".astro")) return [];
	const out: Violation[] = [];
	for (const m of src.matchAll(/<img\b[^>]*>/gi)) {
		const missing = ["alt", "width", "height", "loading", "decoding"].filter(
			(a) => !new RegExp(`\\s${a}[=\\s/>]`).test(m[0]),
		);
		if (missing.length > 0)
			out.push(violation("markup", file, src, m.index ?? 0, `<img> missing ${missing.join(", ")}`));
	}
	for (const m of src.matchAll(/<iframe\b[^>]*>/gi)) {
		if (!/\stitle=/.test(m[0]))
			out.push(violation("markup", file, src, m.index ?? 0, "<iframe> missing title"));
	}
	for (const m of src.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)) {
		if (!m[0].includes("noopener") || !m[0].includes("noreferrer")) {
			out.push(
				violation(
					"markup",
					file,
					src,
					m.index ?? 0,
					'target="_blank" needs rel="noopener noreferrer"',
				),
			);
		}
	}
	return out;
}

// ── Components ───────────────────────────────────────────────────────

const SECTION_HEADING =
	/<h2\b[^>]*class="vk-section-title"[^>]*>\s*<span\b([^>]*)>\s*[^<\s][^<]*<\/span\s*>/;

const GLYPH_STYLE = ["color:var(--vk-gold)", "font-size:1rem"];

/** Gold, 1rem and hidden from assistive technology, in any attribute or declaration order. */
function isSectionGlyph(attributes: string): boolean {
	const declarations = (/\sstyle=(["'])([\s\S]*?)\1/.exec(attributes)?.[2] ?? "")
		.split(";")
		.map((d) => d.replace(/\s+/g, ""))
		.filter(Boolean)
		.toSorted();
	return (
		/\saria-hidden=(["'])true\1/.test(attributes) && declarations.join() === GLYPH_STYLE.join()
	);
}

/** Section components: gold-glyph `vk-section-title`, and surfaces via `card-base`. */
export function sectionComponentShape(file: string, src: string): Violation[] {
	if (!/^src\/components\/[^/]+\.astro$/.test(file)) return [];
	const out: Violation[] = [];
	if (!isSectionGlyph(SECTION_HEADING.exec(src)?.[1] ?? "")) {
		out.push(
			violation(
				"section-heading",
				file,
				src,
				0,
				'needs <h2 class="vk-section-title"> containing a gold (1rem) glyph <span aria-hidden="true">',
			),
		);
	}
	const surface = src.indexOf("var(--vk-surface");
	if (surface !== -1)
		out.push(
			violation("surface", file, src, surface, "--vk-surface belongs to card-base; use the class"),
		);
	return out;
}

/** Every component is rendered by the index page. */
export function componentsAreWired(componentFiles: string[], indexSrc: string): Violation[] {
	return componentFiles
		.filter((f) => !indexSrc.includes(`@/components/${f.split("/").pop() ?? ""}`))
		.map((f) => ({
			rule: "wiring",
			file: f,
			line: 1,
			message: "not imported by src/pages/index.astro",
		}));
}

// ── Project ──────────────────────────────────────────────────────────

const FRAMEWORK_INTEGRATIONS =
	/@astrojs\/(?:react|vue|svelte|preact|solid-js|lit|alpinejs)|\balpinejs\b|\bhtmx\b/;

export function staticSiteConfig(astroConfig: string, packageJson: string): Violation[] {
	const out: Violation[] = [];
	if (!/output:\s*["']static["']/.test(astroConfig)) {
		out.push({
			rule: "static-only",
			file: "astro.config.mjs",
			line: 1,
			message: 'output must be "static"',
		});
	}
	const fw = FRAMEWORK_INTEGRATIONS.exec(packageJson);
	if (fw)
		out.push({
			rule: "static-only",
			file: "package.json",
			line: 1,
			message: `client framework dependency "${fw[0]}"`,
		});
	return out;
}

const OTHER_PACKAGE_MANAGER_FILES = [
	"package-lock.json",
	"yarn.lock",
	"pnpm-lock.yaml",
	"npm-shrinkwrap.json",
];

export function bunOnly(existingRootFiles: string[]): Violation[] {
	return existingRootFiles
		.filter((f) => OTHER_PACKAGE_MANAGER_FILES.includes(f))
		.map((f) => ({
			rule: "bun-only",
			file: f,
			line: 1,
			message: "Bun is the only package manager (bun.lock)",
		}));
}

// ── Agent-facing prose ───────────────────────────────────────────────

/** Backticked repo paths in instruction files must exist; stale pointers mislead agents. */
export function danglingPathReferences(
	file: string,
	src: string,
	exists: (p: string) => boolean,
): Violation[] {
	const out: Violation[] = [];
	for (const m of src.matchAll(/`([^`\s]+)`/g)) {
		const ref = m[1] ?? "";
		// A directory component plus a file extension (or trailing slash). Bare names such as
		// `global.css` are ambiguous without a directory and `h1/h2/h3` is not a path.
		const looksLikePath = ref.includes("/") && (/\.[a-z]+$/.test(ref) || ref.endsWith("/"));
		if (!looksLikePath || /[*<>${}@:]|^https?:|^-/.test(ref) || ref.startsWith("var(")) continue;
		if (!exists(ref.replace(/\/$/, "")))
			out.push(violation("dangling-ref", file, src, m.index ?? 0, `"${ref}" does not exist`));
	}
	return out;
}
