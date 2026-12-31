import type { JournalStore, PartyId, Refusal, Writes } from "@psytogen/flow";
import type {
	HeldAsked,
	HeldPage,
	PersonStreamsErased,
	Unerased,
} from "@psytogen/runtime";
import type { Effect } from "effect";
import type { ErasureRequest } from "./tables/erasureRequest.ts";

export type Taken = Pick<PersonStreamsErased, "left" | "whenOver" | "kept"> & {
	readonly erased: Readonly<Record<string, number>>;
};

export type Took = number | string | undefined | Partial<Taken>;

export interface Erasing {
	readonly by: PartyId;
	readonly left: ReadonlyArray<Unerased>;
	readonly whenOver: ReadonlyArray<Unerased>;
	readonly running: ErasureRequest | undefined;
	readonly period?: Period | undefined;
	readonly again?: boolean | undefined;
}

export interface Period {
	readonly kind: string;
	readonly day: string;
}

export interface Holding {
	readonly erase: (
		person: string,
		so: Erasing,
	) => Effect.Effect<Took, never, JournalStore | Writes>;
	readonly read: (
		person: string,
		asked: HeldAsked,
	) => Effect.Effect<HeldPage, Refusal, JournalStore>;
	readonly stays?: string;
}

export const NOTHING: Taken = { erased: {}, left: [], whenOver: [], kept: [] };

export const tookOf = (taken: Taken, name: string, took: Took): Taken => {
	if (took === undefined) return taken;
	const more: Partial<Taken> =
		typeof took === "number"
			? { erased: { [name]: took } }
			: typeof took === "string"
				? { erased: { [name]: 0 }, left: [{ id: name, why: took }] }
				: took;
	return {
		erased: { ...taken.erased, ...more.erased },
		left: [...taken.left, ...(more.left ?? [])],
		whenOver: [...taken.whenOver, ...(more.whenOver ?? [])],
		kept: [...taken.kept, ...(more.kept ?? [])],
	};
};
