import { Effect, Schema } from "effect";
import { continueAs, flow, step } from "./flow.js";
import type { InstanceRead } from "./instances.js";
import { over } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { startFlow } from "./runner.js";
import { isOutsideEnd } from "./states.js";
import type { Fact } from "./store.js";

const body = () => Effect.succeed(1);

// @ts-expect-error a flow declares its version: no options
export const bare = () => flow("X.y", body);

// @ts-expect-error a flow declares its version: options without one
export const unversioned = () => flow("X.y", body, { waits: {} });

export const versioned = () =>
	flow("X.y", body, { version: "1", input: Schema.Null, waits: {} });

const taking = flow("X.y", (_) => Effect.void, {
	version: "1",
	input: Schema.Struct({ id: Schema.String }),
});
export const named = () =>
	// @ts-expect-error a start is given the flow's definition, not its name
	startFlow(memoryStore(), { flow: "X.y", id: "X.y:1", input: { id: "1" } });
export const overridden = () =>
	startFlow(memoryStore(), {
		flow: taking,
		id: "X.y:1",
		input: { id: "1" },
		// @ts-expect-error a start states no version of its own
		version: "2",
	});
export const mistaken = () =>
	// @ts-expect-error a start's input is the body's
	startFlow(memoryStore(), { flow: taking, id: "X.y:1", input: null });

export const started = () =>
	startFlow(memoryStore(), {
		flow: taking,
		id: "X.y:1",
		input: { id: "1" },
	});

export const typed = () =>
	flow(
		"X.y",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				const note = yield* waitFor("note");
				const text: string = note.text;
				// @ts-expect-error the schema of note has no field missing
				note.missing;
				const done: undefined = yield* waitFor("done");
				const either = yield* waitFor("note", { or: ["done"], within: 1 });
				if ("took" in either && either.took === "note") {
					const again: string = either.payload.text;
					return [text, again, done];
				}
				// @ts-expect-error retry is the engine's
				yield* waitFor("retry");
				// @ts-expect-error a name the waits do not list
				yield* waitFor("other");
				return [text];
			}),
		{
			version: "1",
			input: Schema.Undefined,
			waits: {
				note: {
					answer: "anyone",
					payload: Schema.Struct({ text: Schema.String }),
				},
				done: { answer: "anyone" },
				retry: { answer: "anyone" },
			},
		},
	);

export const unlisted = () =>
	flow(
		"X.y",
		// @ts-expect-error no waits listed, so no name
		(_, { waitFor }) => waitFor("any"),
		{ version: "1", input: Schema.Undefined },
	);

export const closedOutside = () =>
	flow(
		"X.y",
		// @ts-expect-error a body has no unit of work, so continueAs outside a step
		() => continueAs({ summary: "s" }),
		{ version: "1", input: Schema.Null },
	);

export const closedInStep = () =>
	flow("X.y", () => step("close", continueAs({ summary: "s" })), {
		version: "1",
		input: Schema.Null,
	});

export const outsideOnJournal = (end: Fact) => isOutsideEnd(end);
export const outsideOnRow = ({ life }: InstanceRead) =>
	// @ts-expect-error a row's end does not say it
	over(life) && isOutsideEnd(life.end);
