import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { listAgents } from "../readModels/agents.ts";
import { admits, REFUSED } from "../rule.ts";

export const list = service({
	name: "list",
	description:
		"Lists every agent, by id, a page at a time (before: the next a full page answers): each one's standing, model, role, tools, delegates, callers, who configured it and the seq of its last fact, never its persona or responsibilities.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			if (!admits(yield* Caller)) {
				return yield* refuse(REFUSED.reason(), REFUSED.next);
			}
			return yield* listAgents(pageOf(page));
		}),
});
