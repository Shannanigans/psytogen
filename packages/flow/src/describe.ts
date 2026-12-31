import { inspect } from "node:util";
import { SqlError } from "effect/sql";

export const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ");

const inspected = (value: () => unknown): string => {
	try {
		return oneLine(
			inspect(value(), {
				depth: 2,
				breakLength: Number.POSITIVE_INFINITY,
				compact: true,
			}),
		);
	} catch {
		return "(a value that cannot be printed)";
	}
};

const refusalWords = (value: unknown): string | undefined => {
	try {
		if (typeof value !== "object" || value === null || "_tag" in value) {
			return undefined;
		}
		const { reason, next } = value as {
			readonly reason?: unknown;
			readonly next?: unknown;
		};
		return typeof reason === "string" && typeof next === "string"
			? `${reason}; next: ${next}`
			: undefined;
	} catch {
		return undefined;
	}
};

const stringOf = (value: unknown): string => {
	const words = refusalWords(value);
	if (words !== undefined) return words;
	try {
		return String(value);
	} catch {
		return inspected(() => value);
	}
};

export const tagOf = (error: unknown): string | undefined => {
	try {
		return typeof error === "object" && error !== null && "_tag" in error
			? String((error as { readonly _tag: unknown })._tag)
			: undefined;
	} catch {
		return undefined;
	}
};

export const describeFailure = (error: unknown): string => {
	try {
		const messages: Array<string> = [];
		let at: unknown = error;
		for (
			let depth = 0;
			depth < 8 && at !== undefined && at !== null;
			depth += 1
		) {
			const message =
				at instanceof Error ? at.message.split("\n")[0] : undefined;
			if (
				message !== undefined &&
				message !== "" &&
				!messages.includes(message)
			) {
				messages.push(message);
			}
			at =
				typeof at === "object" && "cause" in at
					? (at as { readonly cause?: unknown }).cause
					: undefined;
		}
		if (messages.length > 0) return messages.join(": ");
		return tagOf(error) ?? stringOf(error);
	} catch {
		return stringOf(error);
	}
};

export class Worded extends Error {
	get told(): string {
		return this.message;
	}
}

const textIn = (value: unknown, key: string): string | undefined => {
	const held =
		typeof value === "object" && value !== null
			? (value as Record<string, unknown>)[key]
			: undefined;
	return typeof held === "string" && held !== "" ? held : undefined;
};

/** Of Postgres's own messages a data exception's (22) quotes a value and none of these does; a `RAISE` may, under any code. */
const UNQUOTING = /^(08|23|25|28|40|42|53|55|57|58)[0-9A-Z]{3}$/;

const refusedWords = ({ reason }: SqlError.SqlError): string => {
	const { cause } = reason;
	const code = textIn(cause, "code");
	const message = textIn(cause, "message");
	const named = ["table", "column", "constraint"].flatMap((key) => {
		const held = textIn(cause, key);
		return held === undefined ? [] : [`${key} ${held}`];
	});
	const raised = textIn(cause, "routine") === "exec_stmt_raise";
	return code !== undefined &&
		message !== undefined &&
		!raised &&
		UNQUOTING.test(code)
		? `${oneLine(message)} (${code})`
		: [
				"the database failed it",
				reason._tag,
				...(code === undefined ? [] : [code]),
				...named,
			].join(", ");
};

const thrownWords = (error: Error): string => {
	const { name, message, stack = "" } = error;
	const from = stack.indexOf(message);
	const frame =
		from < 0
			? undefined
			: stack
					.slice(from + message.length)
					.split("\n")
					.map((line) => /^\s+at (.+:\d+:\d+\)?)$/.exec(line)?.[1])
					.find((at) => at !== undefined && !at.includes("node_modules"));
	return `${/^\w+$/.test(name) ? name : "an error"} thrown${frame === undefined ? "" : ` at ${frame}`}`;
};

export const describeUnquoted = (error: unknown): string => {
	try {
		let at: unknown = error;
		let thrown: Error | undefined;
		for (let depth = 0; depth < 8 && at != null; depth += 1) {
			const told = textIn(at, "told");
			if (told !== undefined) return told;
			if (SqlError.isSqlError(at)) return refusedWords(at);
			if (at instanceof Error) thrown = at;
			at =
				typeof at === "object" && "cause" in at
					? (at as { readonly cause?: unknown }).cause
					: undefined;
		}
		return thrown === undefined ? "a value thrown" : thrownWords(thrown);
	} catch {
		return "an error that cannot be told";
	}
};

export const describeTagged = (error: unknown): string => {
	const tag = tagOf(error);
	if (tag === undefined) return stringOf(error);
	try {
		return `${tag} ${JSON.stringify(error)}`;
	} catch {
		return `${tag} ${inspected(() => ({ ...(error as object) }))}`;
	}
};

export const describeRun = (error: unknown): string => {
	const chain = describeFailure(error);
	return chain === tagOf(error) ? describeTagged(error) : chain;
};
