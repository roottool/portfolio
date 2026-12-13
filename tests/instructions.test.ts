import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { danglingPathReferences, type Violation } from "../scripts/design-rules.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (p: string): boolean => fs.existsSync(path.join(ROOT, p));
const show = (vs: Violation[]): string =>
	vs.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.message}`).join("\n");

function clean(vs: Violation[]): void {
	assert.equal(vs.length, 0, `\n${show(vs)}`);
}

function flagged(vs: Violation[], rule: string): void {
	assert.ok(vs.length > 0, "expected the rule to fire on the bad fixture");
	assert.ok(vs.every((v) => v.rule === rule));
}

describe("agent-facing instructions", () => {
	const instructionFiles = ["AGENTS.md", "CLAUDE.md"].filter((f) =>
		fs.existsSync(path.join(ROOT, f)),
	);

	it("only points at paths that exist", () => {
		clean(instructionFiles.flatMap((f) => danglingPathReferences(f, read(f), exists)));
	});
	it("detects a dangling path reference", () => {
		flagged(
			danglingPathReferences(
				"AGENTS.md",
				"see `src/gone/Missing.astro` and `package.json`",
				exists,
			),
			"dangling-ref",
		);
	});

	// Prose is the most expensive and least verified kind of instruction. Anything that can be
	// a check belongs in scripts/design-rules.ts; raise this budget only after moving prose out.
	const BUDGET_BYTES = 3000;
	it(`keeps AGENTS.md within ${BUDGET_BYTES} bytes`, () => {
		assert.ok(fs.statSync(path.join(ROOT, "AGENTS.md")).size <= BUDGET_BYTES);
	});
});
