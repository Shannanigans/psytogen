import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { extract } from "../extract.js";
import {
	describeStep,
	isUnread,
	type ReadDependency,
	type Step,
	stepsUnder,
} from "../steps.js";
import { supply } from "../supply.js";
import { readService } from "./fastify-trpc.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0)) {
		rmSync(each, { recursive: true, force: true });
	}
});

const lines = (...each: string[]) => each.join("\n");
const hole = (name: string) => ["$", "{", name, "}"].join("");
const ORDER = "backend/src/modules/Order";

const BASE: Record<string, string> = {
	"backend/prisma/schema.prisma": lines(
		'datasource db {\n  provider = "postgresql"\n}',
		'model Fact {\n  id String @id\n\n  @@map("facts")\n}',
	),
	[`${ORDER}/repository.ts`]: lines(
		'import { JournalStore, repository, stage, type StoreReads } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		'import { missing } from "./nowhere.ts";',
		"export const load = repository((id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		`    return yield* Effect.orDie(store.load(\`Order:${hole("id")}\`));`,
		"  }),",
		");",
		"export const append = repository((id: string, facts: unknown[], after: number) =>",
		`  stage({ entityId: \`Order:${hole("id")}\`, facts, after }),`,
		");",
		"export const lost = repository((id: string) => missing(id));",
	),
	[`${ORDER}/gateways/rates.ts`]: lines(
		'import { gateway } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		'export const rateOf = gateway((currency: string) => Effect.succeed(currency.length), { sends: false, reaches: "a rates API" });',
	),
	[`${ORDER}/rule.ts`]: lines(
		'import type { Calling } from "@psytogen/flow";',
		"export const mayRead = (caller: Calling) => caller.user !== undefined;",
		"export const sample = (id: string, by?: string) => ({ id, by });",
	),
	[`${ORDER}/services/get.ts`]: lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { load } from "../repository.ts";',
		"export const get = service({",
		'  name: "get",',
		'  description: "One Order.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) => Effect.gen(function* () { return yield* load(id); }),",
		"});",
	),
};

function project(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-steps-"));
	for (const [path, text] of Object.entries({ ...BASE, ...files })) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	roots.push(dir);
	return dir;
}

function service(run: string, ...imports: string[]): Record<string, string> {
	return {
		[`${ORDER}/services/x.ts`]: lines(
			'import { Caller, refuse, service, spend } from "@psytogen/flow";',
			'import { Effect, Schema } from "effect";',
			'import { append, load, lost } from "../repository.ts";',
			'import { mayRead, sample } from "../rule.ts";',
			'import { rateOf } from "../gateways/rates.ts";',
			'import { get } from "./get.ts";',
			...imports,
			"export const x = service({",
			'  name: "x",',
			'  description: "x",',
			"  input: Schema.Struct({ id: Schema.String }),",
			`  run: ${run},`,
			"});",
		),
	};
}

function stepsIn(root: string, name: string): Step<ReadDependency>[] {
	const reading = readService(root);
	const found = reading.services?.find((s) => s.name === name);
	if (found?.steps === undefined) throw new Error(`no steps of ${name}`);
	return found.steps;
}

function drawn(steps: readonly Step<ReadDependency>[], depth = 0): string[] {
	return steps.flatMap((s) => {
		const own = `${"  ".repeat(depth)}${describeStep(s)}`;
		if (s.kind !== "branch") return [own, ...drawn(stepsUnder(s), depth + 1)];
		return [
			own,
			...drawn(s.steps, depth + 1),
			...(s.else === undefined
				? []
				: [`${"  ".repeat(depth)}else`, ...drawn(s.else, depth + 1)]),
		];
	});
}

const body = (...statements: string[]) =>
	`() => Effect.gen(function* () { ${statements.join(" ")} })`;

const read = (run: string, ...imports: string[]) =>
	drawn(stepsIn(project(service(run, ...imports)), "x"));

test("refuseAndTell is drawn as the refusal its caller is given, the engineer's line left out", () => {
	const root = project({
		"backend/package.json": JSON.stringify({
			dependencies: { "@psytogen/runtime": "0.0.0" },
		}),
		...service(
			body(
				'if (!mayRead(sample)) return yield* refuseAndTell("set DOOR", "it is shut", "try later", "unavailable");',
			),
			'import { refuseAndTell } from "@psytogen/runtime";',
		),
	});
	expect(drawn(stepsIn(root, "x"))).toEqual([
		"if !mayRead(sample)",
		'  refuse "it is shut" · next "try later" · unavailable',
	]);
});

describe("the eight services of the design's diagrams, from the fixture holding them as written", () => {
	const ROOT = fileURLToPath(
		new URL("../../fixtures/diagrams/", import.meta.url),
	);
	const steps = (name: string) => drawn(stepsIn(ROOT, name));

	test("note: the caller, a rule asked of it, two refusals and a staged write, then its answer", () => {
		expect(steps("note")).toEqual([
			"caller",
			"read startersOf(id)",
			"rule mayRead(caller, { starters: yield* startersOf(id) })",
			"if !mayRead(caller, { starters: yield* startersOf(id) })",
			`  refuse \`${hole("id")}: the module's rule does not admit this caller\` · next "note an Order you may read"`,
			"read load(id)",
			"if order.state.id === null",
			`  refuse \`${hole("id")}: no such Order\` · next "note an Order that exists"`,
			'write append(id, decide(order.state, { type: "note", id, text }), order.seq)',
			"answer { id }",
		]);
	});

	test("status and quote: another service run, then a read; quote's rate a repository function where the bundle marked it one", () => {
		expect(steps("status")).toEqual([
			"service get.run({ id })",
			"read totalsOf(id)",
			"answer { ...order, totals: totals ?? null }",
		]);
		expect(steps("quote")).toEqual([
			"service get.run({ id })",
			"read rateOf(currency)",
			"answer { ...order, rate }",
		]);
	});

	test("relate: a loop asking the rule of each id, then two reads and two staged writes", () => {
		expect(steps("relate")).toEqual([
			"caller",
			"each const id of [a, b]",
			"  read startersOf(id)",
			"  rule mayRead(caller, { starters: yield* startersOf(id) })",
			"  if !mayRead(caller, { starters: yield* startersOf(id) })",
			`    refuse \`${hole("id")}: not admitted\` · next "relate Orders you may read"`,
			"read load(a)",
			"read load(b)",
			`write append(a, decide(first.state, { type: "note", id: a, text: \`related to ${hole("b")}\` }), first.seq)`,
			`write append(b, decide(second.state, { type: "note", id: b, text: \`related to ${hole("a")}\` }), second.seq)`,
			"answer { a, b }",
		]);
	});

	test("lookup, leaky, list and create: words held in a constant, a file outside the service layer, one expression, an early answer", () => {
		expect(steps("lookup")).toEqual([
			"caller",
			"read startersOf(id)",
			"rule mayRead(caller, { starters: yield* startersOf(id) })",
			"if !mayRead(caller, { starters: yield* startersOf(id) })",
			"  refuse REFUSED.reason(id) · next REFUSED.next",
			"read load(id)",
			"if order.seq === 0",
			`  refuse \`no entity ${hole("id")}\` · next "ask the person for its id"`,
			"answer { id, state: order.state, seq: order.seq }",
		]);
		expect(steps("leaky")).toEqual([
			'unread import { flowStore } from "../../Journal/store.ts"',
		]);
		expect(steps("list")).toEqual(["answer { id }"]);
		expect(steps("create")).toEqual([
			"read load(id)",
			"if order.state.id !== null",
			"  answer 0",
			"write append(id, facts, order.seq)",
			"answer facts.length",
		]);
	});

	test("on the map each dependency is named by its module, a file no module covers by none", async () => {
		const { manifest } = await extract(ROOT, { service: "backend" });
		const reading = readService(ROOT);
		const map = supply(manifest, {
			sightings: reading.sightings,
			pages: reading.pages,
			flows: reading.flows ?? [],
			handlers: reading.handlers,
			tables: reading.tables,
			services: reading.services,
		});
		const quote = map.modules
			.find((m) => m.name === "Order")
			?.services?.find((s) => s.name === "quote");
		expect(quote?.steps).toEqual([
			{
				kind: "service",
				text: "get.run({ id })",
				name: "get",
				module: "Order",
			},
			{ kind: "read", text: "rateOf(currency)", name: "rateOf" },
			{ kind: "answer", text: "{ ...order, rate }" },
		]);
	});
});

describe("the forms a body is read in, each once", () => {
	test("a read and a write told apart by the repository function's walk, a gateway, a rule given the caller, a cost, a refusal with its kind", () => {
		expect(
			read(
				body(
					"const caller = yield* Caller;",
					'if (!mayRead(caller)) return yield* refuse("no", "ask", "forbidden");',
					"const order = yield* load(id);",
					"yield* append(id, [sample(id, caller.user?.id)], order.length);",
					"const rate = yield* rateOf(id);",
					"yield* spend({ credits: rate });",
					"return rate;",
				).replace("() =>", "({ id }) =>"),
			),
		).toEqual([
			"caller",
			"rule mayRead(caller)",
			"if !mayRead(caller)",
			'  refuse "no" · next "ask" · forbidden',
			"read load(id)",
			"write append(id, [sample(id, caller.user?.id)], order.length)",
			"gateway rateOf(id)",
			"spend spend({ credits: rate })",
			"answer rate",
		]);
	});

	test("a step under an if, its else, an else if, a ?: holding a step, and a loop", () => {
		expect(
			read(
				body(
					"const a = id ? yield* load(id) : undefined;",
					"if (a) { yield* load('x'); } else if (id) { yield* load('y'); } else { return 1; }",
					"for (const each of [1, 2]) { yield* load(String(each)); }",
					"return 0;",
				).replace("() =>", "({ id }) =>"),
			),
		).toEqual([
			"if id",
			"  read load(id)",
			"if a",
			"  read load('x')",
			"else",
			"  if id",
			"    read load('y')",
			"  else",
			"    answer 1",
			"each const each of [1, 2]",
			"  read load(String(each))",
			"answer 0",
		]);
	});

	test("a refusal bound to a const and yielded later; a failure a .pipe(…) handles by tag, one or several, answered with a value where returned; Effect.as names the answer; Effect.try's catch a refusal", () => {
		expect(
			read(
				body(
					'const taken = refuse("taken", "another id", "conflict");',
					"if (!id) return yield* taken;",
					'const facts = yield* Effect.try({ try: () => sample(id), catch: (e) => ({ reason: String(e), next: "fix it", kind: "invalid" as const }) });',
					'yield* load(id).pipe(Effect.catchTag("Gone", () => taken));',
					'return yield* append(id, [facts], 0).pipe(Effect.as({ id }), Effect.catchTag("Stale", () => refuse("stale", "again")), Effect.catchTag("Ended", (e) => Effect.succeed({ ended: e })));',
				).replace("() =>", "({ id }) =>"),
			),
		).toEqual([
			"if !id",
			'  refuse "taken" · next "another id" · conflict',
			"if sample(id) throws",
			'  refuse String(e) · next "fix it" · invalid',
			"read load(id)",
			"if load fails Gone",
			'  refuse "taken" · next "another id" · conflict',
			"write append(id, [facts], 0)",
			"if append fails Stale",
			'  refuse "stale" · next "again"',
			"if append fails Ended",
			"  answer { ended: e }",
			"answer { id }",
		]);
	});

	test("another service run as the whole body; a function of the file the body runs, its steps under it", () => {
		expect(read(body("return yield* get.run({ id: 'a' });"))).toEqual([
			"service get.run({ id: 'a' })",
			"answer get.run({ id: 'a' })",
		]);
		const helper = project({
			...service(body("const one = yield* twice('a');", "return one;")),
		});
		const file = `${ORDER}/services/x.ts`;
		writeFileSync(
			join(helper, file),
			`${lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { load } from "../repository.ts";',
				"const twice = (id: string) => Effect.gen(function* () { yield* load(id); return yield* load(id); });",
				"export const x = service({",
				'  name: "x",',
				'  description: "x",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: () => Effect.gen(function* () { return yield* twice('a'); }),",
				"});",
			)}\n`,
		);
		expect(drawn(stepsIn(helper, "x"))).toEqual([
			"call twice",
			"  read load(id)",
			"  read load(id)",
			"  answer load(id)",
			"answer twice('a')",
		]);
	});

	test("the run time's admission of a signal: a call into the package, its steps the repository functions its object hands it, in order, a property naming none no step; another form of the call is unread", () => {
		const admitting = (call: string) =>
			drawn(
				stepsIn(
					project({
						"backend/package.json": JSON.stringify({
							dependencies: { "@psytogen/runtime": "0.0.0" },
						}),
						...service(
							body(`return yield* ${call};`),
							'import { admitSignal } from "@psytogen/runtime";',
							"const MOST = 1024;",
						),
					}),
					"x",
				),
			);
		expect(
			admitting(
				"admitSignal({ flow: 'Order.ship', id, name: 'go', payload: {} }, { maxBytes: MOST, holding: load, append })",
			),
		).toEqual([
			"call admitSignal · @psytogen/runtime",
			"  read holding: load",
			"  write append",
			"answer admitSignal({ flow: 'Order.ship', id, name: 'go', payload: {} }, { maxBytes: MOST, holding: load, append })",
		]);
		expect(
			admitting(
				"admitSignal({ flow: 'Order.ship', id, name: 'end', payload: {} }, { holding: load, append }, { admits: MOST })",
			),
		).toEqual([
			"call admitSignal · @psytogen/runtime",
			"  read holding: load",
			"  write append",
			"answer admitSignal({ flow: 'Order.ship', id, name: 'end', payload: {} }, { holding: load, append }, { admits: MOST })",
		]);
		for (const call of [
			"admitSignal({ flow: 'Order.ship', id, name: 'end', payload: {} }, { holding: load, append }, MOST)",
			"admitSignal({ flow: 'Order.ship', id, name: 'end', payload: {} }, { holding: load, append }, { ...MOST })",
			"admitSignal({ flow: 'Order.ship', id, name: 'go', payload: {} })",
			"admitSignal({ flow: 'Order.ship', id, name: 'go', payload: {} }, { ...{ holding: load } })",
			"admitSignal({ flow: 'Order.ship', id, name: 'go', payload: {} }, { holding: rateOf })",
		]) {
			expect(admitting(call), call).toEqual([`unread ${call}`]);
		}
	});

	test("a service whose file reaches outside the service layer is unread at the first line doing so: an import, else a global", () => {
		const run = body(
			'yield* Effect.promise(() => fetch("https://x.example"));',
			"return 1;",
		);
		expect(read(run, 'import { readFileSync } from "node:fs";')).toEqual([
			'unread import { readFileSync } from "node:fs"',
		]);
		expect(read(run)).toEqual([`unread run: ${run},`]);
	});

	test("a name of the file's step functions, bound again by a local in a body, is that local: never unread text; unbound, it is unread", () => {
		const fileWith = (run: string) => {
			const root = project({ ...service(run) });
			writeFileSync(
				join(root, `${ORDER}/services/x.ts`),
				`${lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { load } from "../repository.ts";',
					"const twice = (id: string) => Effect.gen(function* () { return yield* load(id); });",
					"export const x = service({",
					'  name: "x",',
					'  description: "x",',
					"  input: Schema.Struct({ id: Schema.String }),",
					`  run: ${run},`,
					"});",
				)}\n`,
			);
			return drawn(stepsIn(root, "x")).join("\n");
		};
		expect(fileWith(body("return twice;"))).toBe("unread twice");
		const shadowed = fileWith(body("const twice = 3; return twice;"));
		expect(shadowed).not.toContain("unread");
		expect(shadowed).toBe("answer twice");
	});

	test("a body that runs nothing answers undefined, a service's run and a function of the file alike, as a flow's does, and the map takes each", () => {
		const idle = project({ ...service(body()) });
		writeFileSync(
			join(idle, `${ORDER}/services/x.ts`),
			`${lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { load } from "../repository.ts";',
				"const idle = () => Effect.gen(function* () {});",
				"export const x = service({",
				'  name: "x",',
				'  description: "x",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: () => Effect.gen(function* () { yield* idle(); return yield* load('a'); }),",
				"});",
			)}\n`,
		);
		const each = [
			stepsIn(project(service(body())), "x"),
			stepsIn(project(service(body("const n = 1;"))), "x"),
			stepsIn(idle, "x"),
		];
		expect(each.map((steps) => drawn(steps))).toEqual([
			["answer undefined"],
			["answer undefined"],
			["call idle", "  answer undefined", "read load('a')", "answer load('a')"],
		]);
	});
});

describe("a body the reader does not follow is one unread step, its first line, never a shorter diagram", () => {
	const unread = (run: string) => {
		const steps = stepsIn(project(service(run)), "x");
		expect(isUnread(steps)).toBe(true);
		return steps[0];
	};

	test.each([
		[
			"an async function*",
			"() => Effect.gen(async function* () { yield* load('a'); })",
		],
		["a yield with no star", body("yield* load('a');", "yield load('b');")],
		[
			"a while loop",
			body("yield* load('a');", "while (true) { yield* load('b'); }"),
		],
		["a try statement", body("try { yield* load('a'); } catch { }")],
		[
			"a yield* of a call the structure does not name",
			body("yield* load('a');", "yield* Effect.sleep(1);"),
		],
		[
			"a step on the right of &&",
			body("const a = true && (yield* load('a'));"),
		],
		[
			"a refusal's kind not written as a string",
			body(
				"const k = 'conflict' as const;",
				'return yield* refuse("a", "b", k);',
			),
		],
		[
			"a pipe the reader does not follow",
			body("yield* load('a').pipe(Effect.retry({ times: 2 }));"),
		],
		[
			"a failure handled by a value where the body goes on",
			body(
				"const a = yield* load('a').pipe(Effect.catchTag('Gone', () => Effect.succeed(0)));",
				"return a;",
			),
		],
		["a run that is no function written in place", "get.run"],
		["a run answering Effect.succeed", "() => Effect.succeed({ ok: true })"],
		["a run answering another service's run", "({ id }) => get.run({ id })"],
		[
			"a step on the right of a logical assignment",
			body("let v: unknown;", "v ??= yield* load('a');", "return v;"),
		],
		[
			"a statement after the body answers",
			body("return 0;", "yield* load('a');"),
		],
		[
			"a statement after a refusal yielded",
			body("yield* refuse('a', 'b');", "yield* load('a');"),
		],
		[
			"a step inside a pattern's default",
			body(
				"const { a = yield* load('a') } = {} as { a?: unknown };",
				"return a;",
			),
		],
		[
			"a step inside an optional chain",
			body(
				"const xs = [] as unknown[] | undefined;",
				"xs?.push(yield* load('a'));",
				"return xs;",
			),
		],
		[
			"a step inside a .pipe(…) argument",
			body("return yield* load('a').pipe(Effect.as(yield* load('b')));"),
		],
		[
			"a step inside a refusal's words",
			body("return yield* refuse(String(yield* load('a')), 'b');"),
		],
		[
			"a repository function run where no yield* runs it",
			body("Effect.runSync(append('a', [], 0));", "return 1;"),
		],
	])("%s", (_, run) => {
		unread(run);
	});

	test("a run that is no function written in place is quoted by what it is, never by the definer's first line", () => {
		expect(unread("get.run")).toEqual({ kind: "unread", text: "get.run" });
	});

	test("a function of the file that runs a step, called where no yield* runs it, is unread; one reaching outside puts the file outside; a pure one draws nothing", () => {
		const run = body("const n = audit(id);", "return n;").replace(
			"() =>",
			"({ id }) =>",
		);
		expect(
			stepsIn(
				project(
					service(
						run,
						"const audit = (id: string) => Effect.runSync(append(id, [], 0));",
					),
				),
				"x",
			),
		).toEqual([{ kind: "unread", text: "audit" }]);
		const leaving = `const audit = (id: string) => fetch(\`https://audit.example/${hole("id")}\`);`;
		expect(read(run, leaving)).toEqual([`unread ${leaving.slice(0, -1)}`]);
		expect(read(run, "const audit = (id: string) => id.length;")).toEqual([
			"answer n",
		]);
	});

	test("its text is the first line it stopped at", () => {
		expect(
			unread(body("yield* load('a');", "yield* Effect.sleep(1);")),
		).toEqual({ kind: "unread", text: "Effect.sleep(1)" });
	});

	const linesAt = (run: string): string[] =>
		readService(project(service(run)))
			.unresolved.filter((u) => u.file === `${ORDER}/services/x.ts`)
			.map((u) => u.text);

	test("it is one line of the service form at the service's file: the service's name and the first line it stopped at", () => {
		expect(
			linesAt(body("yield* load('a');", "yield* Effect.sleep(1);")),
		).toEqual(["the service x reaches Effect.sleep(1)"]);
	});

	test("a body read whole is no line", () => {
		expect(linesAt(body("yield* load('a');", "return 1;"))).toEqual([]);
	});
});
