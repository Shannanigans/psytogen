import { writeFileSync } from "node:fs";
import { scriptedModel, workerMain } from "@psytogen/flow";
import { agentType } from "@psytogen/runtime";
import { Effect } from "effect";
import { NAME, optionsOf, TEST_MODEL } from "../fixtures/agent-type.ts";

const model = scriptedModel([
	{ text: "Hello." },
	{ text: "Hello again." },
	{ text: "They said hello twice." },
]);

const subject = agentType(
	NAME,
	optionsOf(
		{ [TEST_MODEL]: model },
		{
			BUDGET: undefined,
			SUMMARY_BUDGET: undefined,
			SEGMENTS: undefined,
			TURNS: 2,
			RECENT: 2,
			MESSAGE_WITHIN: undefined,
			REPLY_WITHIN: undefined,
			DELEGATIONS: undefined,
			OUTPUT_TOKENS: undefined,
			MAX_ASK_FILE_BYTES: undefined,
		},
	),
);

const { KILL_AFTER, CALLS } = process.env;

if (CALLS !== undefined) {
	process.on("exit", () => writeFileSync(CALLS, String(model.calls.length)));
}

workerMain({
	flows: [subject],
	start:
		process.env.MODE === "start"
			? [
					{
						flow: subject,
						id: `${subject.name}:c-1`,
						input: { id: "c-1", agent: "support" },
						by: "user:ada",
					},
				]
			: [],
	untilIdle: true,
	store:
		KILL_AFTER === undefined
			? undefined
			: (store) => ({
					...store,
					append: (writes, options) =>
						Effect.tap(store.append(writes, options), () =>
							Effect.sync(() => {
								const answered = writes.some((write) =>
									write.facts.some(
										(fact) =>
											fact.type === "step_completed" &&
											fact.step === KILL_AFTER,
									),
								);
								if (answered) process.kill(process.pid, "SIGKILL");
							}),
						),
				}),
});
