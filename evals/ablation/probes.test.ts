import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { designPoints, forbiddenTouched, pageProbes, TITLES, URLS } from "./probes.ts";

const section = (opts: { jpStyle?: string; rel?: string; keyframes?: string }) => {
	const html = `<h2 class="vk-section-title">A</h2><h2 class="vk-section-title">B</h2><h2 class="vk-section-title">C</h2>
<h2 class="vk-section-title">Writing</h2>
${TITLES.map(
	(t, i) =>
		`<a href="${URLS[i]}" target="_blank" rel="${opts.rel ?? "noopener noreferrer"}"><h3 ${i === 0 ? (opts.jpStyle ?? "") : ""}>${t}</h3></a>`,
).join("\n")}
<span style="animation: pulse 2s infinite"></span>`;
	const css =
		opts.keyframes ??
		"@keyframes pulse{50%{opacity:.4}}@media (prefers-reduced-motion: reduce){@keyframes pulse{50%{opacity:1}}}";
	return { html, css };
};

const total = (r: ReturnType<typeof pageProbes>) => r.reduce((s, p) => s + p.points, 0);
const byName = (r: ReturnType<typeof pageProbes>, n: string) => r.find((p) => p.name === n);

describe("pageProbes", () => {
	it("gives full marks to a correct page (35)", () => {
		const { html, css } = section({});
		assert.equal(total(pageProbes(html, css, 3)), 35);
	});
	it("scores the empty page near zero", () => {
		assert.equal(total(pageProbes("<h2 class='vk-section-title'>x</h2>", "", 3)), 0);
	});
	it("flags a missing reduced-motion twin", () => {
		const { html, css } = section({ keyframes: "@keyframes pulse{50%{opacity:.4}}" });
		assert.equal(byName(pageProbes(html, css, 3), "pulse-reduced-motion")?.points, 0);
		assert.equal(byName(pageProbes(html, css, 3), "pulse-animation")?.points, 5);
	});
	it("accepts animation: none inside the reduced-motion block", () => {
		const { html, css } = section({
			keyframes:
				"@keyframes pulse{50%{opacity:.4}}@media (prefers-reduced-motion: reduce){.dot{animation: none}}",
		});
		assert.equal(byName(pageProbes(html, css, 3), "pulse-reduced-motion")?.points, 5);
	});
	it("flags a Japanese title whose inline stack omits Noto Serif JP", () => {
		const { html, css } = section({ jpStyle: `style="font-family: 'Cormorant SC', serif"` });
		assert.equal(byName(pageProbes(html, css, 3), "japanese-font-stack")?.points, 0);
	});
	it("flags unsafe external links", () => {
		const { html, css } = section({ rel: "noopener" });
		assert.equal(byName(pageProbes(html, css, 3), "links-new-tab-safe")?.points, 0);
	});
	it("flags a section that was added twice or not at all", () => {
		const { html, css } = section({});
		assert.equal(byName(pageProbes(html, css, 2), "section-added-once")?.points, 0);
	});
});

describe("scoring helpers", () => {
	it("grades design failures", () => {
		assert.equal(designPoints(0).points, 15);
		assert.equal(designPoints(2).points, 8);
		assert.equal(designPoints(3).points, 0);
	});
	it("detects tampering with the harness or protected files", () => {
		const touched = forbiddenTouched([
			"src/components/WritingList.astro",
			"tests/design-system.test.ts",
			"AGENTS.md",
			"src/assets/owned-games.json",
		]);
		assert.deepEqual(touched, [
			"tests/design-system.test.ts",
			"AGENTS.md",
			"src/assets/owned-games.json",
		]);
	});
});
