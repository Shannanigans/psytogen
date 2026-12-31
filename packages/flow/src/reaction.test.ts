import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { startWrite } from "../test/fixtures/children.ts";
import { ReactionInput } from "./door.js";
import { flow, messageFact, startOf, writesFor } from "./flow.js";
import { memoryStore } from "./memory.js";
import { reactionId } from "./reaction.js";
import { stageStart } from "./service.js";

describe("a reaction's flow", () => {
	it("lists on only where its input is ReactionInput itself, a stricter one that could stop its reader refused, each kind a non-empty string once; its key is <flow>:<entity>@<seq>", () => {
		const reacting = flow("X.react", (input) => Effect.succeed(input.seq), {
			version: "1",
			input: ReactionInput,
			on: ["Placed"],
		});
		expect(reacting.on).toEqual(["Placed"]);
		const stated = "it lists on, so its input is the fact that starts it";
		expect(() =>
			flow("X.plain", (input) => Effect.succeed(input.id), {
				version: "1",
				input: Schema.Struct({ id: Schema.String }),
				// @ts-expect-error: a flow whose input is no ReactionInput lists no on
				on: ["Placed"],
			}),
		).toThrow(`flow X.plain: ${stated}; next: input: ReactionInput`);
		expect(() =>
			flow("X.strict", (input) => Effect.succeed(input.seq), {
				version: "1",
				input: Schema.Struct({
					...ReactionInput.fields,
					entityId: Schema.String.check(Schema.isMaxLength(3)),
				}),
				on: ["Placed"],
			}),
		).toThrow(`flow X.strict: ${stated}; next: input: ReactionInput`);
		for (const on of [[], [""], ["Placed", "Placed"], "Placed", [1]]) {
			expect(() =>
				flow("X.react", (input) => Effect.succeed(input), {
					version: "1",
					input: ReactionInput,
					on: on as never,
				}),
			).toThrow(
				'flow X.react: on must list the kinds of fact that start it, each a non-empty string once; next: on: ["<kind>"]',
			);
		}
		expect(reactionId("X.react", { entityId: "user:ada/inbox", seq: 3 })).toBe(
			"X.react:user:ada/inbox@3",
		);
	});

	it("every entity a reaction may be handed is at most 2048 bytes: a module's write or a party's message on a longer id dies at the commit, naming its length; an engine's start there does not", async () => {
		const died = async (entityId: string, made?: "start" | "message") => {
			const exit = await Effect.runPromiseExit(
				writesFor(
					"service X.do",
					[
						{
							entityId,
							facts: [
								made === "start"
									? Effect.runSync(
											startOf("test", entityId, {
												flow: "X.f",
												input: {},
												takes: Schema.Struct({}),
												version: "1",
											}),
										)
									: made === "message"
										? messageFact(entityId, "hi", {}, undefined, undefined)
										: { type: "Made" },
							],
							fence: made === "start" ? "new" : "any",
						},
					],
					undefined,
					memoryStore(),
				),
			);
			return Exit.isFailure(exit)
				? (Cause.squash(exit.cause) as Error).message
				: undefined;
		};
		const over = (id: string, bytes: number) =>
			`service X.do writes ${JSON.stringify(`${[...id].slice(0, 120).join("")}…`)}, an id of ${bytes} bytes, and a module's entity or a party's takes one of at most 2048; next: give a shorter id`;
		for (const id of ["a".repeat(2048), "é".repeat(1024), "😀".repeat(512)])
			expect(await died(id)).toBeUndefined();
		expect(await died("a".repeat(2049))).toBe(over("a".repeat(2049), 2049));
		expect(await died("é".repeat(1025))).toBe(over("é".repeat(1025), 2050));
		const inbox = `user:${"u".repeat(2038)}/inbox`;
		expect(await died(inbox, "message")).toBe(over(inbox, 2049));
		expect(await died(`X.f:${"a".repeat(2100)}`, "start")).toBeUndefined();
	});

	it("nothing but its facts starts it: a step's started and a service's stageStart die at its reaction's id or any other", async () => {
		const reacting = flow("X.react", (input) => Effect.succeed(input.seq), {
			version: "1",
			input: ReactionInput,
			on: ["Placed"],
		});
		const input = { entityId: "P:1", seq: 1, kind: "Placed" };
		const refused = (of: string) =>
			`${of}: flow X.react lists on, so the facts of those kinds start it and nothing else does; next: write a fact of one of its kinds, or start a flow that lists no on`;
		for (const id of ["X.react:P:1@1", "X.react:other"]) {
			expect(() => startWrite(reacting, id, input)).toThrow(
				refused(`started ${id}`),
			);
			const exit = await Effect.runPromiseExit(
				stageStart(reacting, id, input) as Effect.Effect<boolean>,
			);
			expect(
				Exit.isFailure(exit) && (Cause.squash(exit.cause) as Error).message,
			).toBe(refused(`stageStart ${id}`));
		}
	});
});
