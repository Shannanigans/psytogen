import { writeSync } from "node:fs";
import {
	type Model,
	SCRIPTED_USAGE,
	scriptedModel,
	workerMain,
} from "@psytogen/flow";
import { agentType } from "@psytogen/runtime";
import { Effect } from "effect";
import {
	AGENT,
	atAgentId,
	LOOK,
	NAME,
	ORDER,
	optionsOf,
	TEST_MODEL,
} from "../fixtures/agent-type.ts";

const { KILL_AFTER, KILL_ON, SCRIPT, MODE, ACTS, TURNS } = process.env;

const scripted = scriptedModel(JSON.parse(SCRIPT ?? "[]"));

const echoed: Model = {
	call: (request) => {
		const last = request.messages.at(-1);
		const said = request.messages.findLast((each) => each.role === "user");
		const text = said?.role === "user" ? said.text : "";
		return Effect.succeed(
			last?.role === "user" && text.includes(LOOK)
				? {
						tool: { name: "lookup", input: { id: ORDER } },
						usage: SCRIPTED_USAGE,
					}
				: { text: `R:${text.slice(0, 40)}`, usage: SCRIPTED_USAGE },
		);
	},
};

const model: Model = {
	call: (request) => {
		writeSync(1, `asked ${JSON.stringify(request.messages)}\n`);
		return (SCRIPT === undefined ? echoed : scripted).call(request);
	},
};

const always = atAgentId(ACTS === "itself" ? "itself" : "sender");

const limits =
	TURNS === undefined
		? always.limits
		: { ...always.limits, TURNS: Number(TURNS) };

const subject = agentType(NAME, {
	...optionsOf({ [TEST_MODEL]: model }, limits),
	...always,
	limits,
});

workerMain({
	flows: [subject],
	start:
		MODE === "start"
			? [
					{
						flow: subject,
						id: AGENT,
						input: { id: "support", agent: "support" },
						by: "user:admin",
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
											fact.step === KILL_AFTER &&
											(KILL_ON === undefined || write.entityId === KILL_ON),
									),
								);
								if (answered) process.kill(process.pid, "SIGKILL");
							}),
						),
				}),
});
