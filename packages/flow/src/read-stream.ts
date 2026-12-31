import { Data, Effect } from "effect";
import type { SqlError } from "effect/sql";
import {
	ENGINE_TEXT,
	engineEmptied,
	type TextAsked,
	type Withheld,
} from "./engine-text.js";
import {
	belongingOf,
	ERASE_PAGE,
	heldBy,
	holdsOf,
	ownersOf,
	pageOf,
	takingOf,
	takingOfPerson,
	walkedTo,
	walkPage,
} from "./erase.js";
import { flowsByName } from "./flow-people.js";
import { personOf } from "./people.js";
import { type PeopleUnread, peopleKnown } from "./person-streams.js";
import { emptied } from "./personal.js";
import type { FactRow, NewFact, Store } from "./store.js";
import { StoreError } from "./store.js";

export const READ_PAGE = 100;

export interface PersonFact {
	readonly seq: number;
	readonly kind: string;
	readonly name?: string;
	readonly at: Date;
	readonly texts: ReadonlyArray<{
		readonly field: string;
		readonly value: unknown;
	}>;
	readonly withheld?: ReadonlyArray<{
		readonly field: string;
		readonly why: string;
	}>;
}

export interface PersonText {
	readonly facts: ReadonlyArray<PersonFact>;
	readonly next?: number;
}

export class NotRead extends Data.TaggedError("NotRead")<{
	readonly id: string;
	readonly reason: string;
}> {
	override get message(): string {
		return `${this.id} is not read: ${this.reason}`;
	}
}

const WHY: Readonly<Record<Withheld, string | undefined>> = {
	nobodys: undefined,
	memory: undefined,
	several: "it is the text of several people at once",
	unnamed: "the field that says whose it is names nobody",
	unstated:
		"its flow no longer states what it holds, so whose it is cannot be told",
	anothers: "another person wrote it to them",
	turn: "an always-on agent recorded it in their turn, and it may hold what others told the agent",
};

const NOTHING: PersonText = { facts: [] };

const pageOfTexts = (
	facts: ReadonlyArray<PersonFact>,
	next: number | undefined,
): PersonText => ({ facts, ...(next === undefined ? {} : { next }) });

const factOf = (
	seq: number,
	{ type, took, name, step }: NewFact,
	at: Date,
	asked: ReadonlyArray<TextAsked>,
): PersonFact | undefined => {
	const texts = asked
		.filter(({ withheld }) => withheld === undefined)
		.map(({ at: field, value }) => ({ field, value }));
	const withheld = asked.flatMap(({ at: field, withheld }) => {
		const why = withheld && WHY[withheld];
		return why === undefined ? [] : [{ field, why }];
	});
	const named = Object.hasOwn(ENGINE_TEXT, type)
		? (took ?? name ?? step)
		: undefined;
	return texts.length + withheld.length === 0
		? undefined
		: {
				seq,
				kind: type,
				...(typeof named === "string" ? { name: named } : {}),
				at,
				texts,
				...(withheld.length === 0 ? {} : { withheld }),
			};
};

const askedIn = (
	{ seq, recorded_at }: FactRow,
	fact: NewFact,
	ask: (note: (asked: TextAsked) => false) => void,
): ReadonlyArray<PersonFact> => {
	const by = new Map<NewFact, Array<TextAsked>>();
	ask((asked) => {
		const held = asked.fact ?? fact;
		by.set(held, [...(by.get(held) ?? []), asked]);
		return false;
	});
	return [...by].flatMap(([held, asked]) => {
		const passedAt = asked[0]?.passedAt;
		const at = passedAt === undefined ? recorded_at : new Date(passedAt);
		return factOf(seq, held, at, asked) ?? [];
	});
};

export const readStream = (
	store: Store,
	id: string,
	{
		person: named,
		after = 0,
		limit = READ_PAGE,
	}: {
		readonly person: string;
		readonly after?: number | undefined;
		readonly limit?: number | undefined;
	},
): Effect.Effect<PersonText, NotRead | PeopleUnread | StoreError> =>
	Effect.gen(function* () {
		const person = personOf(named);
		if (person === undefined) {
			return yield* Effect.die(
				new Error(
					`readStream: ${JSON.stringify(named)} names no person; next: name them user:<id>, or by the id alone`,
				),
			);
		}
		if (
			!(Number.isInteger(limit) && limit > 0 && limit <= ERASE_PAGE) ||
			!Number.isInteger(after)
		) {
			return yield* Effect.die(
				new Error(
					`readStream: limit ${limit} and after ${after}; next: a limit of 1 to ${ERASE_PAGE}, and the after a page answered as its next`,
				),
			);
		}
		const { modules, sql, kinds } = yield* peopleKnown(store);
		const [first] = yield* store.load(id, { upTo: 1 });
		if (first === undefined) return NOTHING;
		if (Object.hasOwn(ENGINE_TEXT, first.kind)) {
			if ((yield* holdsOf(sql, id, person)) !== true) return NOTHING;
			const flows = flowsByName(modules.flows);
			const belonging = yield* belongingOf(store, flows, id).pipe(
				Effect.catchTag("FlowNotGiven", ({ message }) =>
					Effect.fail(new NotRead({ id, reason: message })),
				),
			);
			const walked = yield* walkedTo(sql, id, after);
			const page = yield* walkPage(sql, belonging, id, person, walked, limit);
			return pageOfTexts(
				page.facts.flatMap(({ row, at }) =>
					askedIn(row, row.payload, (note) =>
						engineEmptied(
							row.payload,
							at,
							takingOfPerson(person, (_, asked) => note(asked)),
						),
					),
				),
				page.next?.after,
			);
		}
		const owners = yield* ownersOf(sql, id, person, kinds);
		if (owners.length === 0) return NOTHING;
		const rows = yield* pageOf(sql, id, kinds, after, limit);
		const held = yield* heldBy(kinds, rows, owners);
		return pageOfTexts(
			held.flatMap(({ row, payload, Fact }) =>
				askedIn(row, payload as NewFact, (note) =>
					emptied(
						Fact,
						payload,
						takingOf(owners, (owner, { at, value, whose }) =>
							note({
								at: at.slice(row.kind.length + 1),
								value,
								withheld:
									owner === undefined && whose !== undefined
										? "unnamed"
										: undefined,
							}),
						),
					),
				),
			),
			rows.length < limit ? undefined : rows.at(-1)?.seq,
		);
	}).pipe(
		Effect.catchTag("SqlError", (cause: SqlError.SqlError) =>
			Effect.fail(new StoreError({ cause })),
		),
	);
