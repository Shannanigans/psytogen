import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { agentRun } from "../../Journal/registry.ts";
import { unanswered } from "../gateways/unanswered.ts";
import { listAgents } from "../readModels/agents.ts";
import { mayTalk } from "../rule.ts";
import { callersOf } from "../state.ts";

export const available = service({
	name: "available",
	description:
		"Lists the agents that answer its caller, as talk admits them, by id, a page at a time (before: the next a full page answers): each one's id and whether it runs at agent:<id>, taking messages; never one that does not answer them, nor anything else of an agent. Refused to a caller acting through an agent's tool.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.agent !== undefined) {
				return yield* refuse(
					"the agents a person may talk with are read by that person, never by an agent's tool",
					"ask the person to open the page",
				);
			}
			const { items, next } = yield* listAgents(pageOf(page), (state) =>
				mayTalk(caller, { callers: callersOf(state) }),
			);
			if (items.length === 0 && page.before === undefined && caller.user) {
				yield* unanswered(caller.user);
			}
			const agents: { id: string; running: boolean }[] = [];
			for (const { id } of items) {
				agents.push({ id, running: (yield* agentRun(id)) === "running" });
			}
			return next === undefined ? { items: agents } : { items: agents, next };
		}),
});
