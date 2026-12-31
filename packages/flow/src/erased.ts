import { PERSON_ERASED, personIdOf } from "./people.js";
import type { Fact } from "./store.js";

export interface Erasure {
	readonly at: string;
	readonly person?: string;
	readonly by?: string;
	readonly words: string;
}

export interface MaybeErased {
	readonly erased?: Date | number;
}

export const erasureOf = (
	fact: MaybeErased,
	stream: ReadonlyArray<Pick<Fact, "kind" | "payload" | "recordedAt">> = [],
): Erasure | undefined => {
	if (fact.erased === undefined) return undefined;
	const when = new Date(fact.erased);
	const time = when.getTime();
	const at = when.toISOString();
	const [record, another] = stream.filter(
		({ kind, recordedAt }) =>
			kind === PERSON_ERASED && recordedAt.getTime() === time,
	);
	if (record === undefined || another !== undefined) {
		return { at, words: `erased ${at}` };
	}
	const person = personIdOf(String(record.payload.person));
	const by = String(record.payload.by);
	return {
		at,
		person,
		by,
		words: `erased ${at}, the text of ${person}, by ${by}`,
	};
};

export const erasedIn = (facts: ReadonlyArray<Fact>): Erasure | undefined => {
	const last = facts.reduce<Fact | undefined>(
		(latest, fact) =>
			fact.erased !== undefined &&
			(latest?.erased === undefined || fact.erased > latest.erased)
				? fact
				: latest,
		undefined,
	);
	return last === undefined ? undefined : erasureOf(last, facts);
};

export const orErased = (
	fact: MaybeErased,
	text: unknown,
	stream: ReadonlyArray<Fact> = [],
): string => erasureOf(fact, stream)?.words ?? String(text);
