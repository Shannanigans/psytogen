import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Fixed } from "@psytogen/flow";
import {
	type AnyFlow,
	ask,
	flatRate,
	flow,
	memoryStore,
	migration,
	type NewFact,
	priced,
	type Refusal,
	rates,
	type Store,
	StoreError,
	scriptedModel,
	step,
} from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { Effect, Schema } from "effect";
import { afterAll, describe, expect, test } from "vitest";
import {
	instanceMigrated,
	type MigrateOptions,
	migrateText,
	registrationsOf,
} from "./migrate.js";
import { registeredFlow } from "./pipeline.js";
import { run } from "./run.js";

const ID = "Order.ship:1";
const DATABASE = "postgres://alice:secret@127.0.0.1:1/x";
const USAGE =
	"psytogen migrate <flow id>|<Module>.<flow>|--every [--before <step>|--to <seq>] [--apply] [--by <party id>] [--database <url>] [--format text|json]";

const did = (name: string, entities: readonly string[] = []): NewFact => ({
	type: "step_completed",
	step: name,
	result: name,
	worker: "w",
	...(entities.length === 0 ? {} : { entities }),
});

const storeWith = (...facts: NewFact[]): Store => {
	const store = memoryStore();
	const started = {
		type: "flow_started",
		flow: "Order.ship",
		input: {},
		version: "1",
		parent: "Order.fulfil:1",
	};
	Effect.runSync(store.append([{ entityId: ID, facts: [started, ...facts] }]));
	return store;
};

const says = <const N>(name: Fixed<N>) =>
	step(name, Effect.succeed({ result: name }));

const ship: AnyFlow = flow(
	"Order.ship",
	() => Effect.andThen(says("pack"), says("send")),
	{ version: "2", input: Schema.Struct({}), migrations: { "1": migration() } },
);

const migrated = (
	open: () => Effect.Effect<Store, StoreError>,
	options: Partial<MigrateOptions> = {},
	id = ID,
	flowOf = async () => ship,
	standing: readonly string[] = [],
) =>
	Effect.runPromise(
		Effect.match(
			instanceMigrated(
				id,
				{ apply: false, ...options },
				DATABASE,
				{ flowOf, standing },
				open,
			),
			{
				onSuccess: (answer) =>
					migrateText(answer, options.apply === true).stdout,
				onFailure: (refusal: Refusal) => refusal.reason,
			},
		),
	);

const on = (store: Store) => () => Effect.succeed(store);

describe("one instance, on the memory store", () => {
	test("a failed one from before a step that wrote: what it carries, what runs again though what it wrote is kept, which no dry run knows to be safe, and the parent told; the same once applied but for that, and the old id then finds nothing more to cross", async () => {
		const store = storeWith(did("pack"), did("charge\nback", ["Order:1"]), {
			type: "flow_failed",
			error: "no",
		});
		const cut = { before: "charge\nback" };
		const line = (unknown: string) =>
			`${ID} from version "1" to "2" as ${ID}#2: carries pack; first asks for step send; leaves out charge\\nback, what it wrote to Order:1 kept; runs again charge\\nback where version "2" has it${unknown}; Order.fulfil:1, told of its failure, is told of the next end too\n`;
		expect(await migrated(on(store), cut)).toBe(
			`would migrate ${line(", and a dry run cannot know whether a step may run twice")}`,
		);
		expect(Effect.runSync(store.load(`${ID}#2`))).toEqual([]);
		expect(await migrated(on(store), { ...cut, apply: true })).toBe(
			`migrated ${line("")}`,
		);
		expect(await migrated(on(store))).toBe(
			`${ID}#2 is not migrated: ${ID} goes on as it, at version "2" already, neither failed nor held; next: give its own id to open it again`,
		);
	});

	test("at the flow's own version, a reset ended at a seq; an answer given twice is counted", async () => {
		const wait = { type: "wait_ended", name: "go", signal: true };
		const store = storeWith(did("pack"), wait, wait, did("send"));
		const own: AnyFlow = flow("Order.ship", () => says("pack"), {
			version: "1",
			input: Schema.Struct({}),
		});
		expect(await migrated(on(store), { to: 4 }, ID, async () => own)).toBe(
			`would migrate ${ID} from version "1" to "1" as ${ID}#2: carries pack, go (2); asks for nothing more; not reached: the end of wait go, the end of wait go; runs again send where version "1" has it, and a dry run cannot know whether a step may run twice\n`,
		);
	});

	test("one ended from outside is crossed only as the instance a worker begins of a flow the project lists standing, by somebody named", async () => {
		const end = { type: "flow_failed", error: "ended: no", reason: "no" };
		const store = memoryStore();
		const at = (entity: string) => `Order.ship:${entity}`;
		for (const entity of ["standing", "2"]) {
			const started = { type: "flow_started", flow: "Order.ship", input: {} };
			Effect.runSync(
				store.append([
					{
						entityId: at(entity),
						facts: [{ ...started, version: "2" }, did("pack"), end],
					},
				]),
			);
		}
		const asked = (
			entity: string,
			standing: readonly string[],
			by: MigrateOptions["by"] = "user:ada",
		) => migrated(on(store), { by }, at(entity), async () => ship, standing);
		expect(await asked("standing", ["Order.ship"])).toBe(
			`would migrate ${at("standing")} from version "2" to "2" as ${at("standing")}#2: carries pack; first asks for step send\n`,
		);
		const over = "is not migrated: it was ended for good, ended: no";
		expect(await asked("standing", ["Order.other"])).toBe(
			`${at("standing")} ${over}`,
		);
		expect(await asked("2", ["Order.ship"])).toBe(`${at("2")} ${over}`);
		expect(
			await migrated(
				on(store),
				{ apply: true },
				at("standing"),
				async () => ship,
				["Order.ship"],
			),
		).toBe(
			`${at("standing")} ${over}; next: say who begins this standing flow again, --by user:<id> (by in code)`,
		);
	});

	test("an input the migration made is said, cut to 120 characters", async () => {
		const country = "x".repeat(200);
		const abroad: AnyFlow = flow("Order.ship", () => says("pack"), {
			version: "2",
			input: Schema.Struct({ country: Schema.String }),
			migrations: {
				"1": migration({
					transform: (old) => ({ ...old, input: { country } }),
				}),
			},
		});
		expect(
			await migrated(on(storeWith()), {}, ID, async () => abroad),
		).toContain(
			`: carries nothing; its input is now {"country":"${"x".repeat(108)}…; first asks for step pack`,
		);
	});

	test("from before an ask that spent its budget: the line says no model is called for it", async () => {
		const model = scriptedModel([]);
		const asks: AnyFlow = priced(
			flow(
				"Order.ship",
				() => ask("sum", model, { prompt: "p", budget: { spent: 0, most: 5 } }),
				{
					version: "2",
					input: Schema.Struct({}),
					migrations: { "1": migration() },
				},
			),
			{ rates: rates({ scripted: flatRate({ input: 1, output: 1 }) }) },
		);
		const store = storeWith({ ...did("sum"), cost: { credits: 6 } });
		expect(
			await migrated(on(store), { before: "sum" }, ID, async () => asks),
		).toBe(
			`would migrate ${ID} from version "1" to "2" as ${ID}#2: carries nothing; first asks for step sum; its budget of 5 credits is spent already (6), so no model is called until it is given a larger one; runs again sum where version "2" has it, and a dry run cannot know whether a step may run twice\n`,
		);
	});

	test("an id with no row, a flow the project's code does not give and a store that fails are each one reason, the last without the URL's user or password", async () => {
		expect(await migrated(on(storeWith()), {}, "Order.ship:2")).toBe(
			"no flow Order.ship:2 in the journal, and no flow the project's map reads is named so; next: give a flow instance's id, or a flow's name, <Module>.<flow>",
		);
		expect(
			await migrated(on(storeWith()), {}, ID, () =>
				Promise.reject(new Error("no code\nat x")),
			),
		).toBe("no code");
		const failing = () =>
			Effect.fail(
				new StoreError({
					cause: new Error(`no password "secret" for user "alice"`),
				}),
			);
		const said = await migrated(failing);
		expect(said).toMatch(/^cannot read the journal: /);
		expect(said).not.toMatch(/alice|secret/);
	});
});

describe("the flow's code", () => {
	const root = mkdtempSync(join(tmpdir(), "psytogen-migrate-code-"));
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("a flow and a delivery are read from their module's registration.ts; one it does not list, one no map reads and a file that throws are each refused naming it", async () => {
		mkdirSync(join(root, "m/Order"), { recursive: true });
		mkdirSync(join(root, "m/Broken"));
		writeFileSync(
			join(root, "m/Order/registration.ts"),
			'export const registration = { flows: [{ name: "Order.ship" }] };\n',
		);
		writeFileSync(
			join(root, "m/Broken/registration.ts"),
			'throw new Error("no key\\nset it");\n',
		);
		const registrations = registrationsOf({
			modules: [
				{
					path: "m/Order",
					flows: [{ name: "Order.ship" }, { name: "Order.gone" }],
					gateways: [{ delivery: { name: "Order.mail" } }, {}],
				},
				{ path: "m/Broken", flows: [{ name: "Broken.a" }] },
			],
		} as unknown as Manifest);
		expect(registrations["Order.mail"]).toBe("m/Order/registration.ts");
		const of = (name: string) =>
			registeredFlow(root, registrations, name).then(
				(found) => found.name,
				(error: Error) => error.message,
			);
		expect(await of("Order.ship")).toBe("Order.ship");
		expect(await of("Order.gone")).toBe(
			"m/Order/registration.ts registers no flow named Order.gone; next: list it in that file's flows",
		);
		expect(await of("toString")).toBe(
			"the project's map reads no flow named toString; next: run it in the project whose code holds toString",
		);
		expect(await of("Broken.a")).toBe("m/Broken/registration.ts: no key");
	});
});

test("no target or two, both cuts, a --to that is no seq and a --by that is no party are refused in one line, exit 2", async () => {
	for (const [argv, said] of [
		[[], "migrate needs a flow id"],
		[
			["a", "b"],
			'migrate takes one flow id, got 2 ("a", "b"); quote an id that holds a space',
		],
		[
			[ID, "--before", "pack", "--to", "2"],
			"migrate takes --before or --to, not both",
		],
		...["0", "x", "1.5"].map(
			(to) =>
				[
					[ID, "--to", to],
					"migrate's --to must be the seq of a fact, a whole number of 1 or more",
				] as const,
		),
		[
			[ID, "--by", "ops"],
			"migrate's --by must be a party id, <kind>:<name> such as user:<id>",
		],
	] as const) {
		let stderr = "";
		const code = await run(["migrate", ...argv], {
			cwd: process.cwd(),
			env: {},
			stdout: { write: () => undefined },
			stderr: {
				write: (text: string) => {
					stderr += text;
				},
			},
		} as never);
		expect([code, stderr]).toEqual([2, `psytogen: ${said}: ${USAGE}\n`]);
	}
});
