import {
	type Calling,
	memoryStore,
	type Refusal,
	runService,
	type StaleWrite,
	type Store,
	type StoreError,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, describe, expect, test } from "vitest";
import { called, callerOn, TEST_ADDRESS } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore } from "../../providers/offers/offers.ts";
import { ADMIN, ROLES } from "../../providers/procedures/roles.ts";
import { configurationOf } from "./configuration.ts";
import { entityId, versions } from "./facts.ts";
import { moduleRouter } from "./router.ts";
import { admits, REFUSED } from "./rule.ts";
import { configure, PROJECT } from "./services/configure.ts";
import { list } from "./services/list.ts";
import { retire } from "./services/retire.ts";

const ROLE = admittedRole((role) =>
	admits({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "user-1", role },
	}),
);

const configurationOn = (store: Store, id: string) =>
	Effect.runPromise(configurationOf(store, id));

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function sessionOf(id: string, role: string | null): Session {
	return { user: { id, role } };
}

const admin = (id = "user-1") => sessionOf(id, ROLE);

const callerAs = (session: Session) =>
	moduleRouter.createCaller(called(session));

const SUPPORT = {
	id: "support",
	persona: "Answers customers.",
	model: PROJECT.models?.[0] ?? "fast",
	tools: ["get", "refund"],
	callers: ["role:staff"],
};

function useMemoryStore(): Store {
	const store = memoryStore();
	useFlowStore(store);
	return store;
}

const factsOf = (store: Store, id: string) =>
	Effect.runPromise(store.load(entityId(id)));

function counted(store: Store, loads: string[]): Store {
	return new Proxy<Store>(
		{
			...store,
			load: (id, options) => {
				loads.push(id);
				return store.load(id, options);
			},
		},
		{
			has: (target, key) => {
				if (key === "sql") loads.push("query");
				return Reflect.has(target, key);
			},
		},
	);
}

function racing(store: Store, id: string): Store {
	let raced = false;
	return {
		...store,
		load: (entity, options) =>
			store.load(entity, options).pipe(
				Effect.tap(() => {
					if (raced || entity !== entityId(id)) return Effect.void;
					raced = true;
					const other = { ...SUPPORT, model: "deep", by: "u" };
					return Effect.orDie(
						store.append([
							{
								entityId: entityId(id),
								facts: [{ type: "AgentConfigured", ...other }],
								versions,
							},
						]),
					);
				}),
			),
	};
}

afterEach(() => useFlowStore(undefined));

describe("the agents' services, through the module's router", () => {
	test("configure records AgentConfigured at version 1, by the caller's user, and answers its seq", async () => {
		const store = useMemoryStore();
		await expect(callerAs(admin()).configure(SUPPORT)).resolves.toEqual({
			id: "support",
			seq: 1,
		});
		const [fact] = await factsOf(store, "support");
		expect(fact).toMatchObject({
			kind: "AgentConfigured",
			version: 1,
			payload: { ...SUPPORT, by: "user-1" },
		});
		expect(await configurationOn(store, "support")).toMatchObject({
			tools: ["get", "refund"],
			callers: ["role:staff"],
		});
	});

	test("the recorded by is the caller's, never the input's", async () => {
		const store = memoryStore();
		const forged = { ...SUPPORT, by: "someone-else" };
		await Effect.runPromise(
			runService(
				configure,
				forged,
				{
					source: "mcp",
					address: TEST_ADDRESS,
					user: { id: "user-1", role: ROLE },
				},
				store,
			),
		);
		useFlowStore(store);
		await callerAs(admin("user-2")).configure(forged);
		expect(
			(await factsOf(store, "support")).map((fact) => fact.payload.by),
		).toEqual(["user-1", "user-2"]);
	});

	test("retire records AgentRetired by the caller's user; the agent is then retired", async () => {
		const store = useMemoryStore();
		await callerAs(admin()).configure(SUPPORT);
		await expect(
			callerAs(admin("user-2")).retire({ id: "support" }),
		).resolves.toEqual({ id: "support", seq: 2 });
		const facts = await factsOf(store, "support");
		expect(facts[1]).toMatchObject({
			kind: "AgentRetired",
			payload: { by: "user-2" },
		});
		expect(await configurationOn(store, "support")).toMatchObject({
			retired: true,
		});
	});

	test("decide's refusal is invalid, BAD_REQUEST, and records nothing: a delegate that is no agent, a tool named twice, a model the project's models do not hold once it has an agent type, no callers, a retired agent", async () => {
		const store = useMemoryStore();
		for (const input of [
			{ ...SUPPORT, delegates: ["triage"] },
			{ ...SUPPORT, tools: ["get", "get"] },
			...(PROJECT.models === undefined
				? []
				: [{ ...SUPPORT, model: "no-such-model" }]),
		]) {
			await expect(callerAs(admin()).configure(input)).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		await expect(
			callerAs(admin()).configure({ ...SUPPORT, callers: [] }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message:
				"agent support would answer no one: name its callers; next: send a configuration its decide takes",
		});
		await callerAs(admin()).configure(SUPPORT);
		await callerAs(admin()).retire({ id: "support" });
		await expect(callerAs(admin()).configure(SUPPORT)).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message:
				"agent support is retired; next: send a configuration its decide takes",
		});
		await expect(
			callerAs(admin()).retire({ id: "support" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await factsOf(store, "support")).toHaveLength(2);
	});

	test("a role roles.ts does not list is refused, BAD_REQUEST, naming the roles; an admin grants any listed role, anyone else the agents' rule admits only their own, another refused FORBIDDEN; a refusal records nothing", async () => {
		const store = useMemoryStore();
		await expect(
			callerAs(admin()).configure({ ...SUPPORT, role: "no-such-role" }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringContaining(ROLES.join(", ")),
		});
		if (ROLE !== ADMIN) {
			await expect(
				callerAs(admin()).configure({ ...SUPPORT, role: ADMIN }),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
		}
		expect(await factsOf(store, "support")).toHaveLength(0);
		const granted = ROLE === ADMIN ? (ROLES.at(-1) ?? ADMIN) : ROLE;
		if (granted !== null) {
			await callerAs(admin()).configure({ ...SUPPORT, role: granted });
			expect(await configurationOn(store, "support")).toMatchObject({
				role: granted,
			});
		}
	});

	test("retiring an agent that is not there is not found, NOT_FOUND, and records nothing", async () => {
		const store = useMemoryStore();
		await expect(
			callerAs(admin()).retire({ id: "absent" }),
		).rejects.toMatchObject({
			code: "NOT_FOUND",
			message:
				"agent absent is unconfigured; next: retire an agent that is configured",
		});
		expect(await factsOf(store, "absent")).toHaveLength(0);
	});

	test("the input bounds an id to 64 characters of letters, digits, _, . and -, and tools and delegates to 64 each, none empty, and takes no configuration without its callers: BAD_REQUEST, nothing recorded", async () => {
		const store = useMemoryStore();
		const { callers: _, ...uncalled } = SUPPORT;
		for (const input of [
			uncalled as typeof SUPPORT,
			{ ...SUPPORT, id: "Agent:support" },
			{ ...SUPPORT, id: " " },
			{ ...SUPPORT, id: "a".repeat(65) },
			{ ...SUPPORT, tools: [""] },
			{ ...SUPPORT, tools: Array.from({ length: 65 }, (_, i) => `t${i}`) },
			{ ...SUPPORT, delegates: Array.from({ length: 65 }, (_, i) => `d${i}`) },
		]) {
			await expect(callerAs(admin()).configure(input)).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		await expect(
			callerAs(admin()).retire({ id: "Agent:support" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await factsOf(store, "support")).toHaveLength(0);
	});

	test("a configuration another landed first, between this call's read and its commit, is a conflict, CONFLICT, and records nothing of the call", async () => {
		const store = memoryStore();
		useFlowStore(racing(store, "support"));
		await expect(callerAs(admin()).configure(SUPPORT)).rejects.toMatchObject({
			code: "CONFLICT",
			message:
				"what this call read changed before its writes landed; next: call it again",
		});
		expect(
			(await factsOf(store, "support")).map((fact) => fact.payload.model),
		).toEqual(["deep"]);
	});

	test("each refuses a caller with no session, UNAUTHORIZED; one the rule does not admit, FORBIDDEN in the rule's words", async () => {
		useMemoryStore();
		const signedOut = callerAs(null);
		for (const call of [
			() => signedOut.configure(SUPPORT),
			() => signedOut.retire({ id: "support" }),
			() => signedOut.list({}),
		]) {
			await expect(call()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		}
		if (ROLE !== null) {
			const other = callerAs(sessionOf("user-3", null));
			const refused = {
				code: "FORBIDDEN",
				message: `${REFUSED.reason()}; next: ${REFUSED.next}`,
			};
			await expect(other.configure(SUPPORT)).rejects.toMatchObject(refused);
			await expect(other.retire({ id: "absent" })).rejects.toMatchObject(
				refused,
			);
			await expect(other.list({})).rejects.toMatchObject(refused);
		}
	});
});

describe("the agents' services, the rule every offer runs", () => {
	test("each asks the module's rule of its caller, whatever its source, before anything is read: one it refuses is refused REFUSED, nothing read or written", async () => {
		const users = [
			undefined,
			{ id: "user-2", role: null },
			{ id: "user-3", role: "another" },
			{ id: "user-1", role: ROLE },
		];
		const sources: Calling["source"][] = [
			"trpc",
			"http",
			"mcp",
			"agent",
			"command",
		];
		for (const source of sources) {
			for (const user of users) {
				const caller = callerOn(source, user);
				const loads: string[] = [];
				const store = memoryStore();
				const runs: Effect.Effect<
					unknown,
					Refusal | StaleWrite | StoreError
				>[] = [
					runService(configure, SUPPORT, caller, counted(store, loads)),
					runService(retire, { id: "support" }, caller, counted(store, loads)),
					runService(list, {}, caller, counted(store, loads)),
				];
				if (admits(caller)) continue;
				for (const run of runs) {
					const result = await Effect.runPromise(Effect.result(run));
					expect(result._tag === "Failure" && result.failure).toEqual({
						reason: REFUSED.reason(),
						next: REFUSED.next,
					});
				}
				expect(loads).toEqual([]);
				expect(await factsOf(store, "support")).toHaveLength(0);
			}
		}
	});

	test("one the rule admits is answered, whatever its source", async () => {
		for (const source of ["trpc", "mcp", "agent", "command"] as const) {
			const store = memoryStore();
			const caller = callerOn(source, { id: "user-1", role: ROLE });
			expect(
				await Effect.runPromise(runService(configure, SUPPORT, caller, store)),
			).toEqual({ id: "support", seq: 1 });
			expect(
				await Effect.runPromise(
					runService(retire, { id: "support" }, caller, store),
				),
			).toEqual({ id: "support", seq: 2 });
		}
	});
});
