import {
	memoryStore,
	requestAt,
	runFlow,
	runService,
	type ScriptedModel,
	type Store,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { useSignalBytes } from "@psytogen/runtime";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../../test/callers.ts";
import { memoryUsers } from "../../../../test/users.ts";
import { TEST_MODEL, withTestModel } from "../../../providers/models/models.ts";
import { useFlowStore, useFlows } from "../../../providers/offers/offers.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../Agent/facts.ts";
import { answer } from "../../Auth/services/answer.ts";
import { NONE } from "../../Journal/limits.ts";
import { testDeps } from "../deps.ts";
import { {{flow}}Send } from "../services/{{flow}}Send.ts";
import { entityId, versions } from "{{records}}/facts.ts";
import { mayRead, REFUSED } from "{{records}}/rule.ts";
import { sampleFacts } from "{{records}}/samples.ts";
import { definition, NAME } from "./{{flow}}.ts";
import { RULES } from "./{{flow}}.tools.ts";

type Limits = NonNullable<Parameters<typeof definition>[1]>;

const UNCAPPED: Limits = {
	BUDGET: NONE,
	SUMMARY_BUDGET: NONE,
	SEGMENTS: NONE,
	TURNS: NONE,
	RECENT: NONE,
	MESSAGE_WITHIN: NONE,
	REPLY_WITHIN: NONE,
	DELEGATIONS: NONE,
	OUTPUT_TOKENS: NONE,
	MAX_ASK_FILE_BYTES: NONE,
};

const FLOW_ID = `${NAME}:c-1`;
const STARTER = "ada";

const configure = (store: Store, id: string, fields: object = {}) =>
	Effect.runPromise(
		store.append([
			{
				entityId: agentId(id),
				facts: [
					{
						type: "AgentConfigured",
						id,
						persona: "You answer questions.",
						model: TEST_MODEL,
						tools: ["get"],
						callers: ["signed-in"],
						by: "admin",
						...fields,
					},
				],
				versions: agentVersions,
			},
		]),
	);

const agentTypeOf = (model: ScriptedModel) =>
	definition(
		testDeps({ models: withTestModel(model), pages: new Map() }),
		UNCAPPED,
	);

type AgentType = ReturnType<typeof agentTypeOf>;

const turn = (store: Store, subject: AgentType, id = FLOW_ID) =>
	Effect.runPromise(
		Effect.result(
			runFlow(subject, {
				store,
				id,
				input: { id: "c-1", agent: "support" },
				worker: "test",
				by: userParty(STARTER),
			}).pipe(memoryUsers({})),
		),
	);

const calling = { source: "trpc" as const, address: TEST_ADDRESS };

const read = (id: string) => ({ tool: { name: "get", input: { id } } });

const created = (store: Store, id: string, by?: string) =>
	Effect.runPromise(
		store.append([
			{
				entityId: entityId(id),
				facts: sampleFacts(id, by).slice(0, 1),
				versions,
			},
		]),
	);

const counting = (store: Store, loads: Map<string, number>): Store => ({
	...store,
	load: (id, options) => {
		if (options?.upTo === undefined) loads.set(id, (loads.get(id) ?? 0) + 1);
		return store.load(id, options);
	},
});

const admits = async (by: string, owner: string | undefined) =>
	mayRead({ source: "agent", user: { id: by, role: null } }, { owner });

const looked = (admitted: boolean, id: string) =>
	admitted
		? { type: "tool_called", name: "get", output: { seq: 1 } }
		: {
				type: "tool_unavailable",
				name: "get",
				reason: REFUSED.reason(id),
				next: REFUSED.next,
			};

beforeEach(() => {
	useSignalBytes({ maxBytes: 1024 });
});

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useSignalBytes(undefined);
});

describe(`${NAME} offered get`, () => {
	test("get runs at once for the person the agent acts for, as the module's read rule answers them: a record another person created and one created by nobody, each read or refused as the rule answers, a refused one never loaded; in a delegate's conversation the read is for its parent's starter, of a record that starter created", async () => {
		const loads = new Map<string, number>();
		const store = counting(memoryStore(), loads);
		useFlowStore(store);
		await configure(store, "support", {
			tools: ["get", "delegate"],
			delegates: ["billing"],
		});
		await configure(store, "billing");
		const others = "{{Records}}-1";
		const nobodys = "{{Records}}-2";
		const own = "{{Records}}-3";
		await created(store, others, "grace");
		await created(store, nobodys);
		await created(store, own, STARTER);
		const subject = agentTypeOf(
			scriptedModel([
				read(others),
				read(nobodys),
				{
					tool: {
						name: "access",
						input: {
							name: "delegate",
							input: { agent: "billing", task: "Look." },
							why: "Billing knows.",
						},
					},
				},
				{ text: "Asked." },
				read(own),
				{ text: "Looked." },
			]),
		);
		useFlows([subject]);
		await turn(store, subject);
		await Effect.runPromise(
			runService(
				{{flow}}Send,
				{ id: "c-1", payload: { text: "Show me both." } },
				{ ...calling, user: { id: STARTER } },
				store,
			),
		);
		await turn(store, subject);
		await Effect.runPromise(
			runService(
				answer,
				{ request: requestAt(FLOW_ID, "turn-1-3/access"), granted: true },
				{ ...calling, user: { id: STARTER } },
				store,
			),
		);
		await turn(store, subject);
		const child = `${FLOW_ID}~2`;
		await turn(store, subject, child);
		for (const [id, owner, flow, step] of [
			[others, "grace", FLOW_ID, "turn-1-1/get"],
			[nobodys, undefined, FLOW_ID, "turn-1-2/get"],
			[own, STARTER, child, "task-1/get"],
		] as const) {
			const admitted = await admits(STARTER, owner);
			const ran = (await Effect.runPromise(store.load(flow))).find(
				(fact) => fact.kind === "step_completed" && fact.payload.step === step,
			)?.payload;
			expect(ran, id).toMatchObject({ result: looked(admitted, id) });
			expect(loads.get(entityId(id)) ?? 0, id).toBe(admitted ? 1 : 0);
		}
	});

	test("RULES names get by the module's read rule, the rule a request for it asks once its offer is marked approval: true", () => {
		expect(RULES.get).toBe(mayRead);
	});
});
