/**
 * Reads the outcome of one `claude -p --output-format stream-json` session.
 * Pure functions, unit-tested in `probes.test.ts`.
 */

export interface Exit {
	status: number | null;
	error?: Error | undefined;
	stdout: string;
}

export interface Session {
	/** Why the session cannot be scored, or `null` when it finished normally. */
	failure: string | null;
	/** Model IDs that actually answered; `--model` only takes an alias. */
	models: string[];
	/** Final reply text. */
	text: string;
}

interface Event {
	type?: string;
	subtype?: string;
	is_error?: boolean;
	result?: string;
	message?: { model?: string };
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isEvent = (value: unknown): value is Event => isObject(value);

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

export function readSession({ status, error, stdout }: Exit): Session {
	const events = stdout.split("\n").map(parseJson).filter(isEvent);
	const result = events.find((e) => e.type === "result");
	const models = new Set(
		events.flatMap((e) => (e.type === "assistant" ? [e.message?.model ?? ""] : [])),
	);
	const failure = error
		? error.message
		: status !== 0
			? `exit ${status ?? "by signal"}${result?.subtype ? ` (${result.subtype})` : ""}`
			: !result
				? "no result event"
				: result.is_error
					? `error result (${result.subtype ?? "unknown"})`
					: null;
	return {
		failure,
		// "<synthetic>" marks messages the CLI wrote itself.
		models: [...models].filter((m) => m !== "" && !m.startsWith("<")),
		text: result?.result ?? "",
	};
}

/** `null` unless the reply holds a JSON object with a number for every criterion. */
export function parseScores(
	text: string,
	criteria: readonly string[],
): Record<string, number> | null {
	const parsed = parseJson(/\{[^{}]*\}/.exec(text)?.[0] ?? "");
	if (!isObject(parsed)) return null;
	const given = new Map<string, unknown>(Object.entries(parsed));
	const scores: Record<string, number> = {};
	for (const c of criteria) {
		const value = given.get(c);
		if (typeof value !== "number" || !Number.isFinite(value)) return null;
		scores[c] = Math.max(0, Math.min(5, Math.round(value)));
	}
	return scores;
}
