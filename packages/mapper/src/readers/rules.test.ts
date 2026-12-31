import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { readService } from "./fastify-trpc.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0)) {
		rmSync(each, { recursive: true, force: true });
	}
});

const TEMPLATES = fileURLToPath(
	new URL("../../../generator/templates/", import.meta.url),
);
const template = (path: string, fill: Record<string, string>): string =>
	Object.entries(fill).reduce(
		(text, [key, value]) => text.replaceAll(`{{${key}}}`, value),
		readFileSync(join(TEMPLATES, path), "utf8"),
	);

const lines = (...each: string[]) => each.join("\n");

const READ: Record<string, string> = {
	anyone: "anyone",
	"signed-in": "signedIn",
	owner: "anyOf(hasRole(ADMIN), isOwner)",
	agents: "anyOf(hasRole(ADMIN), agents)",
	"role:admin": "hasRole(ADMIN)",
	"role:staff": "anyOf(hasRole(ADMIN), hasRole(STAFF))",
};
const corpusRule = (read: string, write: string) =>
	lines(
		'import { agents, anyOf, anyone, hasRole, isOwner, isStarter, rule, signedIn } from "@psytogen/flow";',
		'import { ADMIN, STAFF } from "../../providers/procedures/roles.ts";',
		"type Read = { readonly owner: string | undefined; readonly agent?: boolean };",
		`export const mayRead = rule<Read>(${READ[read]});`,
		`export const mayWrite = rule(${READ[write]});`,
		"export const mayFollow = rule(anyOf(hasRole(ADMIN), isStarter));",
		`export const REFUSED = { reason: (id: string) => \`Document ${hole("id")}\`, next: "read one" };`,
		'export const WRITE_REFUSED = { reason: "no", next: "ask" };',
		'export const FOLLOW_REFUSED = { reason: (flow: string) => flow, next: "follow one" };',
	);
const hole = (name: string) => ["$", "{", name, "}"].join("");
const M = "backend/src/modules";

const REPOSITORY = lines(
	'import { JournalStore, repository, stage, type StoreReads } from "@psytogen/flow";',
	'import { Effect } from "effect";',
	"export const load = repository((id: string) =>",
	"  Effect.gen(function* () {",
	"    const store: StoreReads = yield* JournalStore;",
	"    return yield* Effect.orDie(store.load(id));",
	"  }),",
	");",
	"export const ownerOf = repository((id: string) =>",
	"  Effect.gen(function* () {",
	"    const store: StoreReads = yield* JournalStore;",
	"    const held = yield* Effect.orDie(store.load(id));",
	"    return held.length === 0 ? undefined : id;",
	"  }),",
	");",
	"export const watch = repository((id: string, after: number) =>",
	"  Effect.gen(function* () {",
	"    const store: StoreReads = yield* JournalStore;",
	"    return store.subscribe(id, { from: after });",
	"  }),",
	");",
	"export const append = repository((id: string, facts: unknown[], after: number) =>",
	"  stage({ entityId: id, facts, after }),",
	");",
);

const BASE: Record<string, string> = {
	"backend/package.json": JSON.stringify({
		dependencies: { "@psytogen/runtime": "0.0.0" },
	}),
	"backend/prisma/schema.prisma": lines(
		'datasource db {\n  provider = "postgresql"\n}',
		'model Fact {\n  id String @id\n\n  @@map("facts")\n}',
	),
	"backend/src/providers/procedures/roles.ts": lines(
		readFileSync(
			join(TEMPLATES, "project/backend/src/providers/procedures/roles.ts"),
			"utf8",
		),
		'export const STAFF = "staff";',
	),
	[`${M}/Order/repository.ts`]: REPOSITORY,
	[`${M}/Agent/repository.ts`]: REPOSITORY,
	[`${M}/Document/repository.ts`]: REPOSITORY,
	[`${M}/Agent/readModels/agents.ts`]: lines(
		'import { repository } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const listAgents = repository(() => Effect.succeed([]));",
	),
	[`${M}/Journal/follow.ts`]: lines(
		'import { JournalStore, repository, type StoreReads } from "@psytogen/flow";',
		'import { Effect, Stream } from "effect";',
		"export const watchFlow = repository((flow: string, id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    const [first] = yield* Effect.orDie(store.load(flow + id));",
		"    return first === undefined ? Stream.empty : store.subscribe(id, { from: 0 });",
		"  }),",
		");",
		"export const starterAt = repository((id: string | undefined) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    return yield* Effect.orDie(store.instance(String(id)));",
		"  }),",
		");",
	),
	[`${M}/Journal/registry.ts`]: lines(
		'import { JournalStore, repository, type StoreReads } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const starterOf = repository((flow: string, id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    return yield* Effect.orDie(store.instance(flow + id));",
		"  }),",
		");",
	),
	[`${M}/Document/retrieval.ts`]: lines(
		'import { JournalStore, repository, type StoreReads } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export type Retrieved = { query: string; sources: unknown[] };",
		"export const nearest = repository((search: { scope: unknown }) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    return yield* Effect.orDie(store.load(String(search.scope)));",
		"  }),",
		");",
		"export const readIn = repository((id: string | undefined) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    return { agent: (yield* Effect.orDie(store.load(String(id)))).length > 0 };",
		"  }),",
		");",
	),
	[`${M}/Document/readModels/documentIndex.ts`]: lines(
		'import { repository } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const dims = repository(() => Effect.succeed(undefined));",
	),
	"backend/src/providers/models/gateways/embed.ts": lines(
		'import { gateway } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const embed = gateway((values: string[], _reason: string) =>",
		"  Effect.succeed({ vectors: values.map(() => [0]), cost: undefined }),",
		'  { sends: false, reaches: "a rates API" },',
		");",
	),
};

function project(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-rules-"));
	for (const [path, text] of Object.entries({ ...BASE, ...files })) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	roots.push(dir);
	return dir;
}

function admitsIn(root: string): Record<string, string> {
	const reading = readService(root);
	return Object.fromEntries(
		(reading.services ?? []).map((s) => [
			s.file
				.replace(`${M}/`, "")
				.replace(/\/services\/|\.ts$/g, (x) => (x === ".ts" ? "" : "/")),
			s.admits ?? "-",
		]),
	);
}

const SERVICES = (module: string): Record<string, string> => ({
	[`${M}/${module}/services/get.ts`]: template("flow/module/services/get.ts", {
		Module: module,
	}),
	[`${M}/${module}/services/follow.ts`]: template(
		"flow/module/services/follow.ts",
		{ Module: module },
	),
	[`${M}/${module}/services/fulfilFollow.ts`]: template(
		"flow/module/services/flowFollow.ts",
		{ Module: module, flow: "fulfil" },
	),
});

const moduleRule = (auth: boolean): string => {
	const asks = auth
		? [
				["mayRead", "anyOf(hasRole(ADMIN), isOwner)", "REFUSED"],
				["mayFollow", "anyOf(hasRole(ADMIN), isStarter)", "FOLLOW_REFUSED"],
				["mayStart", "isOwner", "START_REFUSED"],
			]
		: [
				["mayRead", "anyone", "REFUSED"],
				["mayFollow", "anyone", "FOLLOW_REFUSED"],
				["mayStart", "anyone", "START_REFUSED"],
			];
	return template("module/rule.ts", { Name: "Order" })
		.replace(
			"// psytogen:imports",
			lines(
				"import {",
				"\tanyone,",
				...(auth
					? ["\tanyOf,", "\thasRole,", "\tisOwner,", "\tisStarter,"]
					: []),
				"\trule,",
				"\t// psytogen:rule-imports",
				'} from "@psytogen/flow";',
				...(auth
					? [
							"import {",
							"\tADMIN,",
							"\t// psytogen:role-imports",
							'} from "../../providers/procedures/roles.ts";',
						]
					: []),
				"// psytogen:imports",
				"",
				"export const mayCreate = rule(anyone);",
				"",
				"export const CREATE_REFUSED = {",
				"\treason: (id: string) =>",
				`\t\t\`Order \${id}: the module's rule does not admit this caller to create it\`,`,
				'\tnext: "sign in as a user the rule admits",',
				"};",
			),
		)
		.replace(
			"// psytogen:rules",
			lines(
				...asks.flatMap(([name, asked, words]) => [
					`export const ${name} = rule(${asked});`,
					`export const ${words} = { reason: (id: string) => id, next: "ask" };`,
				]),
				"// psytogen:rules",
			),
		);
};

const asking = (
	module: string,
	name: string,
	asked: string,
	imports: string,
) => ({
	[`${M}/${module}/services/${name}.ts`]: lines(
		'import { Caller, refuse, service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		imports,
		`export const ${name} = service({`,
		`  name: "${name}",`,
		'  description: "asks a rule",',
		"  input: Schema.Struct({}),",
		"  run: () => Effect.gen(function* () {",
		"    const caller = yield* Caller;",
		`    if (!${asked}) return yield* refuse("no", "no");`,
		"    return { ok: true };",
		"  }),",
		"});",
	),
});

describe("every rule the generator writes, in each access form, read as what it admits", () => {
	test("a module's rule with auth: get and follow the owner or an admin, a flow's follow its starter or an admin", () => {
		const root = project({
			[`${M}/Order/rule.ts`]: moduleRule(true),
			...SERVICES("Order"),
		});
		expect(admitsIn(root)).toEqual({
			"Order/follow": "owner or role:admin",
			"Order/fulfilFollow": "starter or role:admin",
			"Order/get": "owner or role:admin",
		});
	});

	test("a module's rule written --no-auth admits anyone", () => {
		const root = project({
			[`${M}/Order/rule.ts`]: moduleRule(false),
			...SERVICES("Order"),
		});
		expect(admitsIn(root)).toEqual({
			"Order/follow": "anyone",
			"Order/fulfilFollow": "anyone",
			"Order/get": "anyone",
		});
	});

	test("the agents' rule: its role, or under signed-in any signed-in caller, on list and get", () => {
		const agents = (rule: string) =>
			admitsIn(
				project({
					[`${M}/Agent/rule.ts`]: rule,
					[`${M}/Agent/services/get.ts`]: template(
						"flow/module/services/get.ts",
						{ Module: "Agent" },
					),
					[`${M}/Agent/services/list.ts`]: template(
						"agent/module/services/list.ts",
						{},
					),
					[`${M}/Journal/page.ts`]: template(
						"project/backend/src/modules/Journal/page.ts",
						{},
					),
				}),
			);
		expect(agents(template("agent/module/rule.ts", { ROLE: "ADMIN" }))).toEqual(
			{ "Agent/get": "role:admin", "Agent/list": "role:admin" },
		);
		expect(agents(template("agent/module/rule.ts", { ROLE: "STAFF" }))).toEqual(
			{ "Agent/get": "role:staff", "Agent/list": "role:staff" },
		);
		expect(agents(template("agent/signed-in/rule.ts", {}))).toEqual({
			"Agent/get": "signed-in",
			"Agent/list": "signed-in",
		});
	});

	const corpus = (read: string, write: string, auth = true) =>
		admitsIn(
			project({
				[`${M}/Document/rule.ts`]: auth
					? corpusRule(read, write)
					: template("corpus/module/rule.ts", { Module: "Document" }),
				[`${M}/Document/scope.ts`]: template("corpus/module/scope.ts", {}),
				...SERVICES("Document"),
				[`${M}/Document/services/search.ts`]: template(
					"corpus/module/services/search.ts",
					{ readModel: "documentIndex" },
				),
				[`${M}/Document/services/add.ts`]: template(
					"corpus/module/services/add.ts",
					{ Module: "Document" },
				),
				[`${M}/Document/decide.ts`]: lines(
					"export const decide = (_s: unknown, _c: unknown): unknown[] => [];",
					"export const takes = (_s: unknown, _c: unknown): boolean => true;",
				),
				[`${M}/Document/facts.ts`]:
					"export const revisionOf = (key: string) => ({ id: key, revision: 1 });",
				[`${M}/Journal/page.ts`]: "export const MOST = 50;",
				[`${M}/Journal/limits.ts`]: lines(
					'export const FLOWS = { "Document.ingest": { TITLE: 100, TEXT: 1000 } } as const;',
					"export const atMost = <S>(schema: S, _most: number): S => schema;",
				),
				[`${M}/Journal/registry.ts`]: lines(
					'import { JournalStore, repository, stage, type StoreReads } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const starterOf = repository((flow: string, id: string) =>",
					"  Effect.gen(function* () {",
					"    const store: StoreReads = yield* JournalStore;",
					"    const [first] = yield* Effect.orDie(store.load(flow + id));",
					"    return first === undefined ? undefined : { by: first.kind };",
					"  }),",
					");",
					"export const begin = repository((flow: string, input: { id: string }, by: string | undefined) =>",
					"  Effect.map(stage({ entityId: flow + input.id, facts: [by], after: 0 }), () => true),",
					");",
				),
			}),
		);

	test.each([
		[
			"owner",
			"signed-in",
			"owner or role:admin",
			"owner or role:admin",
			"signed-in",
		],
		["anyone", "role:admin", "anyone", "anyone", "role:admin"],
		["signed-in", "signed-in", "signed-in", "signed-in", "signed-in"],
		[
			"role:staff",
			"role:staff",
			"role:admin or role:staff",
			"role:admin or role:staff",
			"role:admin or role:staff",
		],
		["role:admin", "role:admin", "role:admin", "role:admin", "role:admin"],
		["agents", "anyone", "role:admin", "agents or role:admin", "anyone"],
	])(
		"a corpus read %s and written %s: get and follow %s, search %s, add %s; a flow's follow its starter or an admin",
		(read, write, get, search, add) => {
			expect(corpus(read, write)).toEqual({
				"Document/add": add,
				"Document/follow": get,
				"Document/fulfilFollow": "starter or role:admin",
				"Document/get": get,
				"Document/search": search,
			});
		},
	);

	test("a corpus written --no-auth admits anyone everywhere", () => {
		expect(corpus("anyone", "anyone", false)).toEqual({
			"Document/add": "anyone",
			"Document/follow": "anyone",
			"Document/fulfilFollow": "anyone",
			"Document/get": "anyone",
			"Document/search": "anyone",
		});
	});

	test("a service written with a role by add service: that role; one written with none: anyone", () => {
		const root = project({
			[`${M}/Order/rule.ts`]: lines(
				'import { hasRole, rule } from "@psytogen/flow";',
				'import { ADMIN } from "../../providers/procedures/roles.ts";',
				"export const holdsAdmin = rule(hasRole(ADMIN));",
				`export const ADMIN_REFUSED = { reason: \`this service is for a person holding the role ${hole("ADMIN")}\`, next: "ask an admin for the role" };`,
			),
			[`${M}/Order/services/purge.ts`]: lines(
				'import { Caller, refuse, service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { ADMIN_REFUSED, holdsAdmin } from "../rule.ts";',
				"export const purge = service({",
				'  name: "purge",',
				'  description: "Answers the id it is given.",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: ({ id }) =>",
				"    Effect.gen(function* () {",
				"      if (!holdsAdmin(yield* Caller)) {",
				"        return yield* refuse(ADMIN_REFUSED.reason, ADMIN_REFUSED.next);",
				"      }",
				"      return { id };",
				"    }),",
				"});",
			),
			[`${M}/Order/services/list.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				"export const list = service({",
				'  name: "list",',
				'  description: "Answers ok.",',
				"  input: Schema.Struct({}),",
				"  run: () => Effect.gen(function* () { return { ok: true }; }),",
				"});",
			),
		});
		expect(admitsIn(root)).toEqual({
			"Order/list": "anyone",
			"Order/purge": "role:admin",
		});
	});

	const REGISTRY = lines(
		'import { JournalStore, repository, stage, type StoreReads } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const starterOf = repository((flow: string, id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    const [first] = yield* Effect.orDie(store.load(flow + id));",
		"    return first === undefined ? undefined : { by: first.kind };",
		"  }),",
		");",
		"export const begin = repository((flow: string, input: { id: string }, by: string | undefined) =>",
		"  Effect.map(stage({ entityId: flow + input.id, facts: [by], after: 0 }), () => true),",
		");",
	);

	test("the generated first flow's start, make and a later flow's start ask the module's rules before the work, and read as those rules, with auth and without", () => {
		const flows = {
			[`${M}/Journal/registry.ts`]: REGISTRY,
			[`${M}/Order/decide.ts`]:
				"export const decide = (_s: unknown, _c: unknown): unknown[] => [];",
			[`${M}/Order/samples.ts`]:
				"export const sampleCreate = (id: string, by?: string) => ({ id, by });",
			[`${M}/Order/services/fulfilStart.ts`]: template(
				"flow/create/service.ts",
				{ Module: "Order", flow: "fulfil" },
			),
			[`${M}/Order/services/make.ts`]: template(
				"flow/module/services/make.ts",
				{ Module: "Order", flow: "fulfil" },
			),
			[`${M}/Order/services/shipStart.ts`]: template("flow/start/service.ts", {
				Module: "Order",
				flow: "ship",
			}),
		};
		expect(
			admitsIn(
				project({
					...flows,
					[`${M}/Order/rule.ts`]: moduleRule(true),
				}),
			),
		).toEqual({
			"Order/fulfilStart": "anyone",
			"Order/make": "anyone",
			"Order/shipStart": "owner",
		});
		expect(
			admitsIn(
				project({
					...flows,
					[`${M}/Order/rule.ts`]: moduleRule(false),
				}),
			),
		).toEqual({
			"Order/fulfilStart": "anyone",
			"Order/make": "anyone",
			"Order/shipStart": "anyone",
		});
		const narrowed = moduleRule(true).replace(
			"export const mayCreate = rule(anyone);",
			"export const mayCreate = rule(hasRole(ADMIN));",
		);
		expect(
			admitsIn(project({ ...flows, [`${M}/Order/rule.ts`]: narrowed })),
		).toEqual({
			"Order/fulfilStart": "role:admin",
			"Order/make": "role:admin",
			"Order/shipStart": "owner",
		});
	});

	test("a service whose body is a signalling service's run alone, given a constant flow, last and read past its own parameters, names that flow; any other names none", () => {
		const probe = (
			name: string,
			input: string,
			[parameters, run]: readonly [string, string],
			target = "signal",
		) =>
			lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				`import { ${target} } from "../../Journal/services/signal.ts";`,
				'const FLOW = "Order.fulfil";',
				`export const ${name} = service({`,
				`  name: "${name}",`,
				'  description: "a probe",',
				`  input: ${input},`,
				`  run: ${parameters} => Effect.gen(function* () { return yield* ${run}; }),`,
				"});",
			);
		const omitted = 'signal.input.mapFields(Struct.omit(["flow"]))';
		const root = project({
			[`${M}/Journal/registry.ts`]: lines(
				'import { repository, stageSignal } from "@psytogen/flow";',
				"export const send = repository((flow: string, id: string) =>",
				'  stageSignal(flow as never, id, "retry", null),',
				");",
			),
			[`${M}/Journal/services/signal.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { send } from "../registry.ts";',
				"export const signal = service({",
				'  name: "signal",',
				'  description: "sends a signal",',
				"  input: Schema.Struct({ flow: Schema.String, id: Schema.String }),",
				"  run: ({ flow, id }) => Effect.gen(function* () { return yield* send(flow, id); }),",
				"});",
				"export const echo = service({",
				'  name: "echo",',
				'  description: "signals nothing",',
				"  input: Schema.Struct({ flow: Schema.String, id: Schema.String }),",
				"  run: ({ flow }) => Effect.gen(function* () { return flow; }),",
				"});",
			),
			[`${M}/Order/services/fulfilSignal.ts`]: template(
				"flow/module/services/signal.ts",
				{ Module: "Order", flow: "fulfil" },
			),
			[`${M}/Order/services/first.ts`]: probe("first", "signal.input", [
				"(input)",
				"signal.run({ flow: FLOW, ...input })",
			]),
			[`${M}/Order/services/shadowed.ts`]: probe(
				"shadowed",
				"Schema.Struct({ FLOW: Schema.String, id: Schema.String })",
				["({ FLOW, ...input })", "signal.run({ ...input, flow: FLOW })"],
			),
			[`${M}/Order/services/echoed.ts`]: probe(
				"echoed",
				"Schema.Struct({ id: Schema.String })",
				["(input)", "echo.run({ ...input, flow: FLOW })"],
				"echo",
			),
			[`${M}/Order/services/chained.ts`]: probe(
				"chained",
				omitted,
				["(input)", "fulfilSignal.run({ ...input, flow: FLOW } as never)"],
				"signal",
			).replace(
				'import { Effect, Schema } from "effect";',
				'import { Effect, Schema, Struct } from "effect";\nimport { fulfilSignal } from "./fulfilSignal.ts";',
			),
			[`${M}/Order/services/expressed.ts`]: probe("expressed", omitted, [
				"(input)",
				"signal.run({ ...input, flow: FLOW })",
			])
				.replace(
					"Effect.gen(function* () { return yield* signal.run({ ...input, flow: FLOW }); })",
					"signal.run({ ...input, flow: FLOW })",
				)
				.replace(
					'import { Effect, Schema } from "effect";',
					'import { Schema, Struct } from "effect";',
				),
		});
		const reading = readService(root);
		expect(
			Object.fromEntries(
				(reading.services ?? []).map((s) => [s.name, s.flow ?? "-"]),
			),
		).toEqual({
			fulfilSignal: "Order.fulfil",
			signal: "-",
			echo: "-",
			first: "-",
			shadowed: "-",
			echoed: "-",
			chained: "-",
			expressed: "-",
		});
	});
});

describe("a control signal under the service's own rule", () => {
	test("a service handing admitSignal its module's rule for end or retry admits by that rule and states it; for another wait, or a rule of another form, one line and its admits a custom rule; one handing none a custom rule", () => {
		const signalling = (name: string, wait: string, own: string) =>
			lines(
				'import { service } from "@psytogen/flow";',
				'import { admitSignal } from "@psytogen/runtime";',
				'import { Effect, Schema } from "effect";',
				'import { holding, send } from "../../Journal/registry.ts";',
				'import { mayRun } from "../rule.ts";',
				`export const ${name} = service({`,
				`  name: "${name}",`,
				'  description: "signals the flow",',
				"  input: Schema.Struct({ id: Schema.String }),",
				`  run: ({ id }) => Effect.gen(function* () { return yield* admitSignal({ flow: "Order.fulfil", id, name: "${wait}", payload: {} }, { maxBytes: 1, holding, send }${own}); }),`,
				"});",
			);
		const root = project({
			"backend/package.json": JSON.stringify({
				dependencies: { "@psytogen/runtime": "0.0.0" },
			}),
			[`${M}/Journal/registry.ts`]: lines(
				'import { JournalStore, repository, stageSignal, type StoreReads } from "@psytogen/flow";',
				'import { Effect } from "effect";',
				"export const holding = repository((flow: string, id: string) =>",
				"  Effect.gen(function* () {",
				"    const store: StoreReads = yield* JournalStore;",
				"    return { id, definition: (yield* Effect.orDie(store.load(flow + id)))[0] as never };",
				"  }),",
				");",
				"export const send = repository((definition: never, id: string, name: string, payload: unknown, options: object) =>",
				"  stageSignal(definition, id, name, payload, options),",
				");",
			),
			[`${M}/Order/rule.ts`]: lines(
				'import { hasRole, rule } from "@psytogen/flow";',
				'import { ADMIN } from "../../providers/procedures/roles.ts";',
				"export const mayRun = rule(hasRole(ADMIN));",
			),
			[`${M}/Order/services/stop.ts`]: signalling(
				"stop",
				"end",
				", { admits: mayRun }",
			),
			[`${M}/Order/services/resume.ts`]: signalling(
				"resume",
				"retry",
				", { admits: mayRun }",
			),
			[`${M}/Order/services/approve.ts`]: signalling(
				"approve",
				"approve",
				", { admits: mayRun }",
			),
			[`${M}/Order/services/inline.ts`]: signalling(
				"inline",
				"end",
				", { admits: (caller) => mayRun(caller) }",
			),
			[`${M}/Order/services/plain.ts`]: signalling("plain", "end", ""),
		});
		const reading = readService(root);
		expect(
			Object.fromEntries(
				(reading.services ?? []).map((s) => [
					s.name,
					[s.admits, s.wait, s.ownRule ?? false],
				]),
			),
		).toEqual({
			approve: ["custom rule", "approve", false],
			inline: ["custom rule", "end", false],
			plain: ["custom rule", "end", false],
			resume: ["role:admin", "retry", true],
			stop: ["role:admin", "end", true],
		});
		expect(
			reading.unresolved
				.filter((u) => u.form === "service")
				.map((u) => u.text)
				.sort(),
		).toEqual([
			"the service approve hands admitSignal its own rule for the wait approve, which the engine refuses: a service states its own rule only for end or retry",
			"the service inline hands admitSignal its own rule, read where it is { admits: <rule> }, a rule its module's rule.ts exports",
		]);
	});
});

describe("the words joined", () => {
	test("allOf and anyOf read as they join, of no rule no one; a word reading a record the call does not give refuses; each rule the generator writes in the words the run time's approvers test holds", () => {
		const admits = (words: string, asked = "may(caller, { owner: 'u' })") =>
			admitsIn(
				project({
					[`${M}/Order/rule.ts`]: lines(
						'import { agents, allOf, anyOf, anyone, hasRole, isOwner, isStarter, rule, signedIn } from "@psytogen/flow";',
						'import { ADMIN, STAFF } from "../../providers/procedures/roles.ts";',
						`export const may = rule(${words});`,
					),
					...asking("Order", "x", asked, 'import { may } from "../rule.ts";'),
				}),
			)["Order/x"];
		expect(admits("allOf(signedIn, hasRole(ADMIN))")).toBe("role:admin");
		expect(admits("allOf(isOwner, hasRole(ADMIN))")).toBe("custom rule");
		expect(admits("anyOf(hasRole(ADMIN), anyone)")).toBe("anyone");
		expect(admits("anyOf()")).toBe("no one");
		expect(admits("allOf()")).toBe("no one");
		expect(admits("anyOf(isOwner, hasRole(ADMIN))", "may(caller)")).toBe(
			"role:admin",
		);
		const all = "may(caller, record)";
		expect(admits("anyOf(signedIn, hasRole(ADMIN))", all)).toBe("signed-in");
		expect(admits("anyOf(hasRole(ADMIN), isStarter)", all)).toBe(
			"starter or role:admin",
		);
		expect(admits("anyOf(hasRole(ADMIN), agents)", all)).toBe(
			"agents or role:admin",
		);
		expect(admits("anyOf(hasRole(STAFF), hasRole(ADMIN))", all)).toBe(
			"role:admin or role:staff",
		);
		expect(
			admits("anyOf(hasRole(ADMIN), allOf(hasRole(STAFF), isOwner))", all),
		).toBe("custom rule");
	});
});

describe("a rule outside the vocabulary is a custom rule, never anyone", () => {
	test("a function of its own, a helper's rule or a rule under a test: one line at the rule, the service's admits a custom rule", () => {
		const head = lines(
			'import { anyone, type Calling, hasRole, rule } from "@psytogen/flow";',
			'import { ADMIN } from "../../providers/procedures/roles.ts";',
			'export const REFUSED = { reason: "no", next: "ask" };',
		);
		const written = [
			"export const mayRead = (caller: Calling) => caller.user?.role === ADMIN;",
			"const adminOnly = () => hasRole(ADMIN);\nexport const mayRead = rule(adminOnly());",
			"export const mayRead = REFUSED.next === '' ? rule(anyone) : rule(hasRole(ADMIN));",
		];
		for (const rule of written) {
			const root = project({
				[`${M}/Order/rule.ts`]: lines(head, rule),
				...asking(
					"Order",
					"peek",
					"mayRead(caller)",
					'import { mayRead } from "../rule.ts";',
				),
			});
			const reading = readService(root);
			expect(reading.services?.map((s) => [s.name, s.admits])).toEqual([
				["peek", "custom rule"],
			]);
			expect(reading.unresolved.filter((u) => u.form === "rule")).toEqual([
				{
					file: `${M}/Order/rule.ts`,
					text: "mayRead is not written in the rule vocabulary",
					form: "rule",
				},
			]);
		}
	});
});
