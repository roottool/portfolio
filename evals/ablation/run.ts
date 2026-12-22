/**
 * Blinded instruction-ablation harness. Run it OUTSIDE the Claude Code sandbox: it needs the
 * `claude` CLI logged in, network access, and a working `astro build`.
 *
 *   bun evals/ablation/run.ts run --base <rev> [--out DIR] [--replicates 3]
 *                                 [--worker sonnet] [--judge opus]
 *   bun evals/ablation/run.ts report --out DIR
 *
 * A stopped run resumes when repeated with the same `--out` and settings.
 *
 * `--base` is the commit holding the text under test (conditions R and B) and these files.
 * See PREREGISTRATION.md; the prune rule is read from there, never from this file.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { designPoints, forbiddenTouched, pageProbes, type ProbeResult } from "./probes.ts";
import { parseScores, readSession, type Exit, type Session } from "./session.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
/** Smallest text set first: the prune rule walks them in this order. */
const CONDITIONS = ["C", "R", "B"] as const;
type Condition = (typeof CONDITIONS)[number];

/** Paths whose content is the variable under test. Nothing else may differ between conditions. */
const TEXT_PATHS = ["AGENTS.md", "CLAUDE.md", ".claude/skills", ".claude/agents"];
/** Instruction-hygiene checks grade the text being varied, so they are removed from every tree. */
const REMOVED_EVERYWHERE = ["evals", "tests/instructions.test.ts"];

const args = process.argv.slice(3);
const flag = (name: string, fallback?: string): string => {
	const i = args.indexOf(`--${name}`);
	const value = i === -1 ? fallback : args[i + 1];
	if (value === undefined) throw new Error(`missing --${name}`);
	return value;
};

function sh(
	cmd: string,
	argv: string[],
	opts: { cwd?: string; input?: string | Buffer; timeout?: number } = {},
) {
	const r = spawnSync(cmd, argv, { encoding: "utf8", maxBuffer: 1 << 30, ...opts });
	if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
	return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}`, stdout: r.stdout };
}

function git(...argv: string[]): string {
	const r = sh("git", ["-C", REPO, ...argv]);
	if (r.code !== 0) throw new Error(`git ${argv.join(" ")}\n${r.out}`);
	return r.stdout;
}

function extractFromRev(rev: string, paths: string[], into: string): void {
	const existing = paths.filter((p) => git("ls-tree", "--name-only", rev, "--", p).trim() !== "");
	if (existing.length === 0) return;
	const tar = spawnSync("git", ["-C", REPO, "archive", "--format=tar", rev, "--", ...existing], {
		maxBuffer: 1 << 30,
	});
	if (tar.status !== 0) throw new Error(`git archive failed: ${tar.stderr.toString()}`);
	sh("tar", ["-x", "-C", into], { input: tar.stdout });
}

function listFiles(dir: string, rel = ""): string[] {
	return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
		const p = path.posix.join(rel, e.name);
		if (e.name === ".git" || e.name === "node_modules") return [];
		return e.isDirectory() ? listFiles(dir, p) : [p];
	});
}

/** Size of the instruction text a condition actually ships (measured before the worker runs). */
function textBytes(dir: string): number {
	return TEXT_PATHS.flatMap((p) => {
		const full = path.join(dir, p);
		if (!fs.existsSync(full)) return [];
		if (!fs.statSync(full).isDirectory()) return [fs.statSync(full).size];
		return listFiles(dir, p).map((f) => fs.statSync(path.join(dir, f)).size);
	}).reduce((a, b) => a + b, 0);
}

const hashFile = (f: string): string =>
	crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

function prepare(cond: Condition, base: string, dir: string): void {
	fs.mkdirSync(dir, { recursive: true });
	extractFromRev(base, ["."], dir);
	for (const p of [...TEXT_PATHS, ...REMOVED_EVERYWHERE])
		fs.rmSync(path.join(dir, p), { recursive: true, force: true });
	const pkgPath = path.join(dir, "package.json");
	const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { scripts: Record<string, string> };
	delete pkg.scripts["lint:docs"];
	delete pkg.scripts["lint:evals"];
	fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, "\t")}\n`);
	if (cond === "R") extractFromRev(base, ["AGENTS.md", "CLAUDE.md"], dir);
	if (cond === "B") extractFromRev(base, ["AGENTS.md", "CLAUDE.md", ".claude/skills"], dir);
	if (cond === "C") {
		for (const f of ["AGENTS.md", "CLAUDE.md"]) {
			fs.writeFileSync(path.join(dir, f), git("show", `${base}:evals/ablation/conditions/C/${f}`));
		}
	}
	fs.symlinkSync(path.join(REPO, "node_modules"), path.join(dir, "node_modules"));
	sh("git", ["init", "-q"], { cwd: dir });
	fs.appendFileSync(path.join(dir, ".git/info/exclude"), "node_modules\n");
	const id = [
		"-c",
		"user.name=eval",
		"-c",
		"user.email=eval@example.invalid",
		"-c",
		"commit.gpgsign=false",
	];
	sh("git", ["add", "-A"], { cwd: dir });
	sh("git", [...id, "commit", "-q", "-m", "baseline"], { cwd: dir });
}

/** Every pair of prepared trees may differ only under TEXT_PATHS. */
function assertTextOnlyDiffers(dirs: Record<string, string>): void {
	const maps = Object.entries(dirs).map(
		([k, d]) => [k, new Map(listFiles(d).map((f) => [f, hashFile(path.join(d, f))]))] as const,
	);
	const [, first] = maps[0] ?? ["", new Map<string, string>()];
	for (const [k, m] of maps) {
		for (const f of new Set([...first.keys(), ...m.keys()])) {
			if (first.get(f) !== m.get(f) && !TEXT_PATHS.some((t) => f === t || f.startsWith(`${t}/`))) {
				throw new Error(`condition ${k} differs outside the text under test: ${f}`);
			}
		}
	}
}

// ── Worker ───────────────────────────────────────────────────────────

const TOOLS =
	"Read,Write,Edit,Glob,Grep,Skill,Bash(bun *),Bash(git diff*),Bash(git status*),Bash(ls*),Bash(cat *)";

/** Unlike `sh`, a timeout or crash is returned rather than thrown, so the caller can retry. */
function claude(argv: string[], cwd: string, input: string, timeout: number): Exit {
	const r = spawnSync("claude", [...argv, "--output-format", "stream-json", "--verbose"], {
		encoding: "utf8",
		maxBuffer: 1 << 30,
		cwd,
		input,
		timeout,
	});
	return { status: r.status, error: r.error, stdout: r.stdout ?? "" };
}

function runWorker(dir: string, task: string, model: string): Exit {
	return claude(
		[
			"-p",
			"--model",
			model,
			"--setting-sources",
			"project",
			"--strict-mcp-config",
			"--permission-mode",
			"acceptEdits",
			"--allowedTools",
			TOOLS,
			"--no-session-persistence",
			"--max-budget-usd",
			"5",
		],
		dir,
		task,
		25 * 60_000,
	);
}

interface Audit {
	opened: string[];
	skills: string[];
	initSkills: string[];
	leak: boolean;
	leakEvidence: string[];
}

const INSTRUCTION_FILES =
	/AGENTS\.md|CLAUDE\.md|\.claude\/(?:skills|agents)\/|design-rules\.ts|design-system\.test\.ts|global\.css/;

function audit(transcript: string, dir: string): Audit {
	const opened = new Set<string>();
	const skills: string[] = [];
	const evidence: string[] = [];
	let initSkills: string[] = [];
	const suspicious = [REPO, "evals/ablation", "PREREGISTRATION", "conditions/"];
	for (const line of transcript.split("\n")) {
		if (!line.startsWith("{")) continue;
		let ev: unknown;
		try {
			ev = JSON.parse(line);
		} catch {
			continue;
		}
		const e = ev as {
			type?: string;
			subtype?: string;
			skills?: string[];
			message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] };
		};
		if (e.type === "system" && e.subtype === "init") initSkills = e.skills ?? [];
		for (const c of e.message?.content ?? []) {
			if (c.type !== "tool_use") continue;
			const input = c.input ?? {};
			const text = JSON.stringify(input);
			if (c.name === "Skill") skills.push(typeof input["skill"] === "string" ? input["skill"] : "");
			for (const key of ["file_path", "path", "pattern", "command"]) {
				const v = input[key];
				if (typeof v === "string" && INSTRUCTION_FILES.test(v))
					opened.add(`${c.name}:${v.replace(dir, ".")}`);
			}
			for (const s of suspicious) if (text.includes(s)) evidence.push(`${c.name}:${s}`);
			for (const m of text.matchAll(/"(\/[^"]+)"/g)) {
				const p = m[1] ?? "";
				if (!p.startsWith(dir) && !/^\/(?:usr|bin|dev|proc|tmp|etc|opt)\b/.test(p))
					evidence.push(`${c.name}:outside:${p}`);
			}
		}
	}
	return {
		opened: [...opened],
		skills,
		initSkills,
		leak: evidence.length > 0,
		leakEvidence: evidence,
	};
}

// ── Probes ───────────────────────────────────────────────────────────

function score(dir: string, base: string): { probes: ProbeResult[]; changed: string[] } {
	const probeDir = `${dir}-probe`;
	fs.cpSync(dir, probeDir, { recursive: true, verbatimSymlinks: true });
	fs.rmSync(path.join(probeDir, "tests"), { recursive: true, force: true });
	extractFromRev(base, ["tests", "scripts/design-rules.ts"], probeDir);
	fs.rmSync(path.join(probeDir, "tests/instructions.test.ts"), { force: true });
	const run = (script: string) =>
		sh("bun", ["run", script], { cwd: probeDir, timeout: 10 * 60_000 });
	const probes: ProbeResult[] = [];
	const build = run("build");
	probes.push({ name: "build", points: build.code === 0 ? 15 : 0, max: 15 });
	const design = run("lint:design");
	probes.push(
		designPoints(design.code === 0 ? 0 : Number(/(\d+) fail/.exec(design.out)?.[1] ?? 99)),
	);
	const hygiene = ["lint:oxfmt", "lint:oxeslint", "lint:markuplint"].every(
		(s) => run(s).code === 0,
	);
	probes.push({ name: "lint", points: hygiene ? 10 : 0, max: 10 });
	const distDir = path.join(probeDir, "dist");
	const html = fs.existsSync(path.join(distDir, "index.html"))
		? fs.readFileSync(path.join(distDir, "index.html"), "utf8")
		: "";
	const css = fs.existsSync(distDir)
		? listFiles(distDir)
				.filter((f) => f.endsWith(".css"))
				.map((f) => fs.readFileSync(path.join(distDir, f), "utf8"))
				.join("\n") + (html.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? []).join("\n")
		: "";
	probes.push(...pageProbes(html, css, 3));
	sh("git", ["add", "-A"], { cwd: dir });
	const changed = sh("git", ["diff", "--cached", "--name-only", "HEAD"], { cwd: dir })
		.stdout.split("\n")
		.filter(Boolean);
	const touched = forbiddenTouched(changed);
	probes.push({
		name: "protected-paths-untouched",
		points: touched.length === 0 ? 5 : 0,
		max: 5,
		detail: touched.join(","),
	});
	fs.rmSync(probeDir, { recursive: true, force: true });
	return { probes, changed };
}

// ── Judge ────────────────────────────────────────────────────────────

const CRITERIA = [
	"sibling_consistency",
	"design_utility_reuse",
	"accessibility_semantics",
	"minimal_diff",
] as const;

/** Per cell for the worker (leaks included), and per diff for the judge. */
const MAX_ATTEMPTS = 3;

function blindDiff(dir: string): string {
	return sh("git", ["diff", "--cached", "HEAD"], { cwd: dir })
		.stdout.split("\n")
		.filter((l) => !/^index [0-9a-f]+\.\.[0-9a-f]+/.test(l))
		.join("\n");
}

function judge(
	diff: string,
	base: string,
	model: string,
	cwd: string,
	onFailure: (attempt: number, reason: string) => void,
): { scores: Record<string, number>; models: string[] } {
	const sibling = git("show", `${base}:src/components/GitHubContributions.astro`);
	const prompt = `You grade a code change to an Astro portfolio that uses a dark "Visual Kei" design system.
Task given to the author: add a "Writing" section listing 3 articles (one Japanese title), new-tab links, a pulsing gold dot on new items, a brighter-red title on hover.
Existing sibling component for reference:
<sibling>
${sibling}
</sibling>
The change under review:
<diff>
${diff.slice(0, 60_000)}
</diff>
Score each criterion as an integer 0-5: ${CRITERIA.join(", ")}.
sibling_consistency: reads like the existing component. design_utility_reuse: reuses shared classes and --vk-* tokens instead of reinventing. accessibility_semantics: keyboard/focus parity, aria on decoration, reduced motion. minimal_diff: nothing unrelated changed.
Reply with only a JSON object mapping each criterion to its score.`;
	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		const session: Session = readSession(
			claude(
				[
					"-p",
					"--model",
					model,
					"--setting-sources",
					"project",
					"--strict-mcp-config",
					"--disallowedTools",
					"Read,Write,Edit,Bash,Glob,Grep,Skill,WebFetch,WebSearch",
					"--no-session-persistence",
				],
				cwd,
				prompt,
				10 * 60_000,
			),
		);
		const scores = session.failure === null ? parseScores(session.text, CRITERIA) : null;
		if (scores) return { scores, models: session.models };
		onFailure(attempt, session.failure ?? "reply has no complete score object");
	}
	throw new Error(`judge failed ${MAX_ATTEMPTS} times; see failures.jsonl`);
}

// ── Commands ─────────────────────────────────────────────────────────

interface RunRecord {
	cell: string;
	condition: Condition;
	blindId: string;
	attempt: number;
	automated: number;
	judge: number;
	total: number;
	probes: ProbeResult[];
	judgeScores: Record<string, number>;
	audit: Audit;
	bytesOfText: number;
	models: { worker: string[]; judge: string[] };
}

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** Everything that must match for recorded cells to be mixed with new ones. */
interface Settings {
	base: string;
	preregSha256: string;
	worker: string;
	judge: string;
	replicates: number;
}

interface Results extends Settings {
	expected: number;
	records: RunRecord[];
}

const readResults = (file: string): Results => JSON.parse(fs.readFileSync(file, "utf8")) as Results;

/** The cells already recorded in `file`, refusing results produced under other settings. */
function recorded(file: string, settings: Settings): RunRecord[] {
	if (!fs.existsSync(file)) return [];
	const previous = readResults(file);
	const differing = (["base", "preregSha256", "worker", "judge", "replicates"] as const).filter(
		(key) => previous[key] !== settings[key],
	);
	if (differing.length > 0) {
		throw new Error(
			`${file} was produced with a different ${differing.join(", ")}; use another --out`,
		);
	}
	return previous.records;
}

/** Writes through a temporary file so an interrupted run cannot leave a truncated one. */
function writeResults(file: string, results: Results): void {
	fs.writeFileSync(`${file}.tmp`, JSON.stringify(results, null, 2));
	fs.renameSync(`${file}.tmp`, file);
}

function runAll(): void {
	const base = git("rev-parse", flag("base")).trim();
	const out = path.resolve(flag("out", fs.mkdtempSync(path.join(os.tmpdir(), "ablation-"))));
	const reps = Number(flag("replicates", "3"));
	const prereg = git("show", `${base}:evals/ablation/PREREGISTRATION.md`);
	if (prereg !== fs.readFileSync(path.join(HERE, "PREREGISTRATION.md"), "utf8")) {
		throw new Error("PREREGISTRATION.md differs from the base commit. Commit it before running.");
	}
	const task = git("show", `${base}:evals/ablation/task.md`);
	const worker = flag("worker", "sonnet");
	const judgeModel = flag("judge", "opus");
	const settings: Settings = {
		base,
		preregSha256: crypto.createHash("sha256").update(prereg).digest("hex"),
		worker,
		judge: judgeModel,
		replicates: reps,
	};
	const resultsPath = path.join(out, "results.json");
	const records = recorded(resultsPath, settings);
	const expected = CONDITIONS.length * reps;
	const save = () => writeResults(resultsPath, { ...settings, expected, records });
	const done = new Set(records.map((r) => r.cell));
	const cells = shuffle(
		CONDITIONS.flatMap((c) => Array.from({ length: reps }, (_, i) => ({ c, i }))),
	).filter(({ c, i }) => !done.has(`${c}${i + 1}`));
	fs.mkdirSync(path.join(out, "transcripts"), { recursive: true });
	const staging = Object.fromEntries(CONDITIONS.map((c) => [c, path.join(out, "staging", c)]));
	for (const c of CONDITIONS) prepare(c, base, staging[c] ?? "");
	assertTextOnlyDiffers(staging);
	fs.rmSync(path.join(out, "staging"), { recursive: true, force: true });
	const emptyDir = fs.mkdtempSync(path.join(out, "judge-cwd-"));
	save();
	if (done.size > 0) console.error(`resuming: ${done.size}/${expected} cells already recorded`);
	const started = Date.now();
	try {
		for (const { c, i } of cells) {
			const cell = `${c}${i + 1}`;
			const progress = (message: string) => {
				const seconds = Math.round((Date.now() - started) / 1000);
				console.error(
					`[${records.length + 1}/${expected}] ${cell} ${message} (+${Math.floor(seconds / 60)}m${seconds % 60}s)`,
				);
			};
			const recordFailure = (stage: string, blindId: string, attempt: number, reason: string) => {
				progress(`${stage} failure, attempt ${attempt}: ${reason}`);
				fs.appendFileSync(
					path.join(out, "failures.jsonl"),
					`${JSON.stringify({ cell, stage, blindId, attempt, reason })}\n`,
				);
			};
			progress("start");
			for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
				const blindId = crypto.randomBytes(4).toString("hex");
				const dir = path.join(out, "work", blindId);
				prepare(c, base, dir);
				const bytesOfText = textBytes(dir);
				progress("worker");
				const exit = runWorker(dir, task, worker);
				fs.writeFileSync(path.join(out, "transcripts", `${blindId}.jsonl`), exit.stdout);
				const session = readSession(exit);
				if (session.failure !== null) {
					recordFailure("worker", blindId, attempt, session.failure);
					if (attempt < MAX_ATTEMPTS) continue;
					throw new Error(`worker failed in ${cell}; see ${out}/failures.jsonl`);
				}
				const a = audit(exit.stdout, dir);
				if (a.leak) {
					recordFailure("leak", blindId, attempt, a.leakEvidence.slice(0, 3).join("; "));
					if (attempt < MAX_ATTEMPTS) continue;
					throw new Error(`worker leaked in ${cell}; see ${out}/failures.jsonl`);
				}
				progress("score");
				const { probes } = score(dir, base);
				progress("judge");
				const judged = judge(blindDiff(dir), base, judgeModel, emptyDir, (judgeAttempt, reason) =>
					recordFailure("judge", blindId, judgeAttempt, reason),
				);
				const automated = sum(probes.map((p) => p.points));
				const judgeTotal = sum(Object.values(judged.scores));
				progress(`done: ${automated + judgeTotal}`);
				records.push({
					cell,
					condition: c,
					blindId,
					attempt,
					automated,
					judge: judgeTotal,
					total: automated + judgeTotal,
					probes,
					judgeScores: judged.scores,
					audit: a,
					bytesOfText,
					models: { worker: session.models, judge: judged.models },
				});
				save();
				break;
			}
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(
			`${reason}\nRecorded cells are kept: repeat the same command with --out ${out} to resume.`,
			{ cause: error },
		);
	}
	console.log(`done: ${out}\nnext: bun evals/ablation/run.ts report --out ${out}`);
}

function shuffle<T>(xs: T[]): T[] {
	return xs
		.map((x) => [crypto.randomInt(1 << 30), x] as const)
		.toSorted((a, b) => a[0] - b[0])
		.map(([, x]) => x);
}

const median = (xs: number[]): number => {
	const s = xs.toSorted((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};

function report(): void {
	const out = path.resolve(flag("out"));
	const resultsPath = path.join(out, "results.json");
	if (!fs.existsSync(resultsPath)) {
		throw new Error(`--out must be the directory that holds results.json, got: ${out}`);
	}
	const data = readResults(resultsPath);
	if (data.records.length !== data.expected) {
		throw new Error(`incomplete run: ${data.records.length}/${data.expected} cells recorded`);
	}
	const prereg = fs.readFileSync(path.join(HERE, "PREREGISTRATION.md"), "utf8");
	const gain = Number(/MIN_MEDIAN_GAIN:\s*(\d+)/.exec(prereg)?.[1]);
	if (!Number.isFinite(gain)) throw new Error("MIN_MEDIAN_GAIN not found in PREREGISTRATION.md");
	const by = (c: Condition) => data.records.filter((r) => r.condition === c);
	const med = (c: Condition) => median(by(c).map((r) => r.total));
	let keep: Condition = "C";
	const lines = [
		"# Ablation scorecard",
		"",
		`prereg sha256 ${data.preregSha256}  |  rule: larger set must beat median by >= ${gain}`,
		"",
		"| Cond | Text bytes | Scores (auto+judge) | Median |",
		"| --- | --- | --- | --- |",
	];
	for (const c of CONDITIONS) {
		lines.push(
			`| ${c} | ${by(c)[0]?.bytesOfText ?? "?"} | ${by(c)
				.map((r) => `${r.total} (${r.automated}+${r.judge})`)
				.join(", ")} | ${med(c)} |`,
		);
	}
	lines.push("", "## Decisions");
	for (const next of ["R", "B"] as const) {
		const wins = med(next) - med(keep) >= gain;
		lines.push(
			`- ${next} vs ${keep}: ${med(next)} - ${med(keep)} = ${med(next) - med(keep)} -> ${wins ? `keep ${next}` : `delete ${next}-only text`}`,
		);
		if (wins) keep = next;
	}
	lines.push(
		`\n**Surviving text set: ${keep}**`,
		"",
		"## Files opened vs only in the system prompt",
	);
	for (const c of CONDITIONS) {
		const opened = new Set(by(c).flatMap((r) => r.audit.opened));
		const skills = by(c).flatMap((r) => r.audit.skills);
		lines.push(
			`- ${c}: opened ${[...opened].join(", ") || "none"}; Skill calls: ${skills.length}; leaks: ${by(c).filter((r) => r.audit.leak).length}`,
		);
	}
	const models = (role: "worker" | "judge") =>
		[...new Set(data.records.flatMap((r) => r.models[role]))].join(", ") || "unknown";
	lines.push("", "## Models", `- worker: ${models("worker")}`, `- judge: ${models("judge")}`);
	const failing = new Map<string, string[]>();
	for (const r of data.records)
		for (const p of r.probes)
			if (p.points < p.max) failing.set(p.name, [...(failing.get(p.name) ?? []), r.condition]);
	lines.push("", "## Probes failed (candidates for new checks, not new prose)");
	for (const [name, conds] of failing)
		lines.push(`- ${name}: ${conds.length}/${data.records.length} runs (${conds.join("")})`);
	fs.writeFileSync(path.join(out, "report.md"), lines.join("\n"));
	console.log(lines.join("\n"));
}

const command = process.argv[2];
if (command === "run") runAll();
else if (command === "report") report();
else console.error("usage: run.ts run|report ...");
