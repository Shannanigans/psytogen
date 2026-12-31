import type { Gate } from "@psytogen/runtime";
import { Effect } from "effect";
import { registry } from "../Policies/registry.ts";
import { answersOf } from "./answers.ts";
import { entityId } from "./facts.ts";
import { isStopped, owedOf } from "./owed.ts";

export const POLICIES_OWED = "POLICIES_OWED";

/** Whoever owes an acceptance reaches only the services a module's registration names in `ungated`; a consent owed stops nothing. */
export const gate: Gate = {
	owes: (id) =>
		Effect.map(answersOf(id), (answers) =>
			isStopped(owedOf(registry, answers, new Date())),
		),
	refusal: {
		reason: "a policy in force is not accepted yet",
		next: "read the policies you have not accepted and accept them, then try again",
		kind: "forbidden",
		code: POLICIES_OWED,
	},
	again: (stale, id) => stale === entityId(id),
};
