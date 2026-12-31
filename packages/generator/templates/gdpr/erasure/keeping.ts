import {
	kindProblem,
	type Retention,
	type StreamKinds,
} from "@psytogen/runtime";
import type { Holding } from "./holding.ts";

const isRetention = (value: unknown): value is Retention =>
	typeof value === "object" &&
	value !== null &&
	"kind" in value &&
	"days" in value;

export const entryOf = (kind: string, held: object): string =>
	Object.hasOwn(held, kind) ? kind : "streams";

export function periodsIn(
	exports: object,
	held: Readonly<Record<string, Holding>>,
	streams?: StreamKinds,
): readonly Retention[] {
	const periods = Object.values(exports).filter(isRetention);
	for (const [at, { kind }] of periods.entries()) {
		const problem =
			periods.findIndex((each) => each.kind === kind) === at
				? kindProblem(kind, held, streams)
				: "it is stated twice: state one period a kind";
		if (problem !== undefined) {
			throw new Error(`the retention of ${kind}: ${problem}`);
		}
	}
	return periods;
}

export function* pagesOf<C>(at: {
	next?: C | undefined;
}): Generator<C | undefined> {
	do {
		const after = at.next;
		at.next = undefined;
		yield after;
	} while (at.next !== undefined);
}
