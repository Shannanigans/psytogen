import { Context, Effect, Schema } from "effect";
import { flowBody } from "./door.js";
import { scriptedModel } from "./model.js";
import type { Tool } from "./tool.js";
import { answered, ask, askUntil, tool, unavailable } from "./tool.js";

class Db extends Context.Service<
	Db,
	{ readonly query: Effect.Effect<string> }
>()("Db") {}

export const refused = tool({
	name: "query",
	description: "Query the database",
	input: Schema.Struct({}),
	run: () =>
		// @ts-expect-error a tool's run may not require a service
		Effect.gen(function* () {
			const db = yield* Db;
			return yield* db.query;
		}),
});

export const allowed = tool({
	name: "echo",
	description: "Echo a text",
	input: Schema.Struct({ text: Schema.String }),
	run: ({ text }) => Effect.succeed(text),
});

export const asks = flowBody(
	ask("triage", scriptedModel([]), { prompt: "p", tools: [allowed] }),
);

export const loops = flowBody(
	askUntil("turn", scriptedModel([]), {
		prompt: "p",
		tools: [allowed],
		turns: 2,
	}),
);

export const answers = tool({
	name: "search",
	description: "Search the documents",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) =>
		Effect.succeed(
			query === ""
				? unavailable("no query", "ask the person what to search for")
				: answered({ sources: [query] }, { reads: ["Document-1"] }),
		),
});

export const keyed = tool({
	name: "shell",
	description: "Run a command",
	input: Schema.Struct({ command: Schema.String }),
	run: ({ command }) => Effect.succeed({ output: command }),
});
export const itsOutput: Tool<{ readonly command: string }, { output: string }> =
	keyed;

const Priority = Schema.Struct({ priority: Schema.Literals(["low", "high"]) });
export const shapedValue = ask("triage", scriptedModel([]), {
	prompt: "p",
	shape: Priority,
}).pipe(
	Effect.map((answer): "low" | "high" | undefined =>
		answer.type === "model_answered" ? answer.value.priority : undefined,
	),
);
export const unshapedValue = ask("triage", scriptedModel([]), {
	prompt: "p",
}).pipe(
	Effect.map((answer) =>
		// @ts-expect-error an ask given no shape answers no value
		answer.type === "model_answered" ? answer.value : undefined,
	),
);
