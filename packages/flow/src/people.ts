import type { PgClient } from "@effect/sql-pg";
import type { Statement } from "effect/sql";
import { userOf } from "./id.js";
import type { Mark } from "./personal.js";

export const UNNAMED = "";

export const personOf = (named: string | undefined): string | undefined =>
	named === undefined || named === UNNAMED
		? undefined
		: (userOf(named) ??
			(/^(?:agent|flow|outside):/.test(named) ? undefined : named));

export const personIdOf = (named: string): string => personOf(named) ?? named;

export const PERSON_ERASED = "person_erased";

export type People = ReadonlyMap<string, boolean>;

interface Step {
	mark?: Mark["mark"];
	readonly next: Map<string, Step>;
}

const ITEMS = "[]";

const stepsOf = (marks: ReadonlyArray<Mark>): Step => {
	const root: Step = { next: new Map() };
	for (const { at, mark } of marks) {
		let step = root;
		for (const name of at.split(/\.|(?=\[\])/)) {
			const next: Step = step.next.get(name) ?? { next: new Map() };
			step.next.set(name, next);
			step = next;
		}
		step.mark = mark;
	}
	return root;
};

export const isEmpty = (value: unknown): boolean =>
	value === "" || (Array.isArray(value) && value.length === 0);

const held = (value: object, name: string): unknown =>
	Object.hasOwn(value, name)
		? (value as Record<string, unknown>)[name]
		: undefined;

const walk = (
	step: Step,
	value: unknown,
	owner: string,
	found: Map<string, boolean>,
): void => {
	if (value === null || value === undefined) return;
	if (step.mark === "personal") {
		if (!isEmpty(value)) found.set(owner, true);
		return;
	}
	if (typeof value !== "object") return;
	const items = step.next.get(ITEMS);
	if (items !== undefined) {
		if (!Array.isArray(value)) return;
		for (const each of value) walk(items, each, owner, found);
		return;
	}
	let nearest = owner;
	for (const [name, { mark }] of step.next) {
		const id = mark === "person" ? held(value, name) : undefined;
		if (typeof id === "string" && id !== "") nearest = personIdOf(id);
	}
	if (nearest !== owner && !found.has(nearest)) found.set(nearest, false);
	for (const [name, next] of step.next) {
		if (next.mark !== "person") walk(next, held(value, name), nearest, found);
	}
};

export interface KindMarks {
	readonly text: string;
	readonly peopleIn: (payload: unknown) => People;
}

export const marksByKind = (
	marks: ReadonlyArray<Mark>,
): ReadonlyMap<string, KindMarks> =>
	new Map(
		[...stepsOf(marks).next].map(([kind, step]) => [
			kind,
			{
				text: marks
					.filter(({ at }) => at.startsWith(`${kind}.`))
					.map(({ mark, at }) =>
						mark === "person" ? `person by bare id ${at}` : `${mark} ${at}`,
					)
					.sort()
					.join("\n"),
				peopleIn: (payload) => {
					const found = new Map<string, boolean>();
					walk(step, payload, UNNAMED, found);
					return found;
				},
			},
		]),
	);

export type StreamPeople = ReadonlyMap<string, People>;

export const joined = (
	each: Iterable<readonly [entityId: string, people: People]>,
): StreamPeople => {
	const streams = new Map<string, Map<string, boolean>>();
	for (const [entityId, people] of each) {
		if (people.size === 0) continue;
		const stream = streams.get(entityId) ?? new Map<string, boolean>();
		streams.set(entityId, stream);
		for (const [person, holds] of people) {
			stream.set(person, holds || stream.get(person) === true);
		}
	}
	return streams;
};

export const PEOPLE_LOCK = [0x70656f70, 1] as const;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** In one order, so that two transactions cannot deadlock: a row that stands is locked even where nothing changes. */
export const keepPeople = (
	sql: PgClient.PgClient,
	streams: StreamPeople,
): Statement.Statement<object> => {
	const rows = [...streams]
		.flatMap(([entityId, people]) =>
			[...people].map(([person, holds]) => ({ entityId, person, holds })),
		)
		.sort(
			(a, b) => compare(a.entityId, b.entityId) || compare(a.person, b.person),
		);
	return sql`INSERT INTO person_streams (entity_id, person, holds)
		SELECT * FROM unnest(${rows.map((row) => row.entityId)}::text[],
			${rows.map((row) => row.person)}::text[], ${rows.map((row) => row.holds)}::boolean[])
		ON CONFLICT (entity_id, person) DO UPDATE SET holds = true
		WHERE EXCLUDED.holds AND NOT person_streams.holds`;
};
