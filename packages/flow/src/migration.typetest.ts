import { Effect, Schema } from "effect";
import type { Engine } from "./door.js";
import { flow } from "./flow.js";
import { migration, snapshotOf } from "./migration.js";

const Input = Schema.Struct({ who: Schema.String, note: Schema.String });

declare const body: (
	input: typeof Input.Type,
) => Effect.Effect<void, never, Engine>;

export const joined = flow("T.a", body, {
	version: "4",
	input: Input,
	migrations: {
		"1": migration({
			snapshot: (old) => ({ ...old.snapshot(), count: old.facts.length }),
			transform: ({ count, ...rest }) => ({
				...rest,
				input: { who: "ada", note: String(count) },
			}),
		}),
		"2": migration(),
		"3": migration({
			snapshot: (old) => snapshotOf(old.facts, { before: "price" }),
		}),
	},
});

export const input = flow("T.a", body, {
	version: "2",
	input: Input,
	migrations: {
		// @ts-expect-error the new body's input holds a note
		"1": migration({
			transform: (snapshot) => ({ ...snapshot, input: { who: "ada" } }),
		}),
	},
});

export const join = flow("T.a", body, {
	version: "2",
	input: Input,
	migrations: {
		"1": migration({
			snapshot: (old) => ({ ...old.snapshot(), count: 1 }),
			transform: (taken) => ({
				...taken,
				// @ts-expect-error the snapshot answers no total
				input: { who: "ada", note: String(taken.total) },
			}),
		}),
	},
});

export const open = flow("T.a", body, {
	version: "2",
	input: Input,
	migrations: {
		// @ts-expect-error so its input is not read either
		"1": migration({
			// @ts-expect-error the open wait, whose deadline would be lost, is left out
			transform: ({ passed }) => ({ passed, input: { who: "a", note: "" } }),
		}),
	},
});

export const bare = migration({});

export const partial = migration({
	// @ts-expect-error with no transform, a snapshot answers the opening whole, its input among it
	snapshot: () => ({ passed: [], open: [] }),
});

export const own = flow("T.a", body, {
	version: "2",
	input: Input,
	migrations: {
		// @ts-expect-error a transform states its input, which it may not leave to the old one's unknown
		"1": migration({ transform: (snapshot) => snapshot }),
	},
});

export const unstated = () =>
	// @ts-expect-error a flow states its input's schema
	flow("T.a", body, { version: "1" });

export const transformed = () =>
	flow("T.a", (_) => Effect.void, {
		version: "1",
		// @ts-expect-error the body is handed what the journal holds, so its schema reads no other form
		input: Schema.Struct({ at: Schema.DateFromString }),
	});

const Id = Schema.String.pipe(Schema.brand("OrderId"));
const Branded = Schema.Struct({ id: Id });

export const branded = () =>
	flow("T.a", (input) => Effect.succeed(input.id), {
		version: "1",
		// @ts-expect-error the journal holds the brand's text, so the schema is stated by its type
		input: Branded,
	});

export const typed = () =>
	flow("T.a", (input) => Effect.succeed(input.id satisfies typeof Id.Type), {
		version: "1",
		input: Schema.toType(Branded),
	});
