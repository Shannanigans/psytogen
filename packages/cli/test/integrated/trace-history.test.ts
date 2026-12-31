import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { continueAs, flow, postgresStore, runFlow, step } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const ID = "Order.fulfil:1";

const fulfil = flow(
	"Order.fulfil",
	() =>
		Effect.gen(function* () {
			yield* step("prepare", Effect.succeed({ result: "ready" }));
			yield* step("ship", Effect.succeed({ result: "shipped" }));
		}),
	{ version: "1", input: Schema.Struct({}) },
);

const psytogen = (cwd: string, ...argv: string[]) =>
	spawnSync(process.execPath, [CLI, ...argv], {
		cwd,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

test("psytogen trace and history on Postgres: each answers on stdout, exit 0, and --out writes that text and prints nothing; a flow the journal does not hold refused, exit 2, a history --out refused leaving the file there as it was and nothing beside it", async () => {
	await withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* runFlow(fulfil, { store, id: ID, input: {}, worker: "test" });
				}),
			),
		);
		const dir = mkdtempSync(join(tmpdir(), "psytogen-trace-"));
		try {
			const traced = psytogen(
				dir,
				"trace",
				ID,
				"--format",
				"json",
				"--database",
				url,
			);
			expect([traced.status, traced.stderr]).toEqual([0, ""]);
			expect(
				JSON.parse(traced.stdout).spans.map((s: { name: string }) => s.name),
			).toEqual(["flow Order.fulfil", "step prepare", "step ship"]);
			const history = psytogen(dir, "history", ID, "--database", url);
			expect([history.status, history.stderr]).toEqual([0, ""]);
			expect(JSON.parse(history.stdout).facts.at(-1).kind).toBe(
				"flow_completed",
			);
			for (const [argv, text] of [
				[["trace", ID, "--format", "json"], traced.stdout],
				[["history", ID], history.stdout],
			] as const) {
				const out = psytogen(
					dir,
					...argv,
					"--out",
					"f.json",
					"--database",
					url,
				);
				expect([out.status, out.stdout, out.stderr]).toEqual([0, "", ""]);
				expect(readFileSync(join(dir, "f.json"), "utf8")).toBe(text);
				rmSync(join(dir, "f.json"));
			}
			const kept = psytogen(
				dir,
				"history",
				ID,
				"--out",
				"f.json",
				"--database",
				url,
			);
			expect(kept.status).toBe(0);
			const gone = "Order.fulfil:2";
			const over = psytogen(
				dir,
				"history",
				gone,
				"--out",
				"f.json",
				"--database",
				url,
			);
			expect([over.status, over.stderr]).toEqual([
				2,
				`psytogen: history: no flow ${gone} in the journal\n`,
			]);
			expect(readFileSync(join(dir, "f.json"), "utf8")).toBe(history.stdout);
			expect(readdirSync(dir)).toEqual(["f.json"]);
			const none = psytogen(dir, "trace", "Order.fulfil:2", "--database", url);
			expect([none.status, none.stdout, none.stderr]).toEqual([
				2,
				"",
				"psytogen: trace: no flow Order.fulfil:2 in the journal\n",
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

test("psytogen trace and history of a segment of a longer thread answer that segment's own journal, and say on stderr which it is, the current one and how to read the others", async () => {
	const closes = flow("Order.long", () => step("close", continueAs({})), {
		version: "1",
		input: Schema.Struct({}),
	});
	const id = "Order.long:1";
	await withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* runFlow(closes, { store, id, input: {}, worker: "test" });
				}),
			),
		);
		for (const [segment, n] of [
			[id, 1],
			[`${id}#2`, 2],
		] as const) {
			for (const command of ["trace", "history"]) {
				const read = psytogen(tmpdir(), command, segment, "--database", url);
				expect([read.status, read.stderr]).toEqual([
					0,
					`psytogen: ${command}: ${segment} is segment ${n} of 2, the current one ${id}#2; next: read another by its own id, ${id} or ${id}#<n>\n`,
				]);
				if (command === "history") {
					expect(JSON.parse(read.stdout).id).toBe(segment);
				}
			}
		}
	});
});
