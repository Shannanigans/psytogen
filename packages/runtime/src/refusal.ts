import { type Refusal, type RefusalKind, refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { countRefusal } from "./metrics.js";

const EVERY = 60_000;
export const MOST_LINES = 1_000;
const written = new Map<string, number>();

export function tellLog(words: string): void {
	const line = words.replace(/[\r\n]\s*/g, " ");
	const now = Date.now();
	for (const [each, at] of written)
		if (Math.abs(now - at) >= EVERY) written.delete(each);
	if (written.has(line)) return;
	const [earliest] = written.keys();
	if (written.size >= MOST_LINES && earliest !== undefined)
		written.delete(earliest);
	written.set(line, now);
	console.error(`refused: ${line}`);
}

export const refuseAndTell = (
	line: string,
	reason: string,
	next: string,
	kind?: RefusalKind,
): Effect.Effect<never, Refusal> =>
	Effect.suspend(() => {
		tellLog(line);
		return refuse(reason, next, kind);
	});

export const wordsOf = (refusal: Error): string => {
	countRefusal("too many");
	if (refusal.cause instanceof Error) tellLog(refusal.cause.message);
	return refusal.message;
};
