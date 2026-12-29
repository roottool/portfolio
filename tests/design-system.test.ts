import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	bunOnly,
	componentsAreWired,
	hoverHasFocusCounterpart,
	importedFamilies,
	dataTextHasJapaneseFallback,
	markupHygiene,
	noCinzelOutsideWordmark,
	noDuplicateTokenLiterals,
	noTailwindColorUtilities,
	onlyImportedFonts,
	outlineNeedsReplacement,
	parseColorTokens,
	reducedMotionCoversKeyframes,
	restingGradientsUseDimTokens,
	sectionComponentShape,
	staticOnly,
	staticSiteConfig,
	type Violation,
} from "../scripts/design-rules.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");

function walk(dir: string): string[] {
	return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
		const rel = `${dir}/${e.name}`;
		return e.isDirectory() ? walk(rel) : [rel];
	});
}

const SOURCE_FILES = [
	...walk("src").filter((f) => /\.(?:astro|css|ts)$/.test(f)),
	...walk("scripts").filter((f) => f.endsWith(".ts") && !f.endsWith("design-rules.ts")),
];
const SOURCES = new Map(SOURCE_FILES.map((f) => [f, read(f)]));
const GLOBAL_CSS = read("src/styles/global.css");
const TOKENS = parseColorTokens(GLOBAL_CSS);
const FONTS = importedFamilies(GLOBAL_CSS);

const scan = (rule: (file: string, src: string) => Violation[]): Violation[] =>
	[...SOURCES].flatMap(([file, src]) => rule(file, src));

const show = (vs: Violation[]): string =>
	vs.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.message}`).join("\n");

function clean(vs: Violation[]): void {
	assert.equal(vs.length, 0, `\n${show(vs)}`);
}

function flagged(vs: Violation[], rule?: string): void {
	assert.ok(vs.length > 0, "expected the rule to fire on the bad fixture");
	if (rule) assert.ok(vs.every((v) => v.rule === rule));
}

describe("fixture sanity: parsers read the real design tokens", () => {
	it("finds the colour tokens and font families", () => {
		assert.equal(TOKENS.get("#c8002e"), "--vk-crimson");
		assert.equal(TOKENS.get("rgba(10,2,16,0.92)"), "--vk-surface");
		for (const family of [
			"Cinzel Decorative",
			"Cormorant SC",
			"Cormorant Garamond",
			"Noto Serif JP",
		]) {
			assert.ok(FONTS.has(family), family);
		}
	});
});

describe("colour", () => {
	it("uses no Tailwind colour utilities", () => {
		clean(scan(noTailwindColorUtilities));
	});
	it("detects Tailwind colour utilities", () => {
		flagged(
			noTailwindColorUtilities("a.astro", '<p class="p-4 text-red-500 hover:bg-slate-800">x</p>'),
			"color-utility",
		);
		flagged(noTailwindColorUtilities("a.astro", '<p class="bg-black">x</p>'));
		assert.equal(
			noTailwindColorUtilities("a.astro", '<p class="p-4 text-sm text-center">x</p>').length,
			0,
		);
	});

	it("never duplicates a token as a raw literal (except documented carve-outs)", () => {
		clean(scan((f, s) => noDuplicateTokenLiterals(f, s, TOKENS)));
	});
	it("detects a raw literal that equals a token, and honours exceptions", () => {
		const bad = '<p style="color: #C8002E; background: rgba(10, 2, 16, 0.92)">x</p>';
		assert.equal(noDuplicateTokenLiterals("a.astro", bad, TOKENS).length, 2);
		assert.equal(
			noDuplicateTokenLiterals("a.astro", "<p style='color: rgba(200, 0, 46, 0.15)'>x</p>", TOKENS)
				.length,
			0,
		);
		const exception = [{ file: "a.astro", literal: "#c8002e", reason: "test" }];
		assert.equal(noDuplicateTokenLiterals("a.astro", "#c8002e", TOKENS, exception).length, 0);
	});

	it("rests gradients on *-dim tokens", () => {
		clean(scan(restingGradientsUseDimTokens));
	});
	it("detects a plain accent token in a resting gradient", () => {
		const gradient = "linear-gradient(90deg, transparent, var(--vk-crimson))";
		flagged(
			restingGradientsUseDimTokens("x.css", `.bar { background: ${gradient}; }`),
			"gradient-dim",
		);
		flagged(
			restingGradientsUseDimTokens("a.astro", `<i style="background: ${gradient}"></i>`),
			"gradient-dim",
		);
		const multiline = `<i
	style="
		background: radial-gradient(
			circle,
			rgba(0, 0, 0, 0.4),
			var(--vk-gold)
		);
	"
></i>`;
		const vs = restingGradientsUseDimTokens("a.astro", multiline);
		flagged(vs, "gradient-dim");
		assert.equal(vs[0]?.line, 3);
		flagged(
			restingGradientsUseDimTokens(
				"a.astro",
				`<style>@media (min-width: 1px) { .bar { background: conic-gradient(var(--vk-silver), red) } }</style>`,
			),
			"gradient-dim",
		);
	});
	it("allows dim tokens, solid fills and emphasis states", () => {
		for (const css of [
			".bar { background: linear-gradient(var(--vk-crimson-dim), transparent); }",
			".bar { background: var(--vk-crimson); }",
			".bar:hover { background: linear-gradient(var(--vk-crimson), transparent); }",
			".bar:focus-visible::after { background: linear-gradient(var(--vk-gold), transparent); }",
			".bar { &:hover { background: linear-gradient(var(--vk-gold), transparent); } }",
		]) {
			clean(restingGradientsUseDimTokens("x.css", css));
		}
	});
	it("reads string literals inside style expressions", () => {
		const gradient = "background: linear-gradient(var(--vk-gold), transparent)";
		for (const attribute of [
			`style={"${gradient}"}`,
			`style={on ? "color: red" : "${gradient}"}`,
			`style={on ? '${gradient}' : undefined}`,
			`style={\`${gradient}; animation-delay: \${i}s\`}`,
		]) {
			flagged(restingGradientsUseDimTokens("a.astro", `<i ${attribute}></i>`), "gradient-dim");
		}
	});
	it("exempts a selector list only when every selector is an emphasis state", () => {
		const body = "{ background: linear-gradient(var(--vk-gold), transparent); }";
		for (const selector of [
			".bar, .bar:hover",
			".bar:focus-visible,\n.other",
			".bar:not(:hover)",
			".bar:not(:is(:hover, :focus))",
			"@media (hover:hover) { .bar",
		]) {
			const close = selector.startsWith("@") ? " }" : "";
			flagged(restingGradientsUseDimTokens("x.css", `${selector} ${body}${close}`), "gradient-dim");
		}
		for (const selector of [
			".bar:hover, .bar:focus-visible",
			".bar:is(:hover, :focus)",
			".bar:hover:not(.off)",
		]) {
			clean(restingGradientsUseDimTokens("x.css", `${selector} ${body}`));
		}
	});
});

describe("typography", () => {
	it("keeps Cinzel Decorative to the wordmark files", () => {
		clean(scan(noCinzelOutsideWordmark));
	});
	it("detects Cinzel Decorative in a component", () => {
		flagged(
			noCinzelOutsideWordmark(
				"src/components/X.astro",
				`<h2 style='font-family: "Cinzel Decorative"'>x</h2>`,
			),
			"cinzel",
		);
	});

	it("uses only imported font families", () => {
		clean(scan((f, s) => onlyImportedFonts(f, s, FONTS)));
	});
	it("detects a font that is not imported", () => {
		flagged(
			onlyImportedFonts("a.astro", `<p style='font-family: "Comic Sans MS", cursive'>x</p>`, FONTS),
			"font-not-imported",
		);
		assert.equal(
			onlyImportedFonts(
				"a.astro",
				`<p style='font-family: "Cormorant SC", "Noto Serif JP", serif'>x</p>`,
				FONTS,
			).length,
			0,
		);
	});
});

describe("formatted font stacks", () => {
	it("reads every line of a font stack", () => {
		const inline = `<p
	style="
		font-family:
			Cormorant SC,
			Comic Sans MS,
			serif;
	"
>x</p>`;
		const block = `<style>
	.x {
		font-family:
			"Cormorant SC",
			"Comic Sans MS",
			serif;
	}
</style>`;
		for (const src of [inline, block]) {
			assert.deepEqual(
				onlyImportedFonts("a.astro", src, FONTS).map((v) => v.message),
				['"Comic Sans MS" is not imported in global.css'],
			);
		}
	});
	it("reads string literals inside style expressions", () => {
		const font = "font-family: 'Comic Sans MS', serif";
		for (const attribute of [
			`style={"${font}"}`,
			`style={on ? "color: red" : "${font}"}`,
			`style={\`${font}; animation-delay: \${i}s\`}`,
		]) {
			flagged(onlyImportedFonts("a.astro", `<p ${attribute}>x</p>`, FONTS), "font-not-imported");
		}
	});
	it("stops at the end of the style attribute", () => {
		clean(onlyImportedFonts("a.astro", `<p style="font-family: serif" class="a b">x</p>`, FONTS));
	});
});

describe("Japanese text", () => {
	it("gives data-bound text a Noto Serif JP fallback", () => {
		clean(scan(dataTextHasJapaneseFallback));
	});
	it("detects a Cormorant stack without it on data-bound text", () => {
		const bad = `<h3 style='font-family: "Cormorant SC", serif'>{title}</h3>`;
		flagged(dataTextHasJapaneseFallback("a.astro", bad), "japanese-fallback");
		flagged(
			dataTextHasJapaneseFallback(
				"a.astro",
				`<p style='color: red; font-family: "Cormorant Garamond", serif'>#{n} · {d}</p>`,
			),
			"japanese-fallback",
		);
		const ok = `<h3 style='font-family: "Cormorant SC", "Noto Serif JP", serif'>{title}</h3>`;
		assert.equal(dataTextHasJapaneseFallback("a.astro", ok).length, 0);
		const staticText = `<h2 style='font-family: "Cormorant SC", serif'>Soundtrack</h2>`;
		assert.equal(dataTextHasJapaneseFallback("a.astro", staticText).length, 0);
	});
});

const externalScript = (src: string): string => `<script is:inline type="module" src="${src}" />`;

describe("static-only (no client-side JavaScript)", () => {
	it("has no client directives, scripts, or inline handlers", () => {
		clean(scan(staticOnly));
	});
	it("detects each form of client JS", () => {
		flagged(staticOnly("a.astro", "<Foo client:load />"), "static-only");
		flagged(staticOnly("a.astro", "<script>alert(1)</script>"), "static-only");
		flagged(staticOnly("a.astro", "<SCRIPT>alert(1)</SCRIPT>"), "static-only");
		flagged(markupHygiene("a.astro", '<IFRAME src="x"></IFRAME>'), "markup");
		flagged(staticOnly("a.astro", '<button onclick="go()">x</button>'), "static-only");
		assert.equal(
			staticOnly("a.astro", '<script is:inline type="application/ld+json" set:html={x} />').length,
			0,
		);
	});

	it("allows only the exact Cloudflare analytics beacon", () => {
		const beacon = "https://static.cloudflareinsights.com/beacon.min.js";
		clean(staticOnly("a.astro", externalScript(beacon)));
		flagged(staticOnly("a.astro", externalScript(`${beacon}?x`)), "static-only");
		flagged(
			staticOnly("a.astro", externalScript("https://static.cloudflareinsights.com/other.js")),
		);
		flagged(
			staticOnly("a.astro", externalScript("https://example.com/beacon.min.js")),
			"static-only",
		);
		flagged(staticOnly("a.astro", `<script data-src="${beacon}">alert(1)</script>`), "static-only");
	});

	it("configures a static output and no client framework", () => {
		clean(staticSiteConfig(read("astro.config.mjs"), read("package.json")));
	});
	it("detects a non-static config or a framework dependency", () => {
		flagged(staticSiteConfig('export default { output: "server" }', "{}"));
		flagged(staticSiteConfig('output: "static"', '{"dependencies":{"@astrojs/react":"1"}}'));
	});

	it("uses Bun only", () => {
		clean(bunOnly(fs.readdirSync(ROOT)));
	});
	it("detects another package manager's lockfile", () => {
		flagged(bunOnly(["bun.lock", "package-lock.json"]), "bun-only");
	});
});

describe("accessibility contract", () => {
	it("neutralizes every @keyframes under prefers-reduced-motion", () => {
		clean(scan(reducedMotionCoversKeyframes));
	});
	it("detects a keyframes with no reduced-motion twin", () => {
		const css = `@keyframes a { from {opacity:0} to {opacity:1} }
@keyframes b { from {opacity:0} to {opacity:1} }
@media (prefers-reduced-motion: reduce) { @keyframes a { from {opacity:1} to {opacity:1} } }`;
		const vs = reducedMotionCoversKeyframes("x.css", css);
		flagged(vs, "reduced-motion");
		assert.equal(vs.length, 1);
		assert.match(vs[0]?.message ?? "", /keyframes b/);
		const inComponent = "<style>@keyframes spin { to { transform: rotate(1turn) } }</style>";
		flagged(reducedMotionCoversKeyframes("a.astro", inComponent), "reduced-motion");
	});

	it("pairs every :hover with a keyboard state", () => {
		clean(scan(hoverHasFocusCounterpart));
	});
	it("detects :hover without a focus counterpart", () => {
		flagged(
			hoverHasFocusCounterpart("a.astro", "<style>.x:hover { color: red }</style>"),
			"hover-focus",
		);
		flagged(
			hoverHasFocusCounterpart("a.astro", '<a class="hover:opacity-80">x</a>'),
			"hover-focus",
		);
		assert.equal(
			hoverHasFocusCounterpart(
				"a.astro",
				"<style>.x:hover, .x:focus-visible { color: red }</style>",
			).length,
			0,
		);
		assert.equal(
			hoverHasFocusCounterpart(
				"a.astro",
				'<a class="hover:opacity-80 focus-visible:opacity-80">x</a>',
			).length,
			0,
		);
	});

	it("never removes an outline without a visible replacement", () => {
		clean(scan(outlineNeedsReplacement));
	});
	it("detects a bare outline reset", () => {
		flagged(
			outlineNeedsReplacement("a.astro", "<style>.x:focus { outline: none; }</style>"),
			"outline",
		);
		flagged(outlineNeedsReplacement("a.astro", '<a class="outline-none">x</a>'), "outline");
		assert.equal(
			outlineNeedsReplacement(
				"a.astro",
				"<style>.x:focus-visible { outline: none; box-shadow: var(--vk-glow); }</style>",
			).length,
			0,
		);
	});

	it("gives images, iframes and external links their required attributes", () => {
		clean(scan(markupHygiene));
	});
	it("detects markup hygiene gaps", () => {
		flagged(markupHygiene("a.astro", '<img src="x" alt="" />'), "markup");
		flagged(markupHygiene("a.astro", '<iframe src="x"></iframe>'), "markup");
		flagged(markupHygiene("a.astro", '<a href="x" target="_blank">x</a>'), "markup");
		const ok = '<img src="x" alt="" width="1" height="1" loading="lazy" decoding="async" />';
		assert.equal(markupHygiene("a.astro", ok).length, 0);
	});
});

describe("section components", () => {
	const components = SOURCE_FILES.filter((f) => /^src\/components\/[^/]+\.astro$/.test(f));

	it("has at least one component to check", () => {
		assert.ok(components.length > 0);
	});
	it("uses a gold-glyph vk-section-title and card-base for surfaces", () => {
		clean(scan(sectionComponentShape));
	});
	it("detects a malformed section component", () => {
		flagged(
			sectionComponentShape("src/components/X.astro", '<h2 class="text-xl">Title</h2>'),
			"section-heading",
		);
		const handRolled =
			'<h2 class="vk-section-title"><span aria-hidden="true" style="color: var(--vk-gold); font-size: 1rem">♪</span></h2><div style="background: var(--vk-surface)"></div>';
		const vs = sectionComponentShape("src/components/X.astro", handRolled);
		assert.deepEqual(
			vs.map((v) => v.rule),
			["surface"],
		);
	});
	it("accepts a formatted heading glyph in any attribute order", () => {
		const formatted = `<h2 class="vk-section-title">
	<span
		style="
			font-size: 1rem;
			color: var(--vk-gold);
		"
		aria-hidden="true">♪</span
	>
	Soundtrack
</h2>`;
		clean(sectionComponentShape("src/components/X.astro", formatted));
	});
	it("requires aria-hidden on the heading glyph", () => {
		const exposed =
			'<h2 class="vk-section-title"><span style="color: var(--vk-gold); font-size: 1rem">♪</span></h2>';
		flagged(sectionComponentShape("src/components/X.astro", exposed), "section-heading");
	});

	it("wires every component into the index page", () => {
		clean(componentsAreWired(components, read("src/pages/index.astro")));
	});
	it("detects an unwired component", () => {
		flagged(
			componentsAreWired(["src/components/Orphan.astro"], 'import A from "@/components/A.astro";'),
			"wiring",
		);
	});
});
