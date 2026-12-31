import {
	correctCosts,
	postgresStore,
	runFlow,
	runService,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { agentType } from "../../src/agent-type.ts";
import {
	AGENT_VERSIONS,
	agentId,
	NAME,
	optionsOf,
	post,
	TEST_MODEL,
} from "../fixtures/agent-type.ts";

const LONG = { model: "scripted", input: 1_000_000, output: 0 };
const TWO = 0.6;
const THREE = 0.9;

test("a conversation closed into its third segment, its first summary's cost corrected: the third's summaries' budget counts the difference, and its own summary is refused once they have spent it", async () => {
	const subject = agentType(
		NAME,
		optionsOf(
			{
				[TEST_MODEL]: scriptedModel([
					{ text: "a1" },
					{ text: "the first", usage: LONG },
					{ text: "a2" },
					{ text: "the second", usage: LONG },
					{ text: "a3" },
				]),
			},
			{
				BUDGET: 5,
				SUMMARY_BUDGET: THREE,
				TURNS: 1,
				RECENT: 2,
				OUTPUT_TOKENS: 100,
			} as Parameters<typeof optionsOf>[1],
		),
	);
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows: [subject] });
					yield* store.setup;
					yield* store.append([
						{
							entityId: agentId("support"),
							facts: [
								{
									type: "AgentConfigured",
									id: "support",
									persona: "You take orders.",
									model: TEST_MODEL,
									tools: [],
									callers: ["signed-in"],
									by: "admin",
								},
							],
							versions: AGENT_VERSIONS,
						},
					]);
					const ids = [`${NAME}:c-1`, `${NAME}:c-1#2`, `${NAME}:c-1#3`];
					const pass = (id: string) =>
						Effect.exit(
							runFlow(subject, {
								store,
								id,
								input: { id: "c-1", agent: "support" },
								worker: "test",
								by: userParty("ada"),
							}),
						);
					const say = (id: string) =>
						Effect.gen(function* () {
							yield* pass(id);
							yield* runService(
								post,
								{ to: `flow:${NAME}:c-1`, text: "hello" } as unknown as {
									text: string;
								},
								{ source: "command", user: { id: "ada" } },
								store,
							);
							return yield* pass(id);
						});
					const [first, second, third] = ids as [string, string, string];
					yield* say(first);
					yield* say(second);
					const handed = Effect.map(
						store.load(third),
						(facts) =>
							facts.findLast(({ payload }) => payload.handed !== undefined)
								?.payload.handed,
					);
					const spent = (credits: number) => ({
						spent: 0,
						spentBy: [{ step: "summary", spent: credits }],
					});
					expect(yield* handed).toEqual(spent(TWO));
					const call = (yield* store.load(first)).find(
						({ kind, payload }) =>
							kind === "step_completed" && payload.step === "summary",
					);
					yield* correctCosts(
						store,
						first,
						new Map([[Number(call?.seq), TWO]]),
						{ reason: "the page" },
					);
					expect(yield* handed).toEqual(spent(THREE));
					expect(yield* say(third)).toMatchObject({
						value: { ended: "budget" },
					});
				}),
			),
		),
	);
}, 60_000);
