import { Schema } from "effect";
import { SqlError } from "effect/sql";
import { describe, expect, test } from "vitest";
import { describeUnquoted } from "./describe.js";
import { readFact, StoreError, upcasted } from "./store.js";

const VALUE = "ada@example.com";

const refused = (cause: object) =>
	new StoreError({
		cause: new SqlError.SqlError({
			reason: new SqlError.UnknownError({
				cause,
				message: `PgConnection: Query failed: ${VALUE}`,
				operation: "execute",
			}),
		}),
	});

const thrownBy = (run: () => unknown): unknown => {
	try {
		return run();
	} catch (error) {
		return error;
	}
};

describe("a failure told with no value it quotes", () => {
	test("a value Postgres could not take: its code and what it names, never its message", () => {
		const told = describeUnquoted(
			refused({
				code: "22P02",
				message: `invalid input syntax for type integer: "${VALUE}"`,
				table: "order_summary",
				column: "total",
			}),
		);
		expect(told).toBe(
			"the database failed it, UnknownError, 22P02, table order_summary, column total",
		);
	});

	test("a missing table and a broken constraint keep Postgres's own words, the row's detail left out", () => {
		expect(
			describeUnquoted(
				refused({ code: "42P01", message: 'relation "feed" does not exist' }),
			),
		).toBe('relation "feed" does not exist (42P01)');
		const told = describeUnquoted(
			refused({
				code: "23505",
				message: 'duplicate key value violates unique constraint "feed_pkey"',
				detail: `Key (email)=(${VALUE}) already exists.`,
			}),
		);
		expect(told).toBe(
			'duplicate key value violates unique constraint "feed_pkey" (23505)',
		);
	});

	test("an error the project's code throws: its name and its line, never its message", () => {
		const told = describeUnquoted(
			new StoreError({
				cause: new RangeError(`no status\n    at ${VALUE}:1:1`),
			}),
		);
		expect(told).toMatch(
			/^RangeError thrown at .*describe\.test\.ts:\d+:\d+\)?$/,
		);
		expect(told).not.toContain(VALUE);
		expect(describeUnquoted(VALUE)).toBe("a value thrown");
	});

	test("a fact that no longer parses keeps its seq, its kind and what to do; what an upcaster threw is left out", () => {
		const fact = {
			entityId: "order-1",
			seq: 2,
			kind: "Placed",
			payload: {},
			version: 1,
		};
		const error = thrownBy(() =>
			upcasted(fact, {
				versions: { Placed: 2 },
				upcast: {
					"Placed@1": () => {
						throw new Error(VALUE);
					},
				},
			}),
		);
		expect(String((error as Error).message)).toContain(VALUE);
		expect(describeUnquoted(error)).toBe(
			'fact 2 of order-1, a Placed, does not parse at version 1: upcast["Placed@1"] threw; next: mend upcast["Placed@1"] in the module\'s facts.ts',
		);
	});

	test("a fact its shape does not parse: the field, and neither the shape's own words nor a key it was recorded under", () => {
		const Placed = Schema.Struct({
			type: Schema.Literal("Placed"),
			email: Schema.String.check(
				Schema.makeFilter((email) => `${email} is not known`),
			),
			shares: Schema.Record(Schema.String, Schema.Number),
		});
		const payload = { type: "Placed", email: VALUE, shares: { [VALUE]: "1" } };
		const error = thrownBy(() =>
			readFact(
				{ entityId: "order-1", seq: 2, kind: "Placed", payload, version: 1 },
				Schema.Union([Placed]),
				{ versions: {}, upcast: {} },
			),
		);
		expect(String((error as Error).message)).toContain(VALUE);
		expect(describeUnquoted(error)).toMatch(
			/^fact 2 of order-1, a Placed, does not parse at version 1: the field email, the field shares; next: give the module's facts\.ts a shape that reads it/,
		);
		expect(describeUnquoted(error)).not.toContain(VALUE);
	});
});
