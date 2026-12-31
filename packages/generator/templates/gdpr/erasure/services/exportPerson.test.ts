import {
	agentTool,
	ask,
	type Calling,
	flow,
	memoryStore,
	offer,
	runFlow,
	runService,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import { begunAt, given, reached, SHARED_REFUSED } from "../exporting.ts";
import { holdings } from "../holdings.ts";
import { EXPORT_PERSON_REFUSED, EXPORT_REFUSED } from "../rule.ts";
import { exported } from "./exported.ts";
import { exportPerson } from "./exportPerson.ts";

test("exportPerson refuses everybody but an admin asking for it themself, in the same words whoever is named; exported refuses a stranger", async () => {
	for (const source of ["trpc", "agent", "mcp"] as const) {
		for (const role of [null, ...ROLES]) {
			for (const user of [undefined, { id: "bob", role }]) {
				if (source !== "agent" && user?.role === ADMIN) continue;
				for (const person of ["bob", "ada", "nobody"]) {
					expect(
						await Effect.runPromise(
							Effect.result(
								runService(
									exportPerson,
									{ person },
									callerOn(source, user),
									memoryStore(),
								),
							),
						),
						`${source} ${JSON.stringify(user)} ${person}`,
					).toMatchObject({ _tag: "Failure", failure: EXPORT_PERSON_REFUSED });
				}
			}
		}
		expect(
			await Effect.runPromise(
				Effect.result(
					runService(exported, {}, callerOn(source, undefined), memoryStore()),
				),
			),
		).toMatchObject({ _tag: "Failure", failure: EXPORT_REFUSED });
	}
});

test("an always-on agent, each of its segments and a task it handed on are refused a person's data whatever tool or service asks it; a conversation of their own is let past that", async () => {
	const refusedIn = async (flow: string) => {
		const caller: Calling = { source: "agent", user: { id: "ada" }, flow };
		const ran = await Effect.runPromise(
			Effect.exit(runService(exported, {}, caller, memoryStore())),
		);
		return JSON.stringify(ran).includes(SHARED_REFUSED.reason);
	};
	for (const flow of ["agent:all", "agent:all#2", "agent:all~delegate-1"]) {
		expect(await refusedIn(flow), flow).toBe(true);
	}
	expect(await refusedIn("Order.triage:agent:all")).toBe(false);

	const store = memoryStore();
	const tools = [agentTool(exported)];
	const talk = offer(
		flow(
			"Erasure.probe",
			() =>
				ask(
					"a",
					scriptedModel([
						{ tool: { name: "exported", input: {} } },
						{ text: "told" },
					]),
					{ prompt: "p", tools },
				),
			{ version: "1", input: Schema.Struct({}) },
		),
		tools,
	);
	await Effect.runPromise(
		runFlow(talk, {
			store,
			id: "agent:all",
			input: {},
			worker: "test",
			by: userParty("ada"),
		}),
	);
	const written = JSON.stringify(
		await Effect.runPromise(store.load("agent:all")),
	);
	expect(written).toContain(SHARED_REFUSED.reason);
	expect(written).not.toContain('"items"');
});

test("pages of any size walk every holding once, in order, and a before that is no page's next begins nowhere", () => {
	const held: Readonly<Record<string, number>> = { a: 3, none: 0, b: 2, c: 1 };
	const names = Object.keys(held);
	const walk = (limit: number) => {
		const items: string[] = [];
		let before: string | undefined;
		do {
			let so = begunAt({ before, limit }, names);
			if (so === undefined) throw new Error(`${before} is no page's next`);
			for (const name of names) {
				so = reached(so, name);
				if (!so.reading) continue;
				const from = Number(so.after ?? 0);
				const to = Math.min(held[name] ?? 0, from + limit - so.items.length);
				so = given(so, name, {
					items: Array.from({ length: to - from }, (_, i) => ({
						id: `${name}${from + i}`,
						data: null,
					})),
					...(to < (held[name] ?? 0) ? { next: String(to) } : {}),
				});
			}
			items.push(...so.items.map(({ id }) => id));
			before = so.next;
		} while (before !== undefined);
		return items;
	};
	for (const limit of [1, 2, 3, 4, 50]) {
		expect(walk(limit), `${limit}`).toEqual([
			"a0",
			"a1",
			"a2",
			"b0",
			"b1",
			"c0",
		]);
	}
	expect(begunAt({ before: "x:1" }, names)).toBeUndefined();
	expect(Object.keys(holdings).at(-1)).toBe("accounts");
});
