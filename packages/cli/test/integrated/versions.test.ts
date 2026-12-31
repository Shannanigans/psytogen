import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flow, postgresStore, startFlow } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const FIXTURE = "packages/mapper/fixtures/fact-evolution";

const psytogen = (...argv: string[]) =>
	spawnSync(process.execPath, [CLI, ...argv], {
		cwd: REPO,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

test("psytogen versions on Postgres: each kind's facts counted at each version, an unreadable one named, exit 1; as JSON the same counts", async () => {
	await withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (const [kind, version] of [
						["OrderCreated", 1],
						["OrderCreated", 2],
						["OrderCreated", 3],
						["OrderShipped", 1],
					] as const) {
						yield* store.append([
							{
								entityId: "Order:o1",
								facts: [{ type: kind }],
								versions: { [kind]: version },
							},
						]);
					}
				}),
			),
		);
		const text = psytogen("versions", FIXTURE, "--database", url);
		expect([text.status, text.stderr, text.stdout]).toEqual([
			1,
			"",
			"Order.OrderCreated · current 3 · version 1: 1 fact, unreadable · version 2: 1 fact, unreadable · version 3: 1 fact\nOrder.OrderShipped · current 2 · version 1: 1 fact\nkinds: 2 · facts: 4 · unreadable: 2\n",
		]);
		const json = psytogen(
			"versions",
			FIXTURE,
			"--format",
			"json",
			"--database",
			url,
		);
		expect([json.status, json.stderr]).toEqual([1, ""]);
		expect(
			JSON.parse(json.stdout).modules[0].kinds.map(
				(k: { kind: string; versions: { count: number }[] }) => [
					k.kind,
					k.versions.map((v) => v.count),
				],
			),
		).toEqual([
			["OrderCreated", [1, 1, 1]],
			["OrderShipped", [1]],
		]);
	});
});

test("psytogen versions on Postgres: each flow's open instances counted at the version each started at, an ended one not; the exit code the facts' own", async () => {
	await withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					for (const [id, version] of [
						["a", "1"],
						["b", "1"],
						["c", "2"],
						["d", "2"],
					] as const) {
						yield* startFlow(store, {
							id: `Order.ship:${id}`,
							flow: flow("Order.ship", () => Effect.void, {
								version,
								input: Schema.Struct({}),
							}),
							input: {},
						});
					}
					yield* store.append([
						{
							entityId: "Order.ship:d",
							facts: [{ type: "flow_failed", error: "x" }],
						},
					]);
				}),
			),
		);
		const text = psytogen("versions", FIXTURE, "--database", url);
		expect([text.status, text.stderr]).toEqual([0, ""]);
		expect(text.stdout.split("\n").slice(-3)).toEqual([
			"Order.ship · not in the code: restore the flow, or end each (psytogen end <flow id> --reason <text>) · version 1: 2 open, not run by this code · version 2: 1 open, not run by this code",
			"flows: 1 · open: 3 · not run by this code: 3 · failed at another version: 0",
			"",
		]);
		const json = psytogen(
			"versions",
			FIXTURE,
			"--format",
			"json",
			"--database",
			url,
		);
		expect(JSON.parse(json.stdout).flows).toEqual([
			{
				flow: "Order.ship",
				versions: [
					{ version: "1", open: 2 },
					{ version: "2", open: 1 },
				],
			},
		]);
	});
});

test("psytogen versions on Postgres: a flow's instances that failed at another version than the code's, counted and named; one ended from outside and one failed at the code's own not", async () => {
	await withTestDatabase(async (url) => {
		const began = (name: string, version: string, end: object) => ({
			entityId: `Order.pack:${name}`,
			facts: [
				{ type: "flow_started", flow: "Order.pack", input: null, version },
				{ type: "flow_failed", error: "x", ...end },
			],
		});
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* store.append([
						began("a", "0", {}),
						began("b", "0", { reason: "x" }),
						began("c", "1", {}),
					]);
				}),
			),
		);
		const text = psytogen(
			"versions",
			"packages/mapper/fixtures/flows",
			"--database",
			url,
		);
		expect([text.status, text.stderr]).toEqual([0, ""]);
		expect(
			text.stdout.split("\n").filter((line) => /Order\.pack|failed/.test(line)),
		).toEqual([
			"Order.pack · current 1 · version 0: none open, 1 failed, not run by this code, no migration stated",
			"  failed at version 0: Order.pack:a; next: psytogen migrate <flow id>, one at a time",
			expect.stringMatching(/ · failed at another version: 1$/),
		]);
	});
});
