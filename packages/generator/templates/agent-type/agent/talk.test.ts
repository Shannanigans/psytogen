import {
	type Calling,
	memoryStore,
	runService,
	type Store,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test, vi } from "vitest";
import { callerOn } from "../../../test/callers.ts";
import { decide } from "./decide.ts";
import { entityId, versions } from "./facts.ts";
import { noAgentLine, unanswered } from "./gateways/unanswered.ts";
import { TALK_REFUSED } from "./rule.ts";
import { talk } from "./services/talk.ts";
import { initial } from "./state.ts";

const CONFIGURED = decide(initial, {
	type: "configure",
	id: "support",
	persona: "Answers customers.",
	model: "fast",
	tools: ["get", "refund"],
	callers: ["role:staff", "user:bob"],
	by: "user-1",
});

const record = (store: Store, facts: object[], id = "support") =>
	Effect.runPromise(
		store.append([{ entityId: entityId(id), facts: facts as never, versions }]),
	);

describe("the agents' talk", () => {
	test("talk answers the tools to a caller holding an address the agent's callers name, matched exactly; every other caller, and any caller of an unknown agent, a retired one, one recording no callers or only addresses no caller holds, is refused in the same words", async () => {
		const store = memoryStore();
		await record(store, CONFIGURED);
		await record(
			store,
			[{ ...CONFIGURED[0], id: "open", callers: ["signed-in"] }],
			"open",
		);
		await record(
			store,
			[{ ...CONFIGURED[0], id: "admins", callers: ["role:admin"] }],
			"admins",
		);
		const { callers: _, ...none } = CONFIGURED[0] as { callers?: unknown };
		await record(store, [{ ...none, id: "silent" }], "silent");
		await record(
			store,
			[
				{
					...CONFIGURED[0],
					id: "outside",
					callers: ["agent:billing", "webhook:billing"],
				},
			],
			"outside",
		);
		await record(
			store,
			[...CONFIGURED, { type: "AgentRetired", by: "user-1" }],
			"retired",
		);
		const users: Record<string, Calling["user"]> = {
			nobody: undefined,
			ada: { id: "ada", role: null },
			bob: { id: "bob", role: null },
			carol: { id: "carol", role: "staff" },
			Bob: { id: "Bob", role: "Staff" },
			root: { id: "root", role: "admin" },
		};
		const answered: Record<string, string[]> = {
			support: ["bob", "carol"],
			open: ["ada", "bob", "carol", "Bob", "root"],
			admins: ["root"],
		};
		for (const agent of [
			"support",
			"open",
			"admins",
			"silent",
			"outside",
			"retired",
			"absent",
		]) {
			for (const [name, user] of Object.entries(users)) {
				for (const source of ["trpc", "command", "step"] as const) {
					const result = await Effect.runPromise(
						Effect.result(
							runService(talk, { id: agent }, callerOn(source, user), store),
						),
					);
					expect(
						result._tag === "Success" ? result.success : result.failure,
						`${agent} ${name} ${source}`,
					).toEqual(
						answered[agent]?.includes(name)
							? ["get", "refund"]
							: { reason: TALK_REFUSED.reason(agent), next: TALK_REFUSED.next },
					);
				}
			}
		}
	});

	test("where no agent answers a person, the server's log names them and their role, and no agent, once a person however often they ask", () => {
		expect(noAgentLine({ id: "eve", role: null })).toBe(
			"agents: no agent answers user:eve (no role); let them talk with one by naming user:eve, signed-in or a role they hold among an agent's callers (agent.configure)\n",
		);
		expect(noAgentLine({ id: "eve", role: "staff" })).toContain("(role staff)");
		const written = vi
			.spyOn(process.stderr, "write")
			.mockImplementation(() => true);
		try {
			for (const id of ["mia", "mia", "mia", "noor"]) {
				Effect.runSync(unanswered({ id, role: null }));
			}
			expect(written.mock.calls.map(([line]) => line)).toEqual([
				noAgentLine({ id: "mia", role: null }),
				noAgentLine({ id: "noor", role: null }),
			]);
		} finally {
			written.mockRestore();
		}
	});
});
