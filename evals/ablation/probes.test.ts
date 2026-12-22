import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { designPoints, forbiddenTouched, pageProbes, TITLES, URLS } from "./probes.ts";
import { parseScores, readSession } from "./session.ts";

const section = (opts: {
	jpStyle?: string;
	beforeTitle?: string;
	rel?: string;
	keyframes?: string;
}) => {
	const html = `<h2 class="vk-section-title">A</h2><h2 class="vk-section-title">B</h2><h2 class="vk-section-title">C</h2>
<h2 class="vk-section-title">Writing</h2>
${TITLES.map(
	(t, i) =>
		`<a href="${URLS[i]}" target="_blank" rel="${opts.rel ?? "noopener noreferrer"}"><h3 ${i === 0 ? (opts.jpStyle ?? "") : ""}>${i === 0 ? (opts.beforeTitle ?? "") : ""}${t}</h3></a>`,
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
	it("checks the element around a title that has children before it", () => {
		const beforeTitle = `<span aria-hidden="true" class="dot"></span><span class="sr-only">New: </span><br>`;
		const points = (jpStyle: string, prefix = beforeTitle) => {
			const { html, css } = section({ jpStyle, beforeTitle: prefix });
			return byName(pageProbes(html, css, 3), "japanese-font-stack")?.points;
		};
		const serif = `style="font-family: 'Noto Serif JP', serif"`;
		const latin = `style="font-family: 'Cormorant SC', serif"`;
		assert.equal(points(serif), 7);
		assert.equal(points(latin), 0);
		assert.equal(points(latin, `<span ${serif}>New</span>`), 0);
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

describe("readSession", () => {
	const stdout = [
		{ type: "system", subtype: "init" },
		{ type: "assistant", message: { model: "model-x" } },
		{ type: "assistant", message: { model: "<synthetic>" } },
		{ type: "result", subtype: "success", is_error: false, result: "ok" },
	]
		.map((e) => JSON.stringify(e))
		.join("\n");

	it("reads a normal session", () => {
		assert.deepEqual(readSession({ status: 0, stdout }), {
			failure: null,
			models: ["model-x"],
			text: "ok",
		});
	});
	it("fails on a non-zero exit, a spawn error, or a missing or error result", () => {
		assert.match(readSession({ status: 1, stdout }).failure ?? "", /^exit 1/);
		assert.equal(
			readSession({ status: null, error: new Error("ETIMEDOUT"), stdout }).failure,
			"ETIMEDOUT",
		);
		assert.equal(readSession({ status: 0, stdout: "" }).failure, "no result event");
		const errored = JSON.stringify({ type: "result", subtype: "x", is_error: true });
		assert.equal(readSession({ status: 0, stdout: errored }).failure, "error result (x)");
	});
});

describe("parseScores", () => {
	it("clamps and rounds a complete reply", () => {
		assert.deepEqual(parseScores('scores: {"a": 7, "b": 2.6}', ["a", "b"]), { a: 5, b: 3 });
	});
	it("rejects a reply that would otherwise score zero", () => {
		for (const reply of ["", "no json", '{"a": 3}', '{"a": 3, "b": "4"}', "{broken}"])
			assert.equal(parseScores(reply, ["a", "b"]), null, reply);
	});
});
