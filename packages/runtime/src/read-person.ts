import {
	type JournalStore,
	NotRead,
	type PeopleUnread,
	personStreams,
	readStream,
	type StoreError,
} from "@psytogen/flow";
import { Effect } from "effect";
import { wholeStore } from "./erase-person.js";

export interface HeldAsked {
	readonly after?: string | undefined;
	readonly limit: number;
	readonly own: boolean;
}

export interface HeldItem {
	readonly id: string;
	readonly what?: string;
	readonly at?: string;
	readonly data: unknown;
	readonly withheld?: ReadonlyArray<{
		readonly field: string;
		readonly why: string;
	}>;
}

export interface HeldPage {
	readonly items: ReadonlyArray<HeldItem>;
	readonly next?: string;
}

const SEVERAL = "it is the text of several people at once";

export const rowsHeld = (
	person: string,
	people: ReadonlyArray<string>,
	rows: ReadonlyArray<{ readonly id: string }>,
	limit: number,
): HeldPage => {
	const theirs = [person, `user:${person}`];
	const last = rows.at(-1);
	return {
		items: rows.map(({ id, ...columns }) => {
			const data: Readonly<Record<string, unknown>> = columns;
			return people.every(
				(column) =>
					data[column] === null || theirs.includes(String(data[column])),
			)
				? { id, data }
				: {
						id,
						data: null,
						withheld: Object.keys(data)
							.filter((field) => !people.includes(field))
							.map((field) => ({ field, why: SEVERAL })),
					};
		}),
		...(last === undefined || rows.length < limit ? {} : { next: last.id }),
	};
};

const READS = 100;

const isPrompt = (kind: string, field: string): boolean =>
	kind === "step_completed" && field === "instructions";

interface At {
	readonly id: string;
	readonly seq?: number;
}

const CURSOR = /^(\d{1,9})?:(.*)$/s;

const atOf = (after: string | undefined): At => {
	const [, seq, id] = CURSOR.exec(after ?? "") ?? [];
	return {
		id: id ?? after ?? "",
		...(seq === undefined ? {} : { seq: Number(seq) }),
	};
};

const cursorOf = ({ id, seq }: At): string => `${seq ?? ""}:${id}`;

export const readPersonStreams = (
	person: string,
	{ after, limit }: HeldAsked,
): Effect.Effect<HeldPage, PeopleUnread, JournalStore> =>
	Effect.gen(function* () {
		const store = yield* wholeStore;
		const items: HeldItem[] = [];
		let reads = 0;
		const full = () => items.length >= limit || reads >= READS;
		let at = atOf(after);
		const readOn = Effect.fn(function* (id: string) {
			while (at.seq !== undefined && !full()) {
				reads += 1;
				const page = yield* readStream(store, id, {
					person,
					after: at.seq,
					limit: limit - items.length,
				}).pipe(
					Effect.catchIf(
						(error) => error instanceof NotRead,
						({ reason }) => Effect.succeed({ unread: reason }),
					),
				);
				if ("unread" in page) {
					items.push({
						id,
						data: null,
						withheld: [{ field: "", why: page.unread }],
					});
					at = { id };
					return;
				}
				for (const { kind, name, at: when, texts, withheld } of page.facts) {
					const given = texts.filter(({ field }) => !isPrompt(kind, field));
					const kept = withheld?.filter(({ field }) => !isPrompt(kind, field));
					if (given.length + (kept?.length ?? 0) === 0) continue;
					items.push({
						id,
						what: kind,
						at: when.toISOString(),
						data: { ...(name === undefined ? {} : { name }), texts: given },
						...(kept === undefined || kept.length === 0
							? {}
							: { withheld: kept }),
					});
				}
				at = page.next === undefined ? { id } : { id, seq: page.next };
			}
		});
		yield* readOn(at.id);
		while (!full()) {
			reads += 1;
			const { streams, next } = yield* personStreams(store, {
				person,
				after: at.id,
			});
			for (const { id, holds } of streams) {
				if (full()) break;
				at = holds ? { id, seq: 0 } : { id };
				yield* readOn(id);
			}
			if (next === undefined && at.seq === undefined && !full()) {
				return { items };
			}
		}
		return { items, next: cursorOf(at) };
	}).pipe(
		Effect.catchTag("StoreError", (error: StoreError) => Effect.die(error)),
	);
