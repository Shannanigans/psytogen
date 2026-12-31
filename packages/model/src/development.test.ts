import type { ModelRequest } from "@psytogen/flow";
import { ask, ERASED_FILE, flow, memoryStore, runFlow } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
	DEVELOPMENT_MODEL,
	developmentModel,
	NOT_A_REAL_MODEL,
} from "./index.js";

const REQUEST: ModelRequest = {
	instructions: "You help.",
	messages: [
		{ role: "user", text: "first" },
		{ role: "model", parts: [{ type: "text", text: "earlier" }] },
		{ role: "user", text: "hello" },
	],
	tools: [{ name: "lookup", description: "Looks up an order by its id." }],
};

describe("the development model", () => {
	it("answers any request, by call and by stream alike, with a text that says it is no real model and repeats the last message, spending nothing", async () => {
		const model = developmentModel();
		const answer = {
			text: `${NOT_A_REAL_MODEL} You said: "hello"`,
			usage: { model: DEVELOPMENT_MODEL, input: 0, output: 0 },
		};
		expect(await Effect.runPromise(model.call(REQUEST))).toEqual(answer);
		const emitted: string[] = [];
		const streamed = await Effect.runPromise(
			model.stream(REQUEST, (text) => Effect.sync(() => emitted.push(text))),
		);
		expect(streamed).toEqual(answer);
		expect(emitted.join("")).toBe(answer.text);
		expect(model.id).toBe(DEVELOPMENT_MODEL);
	});

	it("names each file the last message carries by its media type and size, and an erased one by its line", async () => {
		const answer = await Effect.runPromise(
			developmentModel().call({
				messages: [
					{
						role: "user",
						text: "Look",
						files: [
							{
								type: "file",
								mediaType: "image/png",
								bytes: new Uint8Array(3),
							},
							{ type: "text", text: ERASED_FILE },
						],
					},
				],
				tools: [],
			}),
		);
		expect("text" in answer && answer.text).toBe(
			`${NOT_A_REAL_MODEL} You said: "Look" and sent image/png of 3 bytes, ${ERASED_FILE}`,
		);
	});

	it("given a shape, answers JSON of the plainest value it admits, which the ask decodes, a member that would recur skipped", async () => {
		interface Link {
			readonly next: Link | null;
		}
		const Link: Schema.Codec<Link> = Schema.Struct({
			next: Schema.NullOr(Schema.suspend((): Schema.Codec<Link> => Link)),
		});
		const Triage = Schema.Struct({
			priority: Schema.Literals(["low", "high"]),
			reason: Schema.String,
			tags: Schema.Array(Schema.String),
			urgent: Schema.Boolean,
			count: Schema.Number,
			size: Schema.Int,
			chain: Link,
			note: Schema.optional(Schema.String),
		});
		const definition = flow(
			"triage",
			() =>
				ask("triage", developmentModel(), { prompt: "hello", shape: Triage }),
			{ version: "1", input: Schema.Undefined },
		);
		const answer = await Effect.runPromise(
			runFlow(definition, {
				store: memoryStore(),
				id: "f:triage-1",
				input: undefined,
				worker: "w1",
			}),
		);
		expect(answer.type === "model_answered" && answer.value).toEqual({
			priority: "low",
			reason: `${NOT_A_REAL_MODEL} You said: "hello"`,
			tags: [],
			urgent: false,
			count: 0,
			size: 0,
			chain: { next: null },
		});
	});
});
