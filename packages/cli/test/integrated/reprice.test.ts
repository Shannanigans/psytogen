import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type PostgresStore, postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, beforeAll, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { instancePage } from "../../src/view-running.js";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const FLOW = "Order.fulfil";
const XAI = "backend/src/providers/models/adapters/model/xai/index.ts";
const COMMAND_MS = 30_000;
const CASE_MS = 120_000;

let scratch = "";
let project = "";

const ran = (cwd: string, command: string, args: readonly string[]) =>
	spawnSync(command, args, {
		cwd,
		encoding: "utf8",
		timeout: command === "pnpm" ? CASE_MS : COMMAND_MS,
		env: { ...process.env, TMPDIR: join(scratch, "tmp"), NO_COLOR: "1" },
	});

beforeAll(() => {
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-reprice-")));
	project = join(scratch, "shop");
	mkdirSync(join(scratch, "tmp"));
	const release = packRelease(join(scratch, "release"));
	const done = (cwd: string, command: string, args: readonly string[]) => {
		const { status, stdout, stderr } = ran(cwd, command, args);
		expect([args.join(" "), status], `${stdout}${stderr}`).toEqual([
			args.join(" "),
			0,
		]);
	};
	done(scratch, process.execPath, [
		...[CLI, "new", "shop", "--dir", "shop"],
		...["--psytogen", release],
	]);
	for (const words of [
		"module Order",
		"entity Order",
		`flow ${FLOW}`,
		"agent",
		"agent-type Order.triage",
		"adapter Models.model.xai",
	]) {
		done(project, process.execPath, [CLI, "add", ...words.split(" ")]);
	}
	done(project, "pnpm", ["install", "--prefer-offline"]);
}, CASE_MS);

afterAll(() => {
	if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
}, 60_000);

const reprice = (...argv: string[]) => {
	const { status, stdout, stderr } = ran(
		project,
		join(project, "node_modules/.bin/psytogen"),
		["reprice", ...argv],
	);
	return { code: status, stdout, stderr };
};

const withStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
): Promise<A> =>
	Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const LONG = {
	model: "quick",
	answered: "grok-4.3",
	reason: "stop",
	input: 300_000,
	output: 1_000,
};
const AT = "2026-12-20T09:00:00.000Z";
const BOUND = { adapter: "model.xai", model: "grok-4.3" };

const id = (name: string) => `${FLOW}:${name}`;

const holding = (name: string, ...costs: readonly object[]) => ({
	entityId: id(name),
	facts: [
		{ type: "flow_started", flow: FLOW, input: { id: name }, version: "1" },
		...costs.map((cost, i) => ({
			type: "step_completed",
			step: `ask-${i + 1}`,
			result: "said",
			cost,
		})),
	],
	after: 0,
});

const factsOf = (url: string) =>
	withStore(url, (store) =>
		Effect.gen(function* () {
			const [counted] = yield* store.sql<{
				n: number;
			}>`SELECT count(*)::int4 AS n FROM facts`;
			return counted?.n;
		}),
	);

test(
	"on a generated project's own rates, reprice lists each call priced otherwise and writes nothing; --apply writes one correction a call, and none run again; a call corrected by hand and one recorded with no adapter are told and left; a rate of a later date changes nothing recorded before it, one of an earlier date does",
	async () => {
		await withTestDatabase(async (url) => {
			const on = (...argv: string[]) => reprice(...argv, "--database", url);
			await withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.setup;
					const once = { ...LONG, credits: 0.3775, at: AT, bound: BOUND };
					yield* store.append([
						holding("long", once, once),
						holding("right", { ...once, credits: 0.755 }),
						holding("hand", once),
						holding("older", { ...LONG, credits: 0.2 }),
					]);
				}),
			);
			expect(await factsOf(url)).toBe(9);

			const dry = on();
			expect(dry.code, dry.stderr).toBe(1);
			expect(dry.stdout.trimEnd().split("\n")).toEqual([
				...[
					["long", 2, 1],
					["long", 3, 2],
					["hand", 2, 1],
				].map(
					([name, seq, ask]) =>
						`${id(String(name))} #${seq} ask-${ask} · ${AT} · model.xai grok-4.3 · 0.3775 → 0.755 credits`,
				),
				`not priced again: 1 recorded with no adapter, the first ${id("older")} #2; next: psytogen reprice ${id("older")} --seq 2 --credits <n>`,
				"calls read: 5 · priced otherwise: 3 · credits: 2.0875 → 3.22 · corrected: 0; nothing written, --apply --reason <text> corrects them",
			]);
			const unreasoned = on("--apply");
			expect(unreasoned.code).toBe(2);
			expect(unreasoned.stderr).toContain("--apply and --reason together");
			expect(await factsOf(url)).toBe(9);

			const byHand = on(
				...[id("hand"), "--seq", "2", "--credits", "0.5"],
				...["--apply", "--reason", "as invoiced", "--by", "user:ada"],
			);
			expect(byHand.code, byHand.stderr).toBe(0);
			expect(await factsOf(url)).toBe(10);
			const held = await withStore(url, (store) => store.load(id("hand")));
			expect(held.at(-1)?.payload).toMatchObject({
				type: "cost_corrected",
				by: "user:ada",
			});
			const applied = on("--apply", "--reason", "the longer prompt's price");
			expect(applied.code, applied.stderr).toBe(0);
			expect(applied.stdout).toContain(
				"corrected by hand: 1, left as they are\ncalls read: 5 · priced otherwise: 2 · credits: 2.21 → 2.965 · corrected: 2\n",
			);
			expect(await factsOf(url)).toBe(12);
			const again = on("--apply", "--reason", "the longer prompt's price");
			expect(again.code, again.stderr).toBe(0);
			expect(again.stdout).toContain("priced otherwise: 0");
			expect(await factsOf(url)).toBe(12);

			const page = await withStore(url, (store) =>
				instancePage(store, { id: id("long"), before: 3, limit: 1 }),
			);
			expect(page?.facts.map(({ seq }) => seq)).toEqual([2]);
			expect(page?.spans).toContainEqual(
				expect.objectContaining({
					attributes: expect.objectContaining({
						"psytogen.credits": 0.755,
						"psytogen.credits.recorded": 0.3775,
					}),
				}),
			);

			const own = readFileSync(join(project, XAI), "utf8");
			const dated = (from: string) =>
				writeFileSync(
					join(project, XAI),
					own
						.replace("{ adapter, rates,", "{ adapter, datedRate, rates,")
						.replace(
							/"grok-4\.3": (tieredRate\([\s\S]*?\n\t\)),/,
							`"grok-4.3": datedRate($1, { from: "${from}", rate: tieredRate({ input: 1, output: 1 }) }),`,
						),
				);
			dated("2026-12-21");
			const later = on();
			expect(later.code, later.stderr).toBe(0);
			dated("2026-12-20");
			const moved = on(id("right"));
			expect(moved.code, moved.stderr).toBe(1);
			expect(moved.stdout).toContain("0.755 → 0.301 credits");
			writeFileSync(
				join(project, XAI),
				`${own}\nthrow new Error("half written");\n`,
			);
			const broken = on();
			expect(broken.code).toBe(2);
			expect(broken.stderr).toContain("model.xai cannot be read");
			expect(broken.stderr).toContain("half written");
			expect(await factsOf(url)).toBe(12);
		});
	},
	CASE_MS,
);
