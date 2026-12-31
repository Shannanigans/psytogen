import {
	AGENT_TYPE_ASK,
	type CheckOutput,
	compareText,
	type Deviation,
	describeDeviation,
	type Flow,
	type Manifest,
	type ManifestModule,
	type Step,
	unionOf,
} from "@psytogen/mapper";
import { expect, test } from "vitest";
import { ARRANGEMENTS, CONNECTORS } from "./frame.js";
import {
	CARD_KINDS,
	type CardKind,
	CONNECTOR_KINDS,
	DEPTHS,
	type Depth,
	descriptionOf,
	laneId,
	laneOfModule,
	MODULE_CARDS,
	PERSONAL,
} from "./kinds.js";
import {
	type Box,
	CW,
	type Placed,
	type Point,
	placeMap,
	type Title,
} from "./layout.js";
import { type LayoutProblems, layoutProblems } from "./layout-problems.js";
import { litBy } from "./lit.js";
import { mapModel } from "./map.js";
import {
	connectorPath,
	type MapLayout,
	type Route,
	routeMap,
} from "./route.js";

const FIXTURES = import.meta.glob<Manifest>(
	[
		"../../mapper/fixtures/**/manifest.json",
		"../../mapper/src/fixtures/manifests/*.json",
		"!../../mapper/src/fixtures/manifests/*.expected.json",
	],
	{ import: "default", eager: true },
);

const manifestOf = (file: string): Manifest => {
	const manifest = FIXTURES[file];
	if (manifest === undefined) throw new Error(`no fixture ${file}`);
	return manifest;
};

test("every fixture's model is the same twice; each connector joins cards of its kind's ends; each card lies in a declared module's lane at its kind's depth, in a group of its kind's, or is listed unplaced; each declared module is a lane, one card or the Platform lane's by its parts, one of them", () => {
	expect(Object.keys(FIXTURES).length).toBeGreaterThan(10);
	for (const file of Object.keys(FIXTURES).sort()) {
		const manifest = manifestOf(file);
		const model = mapModel(manifest);
		expect(JSON.stringify(mapModel(manifest)), file).toBe(
			JSON.stringify(model),
		);
		const cards = new Map(model.cards.map((c) => [c.id, c]));
		const groups = new Map(model.groups.map((g) => [g.id, g]));
		const lanes = new Set(model.lanes.map((l) => l.id));
		const laneOf = laneOfModule(model.lanes);
		const unplaced = new Set(model.unplaced.map((u) => u.part));
		for (const c of model.connectors) {
			const ends = CONNECTOR_KINDS[c.kind] as {
				from: readonly string[];
				to: readonly string[];
			};
			expect(
				[
					ends.from.includes(cards.get(c.from)?.kind ?? ""),
					ends.to.includes(cards.get(c.to)?.kind ?? ""),
				],
				`${file} ${c.id}`,
			).toEqual([true, true]);
		}
		for (const card of model.cards) {
			const kind = CARD_KINDS[card.kind] as {
				depth?: Depth;
				groups?: readonly string[];
			};
			const group =
				card.group === undefined ? undefined : groups.get(card.group);
			const placed =
				kind.groups?.includes(group?.kind ?? "") === true ||
				(kind.depth !== undefined &&
					card.depth === kind.depth &&
					lanes.has(laneOf(card.module ?? "")) &&
					(group === undefined || group.module === card.module));
			expect(placed || unplaced.has(card.id), `${file} ${card.id}`).toBe(true);
		}
		expect(
			manifest.modules.filter((m) => {
				const card = model.cards.some(
					(c) =>
						MODULE_CARDS.has(c.kind) &&
						c.group !== undefined &&
						c.name === m.name,
				);
				const ways = [
					model.lanes.some((l) => l.kind === "module" && l.module === m.name),
					card,
					!card &&
						model.lanes.some(
							(l) => l.kind === "platform" && l.modules.includes(m.name),
						),
				];
				return ways.filter(Boolean).length !== 1;
			}),
			file,
		).toEqual([]);
		for (const g of model.groups)
			if (g.within !== undefined)
				expect(lanes.has(g.within) || groups.has(g.within), g.id).toBe(true);
	}
});

test("a module added before the others leaves every other card's and connector's id as it was", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const [first] = manifest.modules;
	if (first === undefined) throw new Error("the fixture holds no module");
	const before = mapModel(manifest);
	const after = mapModel({
		...manifest,
		modules: [
			{
				kind: "module",
				name: "Added",
				path: `${first.path}-added`,
				layer: first.layer,
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
				services: [
					{
						kind: "service",
						name: "quote",
						module: "Added",
						file: `${first.path}-added/quote.ts`,
						services: [],
						gateways: [],
					},
				],
			},
			...manifest.modules,
		],
	});
	const ids = (m: typeof before) => [
		...m.cards.map((c) => c.id),
		...m.connectors.map((c) => c.id),
	];
	expect(ids(after)).toEqual(expect.arrayContaining(ids(before)));
	expect(ids(after).length).toBe(ids(before).length + 1);
});

test("a service's edges are its own steps' where they are read whole, what its import closure adds a fact; with its steps unread, its fields", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const order = manifest.modules.find((m) => m.name === "Order");
	const quote = order?.services?.find((v) => v.name === "quote");
	if (order === undefined || quote === undefined)
		throw new Error("the fixture holds no Order.quote");
	const withQuote = (steps: Step[]): Manifest => ({
		...manifest,
		modules: manifest.modules.map((m) =>
			m !== order
				? m
				: {
						...m,
						services: (m.services ?? []).map((v) =>
							v !== quote
								? v
								: { ...v, services: [...v.services, "Order.status"], steps },
						),
					},
		),
	});
	const calls = (model: ReturnType<typeof mapModel>) =>
		model.connectors
			.filter((c) => c.kind === "calls" && c.from === "service:Order.quote")
			.map((c) => c.to);
	const whole = mapModel(
		withQuote([
			{
				kind: "service",
				text: "get.run({ id })",
				name: "get",
				module: "Order",
			},
		]),
	);
	expect(calls(whole)).toEqual(["service:Order.get"]);
	expect(
		whole.cards
			.find((c) => c.id === "service:Order.quote")
			?.facts.find((f) => f.name === "reached beyond its steps")?.value,
	).toBe("Order.status, rateOf");
	expect(
		calls(mapModel(withQuote([{ kind: "unread", text: "body" }]))),
	).toEqual(["service:Order.get", "service:Order.status"]);
});

test("two modules holding parts of one name: each part's connectors leave its own card, and a name both hold joins neither, listed as more than one", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const order = manifest.modules.find((m) => m.name === "Order");
	if (order === undefined) throw new Error("the fixture holds no Order");
	const twin: ManifestModule = {
		...order,
		name: "Twin",
		path: `${order.path}-twin`,
		tables: [],
	};
	const model = mapModel({
		...manifest,
		modules: [...manifest.modules, twin],
	});
	const leaving = (prefix: string) =>
		model.connectors
			.filter((c) => c.from.startsWith(prefix))
			.map((c) => `${c.kind} ${c.to.replace(":Twin.", ":Order.")}`);
	for (const kind of ["flow", "entity"]) {
		expect(leaving(`${kind}:Order.`).length, kind).toBeGreaterThan(0);
		expect(leaving(`${kind}:Order.`), kind).toEqual(leaving(`${kind}:Twin.`));
	}
	expect(model.unjoined).toContainEqual({
		from: "page:web./chat/:id",
		kind: "streams",
		name: "Order.fulfil",
		why: "more than one flow of this name",
	});
});

test("a page's calls: each a calls-in connector from the page to the surface of its name, its calls a fact of the page's card, a call naming no surface listed unjoined", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const model = mapModel({
		...manifest,
		clients: manifest.clients.map((c) => ({
			...c,
			pages: c.pages.map((p) =>
				p.name === "/chat/:id"
					? { ...p, calls: ["order.fulfilStart", "order.gone"] }
					: p,
			),
		})),
	});
	const from = "page:web./chat/:id";
	expect(
		model.connectors
			.filter((c) => c.from === from && c.kind === "calls-in")
			.map((c) => c.to),
	).toEqual(["surface:Order.order.fulfilStart"]);
	expect(
		model.cards
			.find((c) => c.id === from)
			?.facts.find((f) => f.name === "calls")?.value,
	).toBe("order.fulfilStart, order.gone");
	expect(model.unjoined.filter((u) => u.from === from)).toEqual([
		{
			from,
			kind: "calls-in",
			name: "order.gone",
			why: "no surface of this name",
		},
	]);
});

test("a reaction's on: a starts connector from each entity whose facts hold the kind to the flow, each kind and its owners on the flow's card, message_received a party's inbox's, a kind no entity holds listed unjoined", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const model = mapModel({
		...manifest,
		modules: manifest.modules.map((m) =>
			m.name === "Order"
				? {
						...m,
						flows: (m.flows ?? []).map((f) =>
							f.name === "Order.triage"
								? {
										...f,
										on: [
											"DocumentIndexed",
											"OrderNoted",
											"message_received",
											"Nowhere",
										],
									}
								: f,
						),
					}
				: m.name === "Agent"
					? {
							...m,
							entities: m.entities.map((e) => ({
								...e,
								facts: [...(e.facts ?? []), { name: "OrderNoted" }],
							})),
						}
					: m,
		),
	});
	const flow = "flow:Order.Order.triage";
	expect(
		model.connectors
			.filter((c) => c.kind === "starts" && c.to === flow)
			.map((c) => [c.from, c.to]),
	).toEqual([
		["entity:Document.Document", flow],
		["entity:Agent.Agent", flow],
		["entity:Order.Order", flow],
	]);
	expect(
		model.cards
			.find((c) => c.id === flow)
			?.facts.find((f) => f.name === "starts on")?.value,
	).toBe(
		"DocumentIndexed (Document), OrderNoted (Agent, Order), message_received (a party's inbox), Nowhere (no entity)",
	);
	expect(
		model.unjoined.filter((u) => u.kind === "starts" && u.from === flow),
	).toEqual([
		{
			from: flow,
			kind: "starts",
			name: "Nowhere",
			why: "no entity's fact of this name",
		},
	]);
});

test("a service's card says whose gate stops a caller or that it is open, a flow's that the worker begins it; neither row where neither is read", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const said = (m: Manifest, id: string, row: string) =>
		mapModel(m)
			.cards.find((c) => c.id === id)
			?.facts.find((f) => f.name === row)?.value;
	const gated: Manifest = {
		...manifest,
		modules: manifest.modules.map((m) =>
			m.name === "Agent"
				? { ...m, gate: `${m.path}/gate.ts` }
				: m.name === "Order"
					? {
							...m,
							services: (m.services ?? []).map((v) => ({
								...v,
								gate: v.name === "get" ? "open" : "gated",
							})),
							flows: (m.flows ?? []).map((f) => ({ ...f, standing: true })),
						}
					: m,
		),
	};
	const rows = [
		["service:Order.get", "gate"],
		["service:Order.list", "gate"],
		["flow:Order.Order.triage", "begun by"],
	] as const;
	expect(rows.map(([id, row]) => said(gated, id, row))).toEqual([
		"open to whoever the gate of Agent stops, as themself",
		"whoever the gate of Agent stops calls it as a stranger",
		"the worker, once, for nobody",
	]);
	expect(rows.map(([id, row]) => said(manifest, id, row))).toEqual([
		undefined,
		undefined,
		undefined,
	]);
});

test("a flow's card says which versions it migrates from and how, none where it states none", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const said = (migrations?: Flow["migrations"]) =>
		mapModel({
			...manifest,
			modules: manifest.modules.map((m) => ({
				...m,
				flows: (m.flows ?? []).map((f) =>
					f.name === "Order.fulfil" && migrations !== undefined
						? { ...f, migrations }
						: f,
				),
			})),
		})
			.cards.find((c) => c.kind === "flow" && c.name === "Order.fulfil")
			?.facts.find((f) => f.name === "migrates from")?.value;
	expect(said({ "1": "no-transform", "2": "transform" })).toBe(
		"1 with no transform (a dry run checks its input), 2 by a transform",
	);
	expect(said()).toBeUndefined();
});

test("a flow's card says what it takes, each field with its schema, nothing where none was read", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const said = (input: Flow["input"]) =>
		mapModel({
			...manifest,
			modules: manifest.modules.map((m) => ({
				...m,
				flows: (m.flows ?? []).map(({ input: _, ...f }) =>
					input === undefined ? f : { ...f, input },
				),
			})),
		})
			.cards.find((c) => c.kind === "flow" && c.name === "Order.fulfil")
			?.facts.find((f) => f.name === "input")?.value;
	expect(said({ id: "Schema.String", at: "At" })).toBe(
		"{ id: Schema.String, at: At }",
	);
	expect(said(undefined)).toBeUndefined();
});

test("a flow's fallback fact draws each model's chain in order, none where no model falls back", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const fallbackOf = (fallback: Record<string, string[]> | undefined) =>
		mapModel({
			...manifest,
			modules: manifest.modules.map((m) => ({
				...m,
				flows: (m.flows ?? []).map((f) =>
					f.name === "Order.fulfil" && fallback !== undefined
						? { ...f, fallback }
						: f,
				),
			})),
		})
			.cards.find((c) => c.kind === "flow" && c.name === "Order.fulfil")
			?.facts.find((f) => f.name === "fallback")?.value;
	expect(fallbackOf({ deep: ["spare"], fast: ["spare", "deep"] })).toBe(
		"deep → spare, fast → spare → deep",
	);
	expect(fallbackOf(undefined)).toBeUndefined();
});

test("a flow's waits fact lists each wait by name, who may answer it and its payload's schema as written where one is read", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const model = mapModel({
		...manifest,
		modules: manifest.modules.map((m) => ({
			...m,
			flows: (m.flows ?? []).map((f) =>
				f.name === "Order.fulfil"
					? {
							...f,
							waits: {
								retry: { answer: "role:admin" },
								paid: {
									answer: "starter",
									payload: "Schema.Struct({ amount: Schema.Number })",
								},
							},
						}
					: f,
			),
		})),
	});
	const waits = model.cards
		.find((c) => c.kind === "flow" && c.name === "Order.fulfil")
		?.facts.find((f) => f.name === "waits")?.value;
	expect(waits).toBe(
		"paid (starter) Schema.Struct({ amount: Schema.Number }), retry (role:admin)",
	);
});

const found = (p: LayoutProblems) =>
	Object.entries(p.found).filter(([, named]) => named.length > 0);

test("the server's platform: each provider and wiring module one card of its kind, its purpose its description, in its layer's group inside the lane Platform, the model's last and the first drawn, joined to the others it imports, a wiring module's parts drawn in it, and a module of a shared layer by its parts, no lane of its own, laid out with nothing found; an entry point's card lists the files it exports by module", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const at = (place: string) => `backend/src/${place}`;
	const mod = (
		name: string,
		path: string,
		layer: string,
		imports: string[],
		surfaces: ManifestModule["surfaces"] = [],
	): ManifestModule => ({
		kind: "module",
		name,
		path: at(path),
		layer,
		pages: [],
		tables: [],
		entities: [],
		surfaces,
		imports,
	});
	const server = mod(
		"Server",
		"wiring/server",
		"wiring",
		["Database", "Trpc"],
		[
			{
				kind: "surface",
				name: "GET /health",
				module: "Server",
				binding: "http",
			},
		],
	);
	const rest = [
		mod("Api", "api/router", "api", ["Trpc"]),
		{
			...mod("Database", "providers/database", "providers", ["Env"]),
			purpose: "Opens the database.",
		},
		mod("Env", "providers/env", "providers", []),
		mod("Trpc", "wiring/trpc", "wiring", ["Database"]),
		mod("Worker", "wiring/worker", "wiring", ["Database", "Env"]),
	];
	const manifest = (modules: ManifestModule[]): Manifest => ({
		...base,
		clients: [],
		stores: [],
		modules,
		entryPoints: [
			{
				kind: "entrypoint",
				name: "@demo/backend/router",
				file: at("api/router/router.ts"),
				values: [],
				types: ["AppRouter"],
				exports: [at("wiring/trpc/appRouter.ts")],
			},
		],
	});
	const taking = (m: ManifestModule): ManifestModule => ({
		...m,
		takes:
			(m.imports ?? []).length === 0
				? {}
				: {
						[`${m.path}/index.ts`]: (m.imports ?? []).map(
							(n) => `${rest.find((r) => r.name === n)?.path}/index.ts`,
						),
					},
	});
	const model = mapModel(
		manifest([...rest.map((m) => (m.name === "Api" ? m : taking(m))), server]),
	);
	expect({
		lanes: model.lanes.map((l) => l.id),
		cards: model.cards
			.filter((c) => MODULE_CARDS.has(c.kind))
			.map((c) => [
				c.id,
				c.depth,
				model.groups.find((g) => g.id === c.group)?.within,
				descriptionOf(c),
			]),
		health: model.groups.find((g) => g.id === "reach:Server.http")?.within,
		imports: model.connectors
			.filter((c) => c.kind === "imports")
			.map((c) => c.id),
		entry: model.cards
			.filter((c) => c.kind === "entry-point")
			.map((c) => {
				const g = model.groups.find((x) => x.id === c.group);
				return [c.tag, c.exported, g?.title, g?.within];
			}),
		unplaced: model.unplaced,
		unjoined: model.unjoined,
	}).toEqual({
		lanes: ["platform"],
		cards: [
			["provider:Database", "services", "platform", "Opens the database."],
			["provider:Env", "services", "platform", undefined],
			["wiring:Trpc", "services", "platform", undefined],
			["wiring:Worker", "services", "platform", undefined],
			["wiring:Server", "services", "platform", undefined],
		],
		health: "platform",
		imports: [
			"imports:provider:Database>provider:Env",
			"imports:wiring:Trpc>provider:Database",
			"imports:wiring:Worker>provider:Database",
			"imports:wiring:Worker>provider:Env",
		],
		entry: [
			[
				"1 file",
				[{ module: "Trpc", files: [at("wiring/trpc/appRouter.ts")] }],
				"Api · Entry points",
				"platform",
			],
		],
		unplaced: [],
		unjoined: [],
	});
	for (const arrangement of ARRANGEMENTS) {
		const layout = routeMap(model, placeMap(model, arrangement));
		expect(layout.routes.length, arrangement).toBe(model.connectors.length);
		for (const { style } of CONNECTORS.styles)
			expect(
				found(layoutProblems(model, layout, style)),
				`${arrangement} ${style}`,
			).toEqual([]);
	}
	const bands = placeMap(model, "bands");
	if (bands.arrangement !== "bands") throw new Error("not bands");
	expect([...bands.lanes].sort((a, b) => a.x - b.x).map((l) => l.id)).toEqual([
		"platform",
	]);
	const alone = mapModel(manifest(rest));
	expect(
		alone.lanes.map((l) => [l.id, l.kind, l.kind === "platform" && l.modules]),
	).toEqual([
		["platform", "platform", ["Api", "Database", "Env", "Trpc", "Worker"]],
	]);
	expect(
		alone.groups
			.filter((g) => g.kind === "platform")
			.map((g) => [g.title, g.within]),
	).toEqual([
		["Providers", "platform"],
		["Wiring", "platform"],
	]);
	const requestStack = [
		{
			kind: "hook" as const,
			name: "onSend",
			file: at("wiring/server/security.ts"),
			line: 25,
		},
		{
			kind: "mount" as const,
			name: "mountMcp",
			file: at("wiring/server/app.ts"),
			line: 79,
			from: at("wiring/mcp/mcp.ts"),
		},
	];
	expect(
		mapModel({ ...manifest([...rest, server]), requestStack }).project.stack,
	).toEqual({
		lane: "platform",
		entries: [
			{ kind: "hook", name: "onSend", at: "wiring/server/security.ts:25" },
			{
				kind: "mount",
				name: "mountMcp",
				at: "wiring/server/app.ts:79",
				from: "wiring/mcp/mcp.ts",
			},
		],
	});
	expect(
		mapModel({ ...manifest(rest), requestStack }).project.stack?.lane,
	).toBeUndefined();
});

test("the callers the code writes are the project's, each in words at its place from the source root, over both sides of a difference too; none written, none held", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const caller = (file: string) => ({
		file: `backend/src/${file}`,
		line: 8,
		source: "command" as const,
		as: 'user { id: "x" }',
	});
	const said = (file: string) => ({
		who: 'command as user { id: "x" }',
		at: `${file}:8`,
	});
	const a = { ...base, callers: [caller("a.ts"), caller("b.ts")] };
	const b = { ...base, callers: [{ ...caller("b.ts") }] };
	expect(mapModel(a).project.callers).toEqual([said("a.ts"), said("b.ts")]);
	expect(mapModel(unionOf(a, b)).project.callers).toEqual([
		said("b.ts"),
		said("a.ts"),
	]);
	expect("callers" in mapModel(base).project).toBe(false);
});

test("the files taking the database client are the project's, each at its path from the source root, over both sides of a difference too; none, none held", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const taker = (file: string) => ({
		file: `backend/src/${file}`,
		takes: ["pg", "prismaClient of client.ts"],
	});
	const said = (at: string) => ({ takes: "pg; prismaClient of client.ts", at });
	const a = { ...base, databaseTakers: [taker("a.ts"), taker("b.ts")] };
	const b = { ...base, databaseTakers: [taker("b.ts")] };
	expect(mapModel(unionOf(a, b)).project.databaseTakers).toEqual([
		said("b.ts"),
		said("a.ts"),
	]);
	expect("databaseTakers" in mapModel(base).project).toBe(false);
});

test("each version of each policy is the project's, in words at its text, over both sides of a difference too; none, none held", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const policy = (...versions: number[]) => ({
		name: "terms",
		module: "Policies",
		asks: "acceptance" as const,
		file: "backend/src/policies.ts",
		versions: versions.map((version) => ({
			version,
			from: `2026-0${version}-01`,
			askAgain: version > 1,
			text: `backend/src/${version}.md`,
			hash: "a1",
		})),
	});
	const a = { ...base, policies: [policy(1)] };
	const b = { ...base, policies: [policy(2)] };
	expect(mapModel(unionOf(a, b)).project.policies).toEqual([
		{
			what: "terms, asks acceptance · version 1 from 2026-01-01",
			at: "1.md",
		},
		{
			what: "terms, asks acceptance · version 2 from 2026-02-01, asked again",
			at: "2.md",
		},
	]);
	expect("policies" in mapModel(base).project).toBe(false);
});

test("the paths and the router's type in the Platform lane by their entry points, a page importing them where a file of its files does, a client's file of no page on no card; a card with a call line to one of a file's repository functions drawing no import line to them, one with none keeping its file's lines", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const at = (place: string) => `backend/src/${place}`;
	const inbox = at("modules/Journal/inbox.ts");
	const plain = { pages: [], tables: [], entities: [], surfaces: [] };
	const service = (name: string, steps?: Step[]) => ({
		kind: "service" as const,
		name,
		module: "Auth",
		file: at(`modules/Auth/${name}.ts`),
		services: [],
		gateways: [],
		...(steps === undefined ? {} : { steps }),
	});
	const shared = (name: string, path: string, layer: string) => ({
		kind: "module" as const,
		name,
		path: at(path),
		layer,
		...plain,
		imports: [],
		takes: {},
	});
	const entry = (name: string, file: string) => ({
		kind: "entrypoint" as const,
		name,
		file: at(file),
		values: [],
		types: [],
	});
	const model = mapModel({
		...base,
		stores: [],
		clients: [
			{
				kind: "client",
				name: "web",
				path: "clients/web",
				layer: "client",
				form: "spa",
				pages: [
					["home", ["HomePage.tsx", "trpc.ts"]],
					["about", ["AboutPage.tsx"]],
				].map(([name, files]) => ({
					kind: "page" as const,
					client: "web",
					name: `${name}`,
					path: `/${name}`,
					reads: [],
					tools: [],
					files: [...(files ?? [])].map((f) => `clients/web/src/${f}`),
				})),
				takes: {
					"clients/web/src/HomePage.tsx": [at("paths/web.ts")],
					"clients/web/src/app.tsx": [at("paths/web.ts"), inbox],
					"clients/web/src/trpc.ts": [at("api/router/router.ts")],
				},
			},
		],
		modules: [
			{
				...shared("Auth", "modules/Auth", "modules"),
				imports: ["Journal"],
				takes: {
					[at("modules/Auth/markRead.ts")]: [inbox],
					[at("modules/Auth/list.ts")]: [inbox],
				},
				services: [
					service("markRead", [
						{
							kind: "write",
							text: "mark(upTo)",
							name: "markRead",
							module: "Journal",
						},
					]),
					service("list"),
				],
			},
			{
				...shared("Journal", "modules/Journal", "modules"),
				repositories: ["markRead", "inbox"].map((name) => ({
					kind: "repository" as const,
					name,
					module: "Journal",
					file: inbox,
				})),
			},
			shared("Paths", "paths", "paths"),
			shared("Router", "api/router", "api"),
		],
		entryPoints: [
			entry("@demo/backend/paths/web", "paths/web.ts"),
			entry("@demo/backend/router", "api/router/router.ts"),
		],
	});
	const groupOf = (id: string) =>
		model.groups.find(
			(g) => g.id === model.cards.find((c) => c.id === id)?.group,
		);
	expect({
		lanes: model.lanes.map((l) => [l.id, l.kind === "platform" && l.modules]),
		entries: [
			"Paths.@demo/backend/paths/web",
			"Router.@demo/backend/router",
		].map((n) => [
			groupOf(`entry-point:${n}`)?.title,
			groupOf(`entry-point:${n}`)?.within,
		]),
		lines: model.connectors
			.filter((c) => c.kind === "imports" || c.kind === "write")
			.map((c) => c.id)
			.sort(compareText),
		undrawn: model.undrawnImports,
	}).toEqual({
		lanes: [
			["lane:Auth", false],
			["lane:Journal", false],
			["platform", ["Paths", "Router"]],
		],
		entries: [
			["Paths · Entry points", "platform"],
			["Router · Entry points", "platform"],
		],
		lines: [
			"imports:page:web.home>entry-point:Paths.@demo/backend/paths/web",
			"imports:page:web.home>entry-point:Router.@demo/backend/router",
			"imports:service:Auth.list>repository:Journal.inbox",
			"imports:service:Auth.list>repository:Journal.markRead",
			"write:service:Auth.markRead>repository:Journal.markRead",
		],
		undrawn: [
			{
				from: "web",
				to: "Journal",
				why: "on no card: clients/web/src/app.tsx",
			},
		],
	});
});

test("each module's takes: an imports line from each card whose file imports another module's file (a flow's also its agent's tools file, every command's its registry, every tRPC surface's its router, every HTTP route's its routes) to each card of that file, a module holding no part one card; a file on no card named on the composition card; a module's import no line draws listed in undrawnImports, its files on no card or only its tests, and never unjoined; each part's file a fact of its card", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const at = (place: string) => `backend/src/${place}`;
	const order = (file: string) => at(`modules/Order/${file}`);
	const billing = (file: string) => at(`modules/Billing/${file}`);
	const procedures = at("providers/procedures/trpc.ts");
	const db = at("providers/database/client.ts");
	const plain = { pages: [], tables: [], entities: [], surfaces: [] };
	const manifest: Manifest = {
		...base,
		clients: [],
		stores: [],
		modules: [
			{
				kind: "module",
				name: "Order",
				path: at("modules/Order"),
				layer: "modules",
				...plain,
				imports: ["Billing", "Database", "Procedures"],
				takes: {
					[order("commands/hello.ts")]: [procedures],
					[order("flows/triage.tools.ts")]: [db],
					[order("router.ts")]: [procedures],
					[order("rule.ts")]: [billing("rates.ts"), procedures],
					[order("services/add.ts")]: [db],
				},
				surfaces: [
					{
						kind: "surface",
						name: "order.add",
						module: "Order",
						binding: "trpc",
						file: order("router.ts"),
					},
					{
						kind: "surface",
						name: "order.list",
						module: "Order",
						binding: "trpc",
						file: order("router.ts"),
					},
					{
						kind: "surface",
						name: "GET /ping",
						module: "Order",
						binding: "http",
						file: order("routes.ts"),
					},
				],
				services: [
					{
						kind: "service",
						name: "add",
						module: "Order",
						file: order("services/add.ts"),
						services: [],
						gateways: [],
					},
				],
				flows: [
					{
						kind: "flow",
						name: "Order.triage",
						module: "Order",
						file: order("flows/triage.ts"),
					},
				],
				commands: [
					{
						kind: "command",
						name: "order.hello",
						module: "Order",
						file: order("commands/hello.ts"),
					},
					{
						kind: "command",
						name: "order.list",
						module: "Order",
						file: order("commands/list.ts"),
					},
				],
			},
			{
				kind: "module",
				name: "Procedures",
				path: at("providers/procedures"),
				layer: "providers",
				...plain,
				imports: [],
				takes: {},
			},
			{
				kind: "module",
				name: "Database",
				path: at("providers/database"),
				layer: "providers",
				...plain,
				imports: [],
				takes: {},
			},
			{
				kind: "module",
				name: "Billing",
				path: at("modules/Billing"),
				layer: "modules",
				...plain,
				imports: ["Order", "Procedures"],
				takes: { [billing("services/charge.ts")]: [order("services/add.ts")] },
				services: [
					{
						kind: "service",
						name: "charge",
						module: "Billing",
						file: billing("services/charge.ts"),
						services: [],
						gateways: [],
					},
				],
			},
			{
				kind: "module",
				name: "Runner",
				path: at("wiring/runner"),
				layer: "wiring",
				...plain,
				imports: ["Database", "Order"],
				takes: {
					[at("wiring/runner/main.ts")]: [
						order("auth.ts"),
						order("commands/index.ts"),
						order("routes.ts"),
						db,
					],
				},
			},
		],
	} as Manifest;
	const model = mapModel(manifest);
	expect(
		model.cards
			.filter((c) => ["flow", "surface", "command"].includes(c.kind))
			.map((c) => [c.id, c.facts.find((f) => f.name === "file")?.value])
			.sort(),
	).toEqual([
		["command:Order.order.hello", order("commands/hello.ts")],
		["command:Order.order.list", order("commands/list.ts")],
		["flow:Order.Order.triage", order("flows/triage.ts")],
		["surface:Order.GET /ping", order("routes.ts")],
		["surface:Order.order.add", order("router.ts")],
		["surface:Order.order.list", order("router.ts")],
	]);
	expect({
		imports: model.connectors
			.filter((c) => c.kind === "imports")
			.map((c) => c.id)
			.sort(),
		named: model.cards
			.filter((c) => MODULE_CARDS.has(c.kind))
			.map((c) => [
				c.name,
				c.facts
					.filter((f) => f.name.endsWith("on no card"))
					.map((f) => f.value),
			]),
		unjoined: model.unjoined,
		undrawnImports: model.undrawnImports,
	}).toEqual({
		imports: [
			"imports:command:Order.order.hello>provider:Procedures",
			"imports:flow:Order.Order.triage>provider:Database",
			"imports:service:Billing.charge>service:Order.add",
			"imports:service:Order.add>provider:Database",
			"imports:surface:Order.order.add>provider:Procedures",
			"imports:surface:Order.order.list>provider:Procedures",
			"imports:wiring:Runner>command:Order.order.hello",
			"imports:wiring:Runner>command:Order.order.list",
			"imports:wiring:Runner>provider:Database",
			"imports:wiring:Runner>surface:Order.GET /ping",
		],
		named: [
			["Procedures", [order("rule.ts"), "none"]],
			["Database", ["none", "none"]],
			["Runner", ["none", order("auth.ts")]],
		],
		unjoined: [],
		undrawnImports: [
			{
				from: "Order",
				to: "Billing",
				why: `on no card: ${billing("rates.ts")}, ${order("rule.ts")}`,
			},
			{
				from: "Billing",
				to: "Procedures",
				why: "only its tests import it",
			},
		],
	});
});

test("package imports: a service's library and a module's import of another package are imports connectors onto that package's own entry point, a part's before its module's, none within one package; a project using it, the one importer in a group of its own, Imported by, a project that installs a package of this project in its panel and never a caller, imports each entry point of a packed package and no other", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const mod = (
		name: string,
		imports: string[],
		services: ManifestModule["services"] = [],
	): ManifestModule => ({
		kind: "module",
		name,
		path: `pkgs/${name}/src`,
		layer: "modules",
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
		services,
		imports,
	});
	const entry = (name: string, module: string, packed: boolean) => ({
		kind: "entrypoint" as const,
		name,
		file: `pkgs/${module}/src/${name.split("/").at(-1)}.ts`,
		values: [],
		types: [],
		...(packed ? { packed: true as const } : {}),
	});
	const manifest: Manifest = {
		...base,
		clients: [],
		stores: [],
		modules: [
			mod("core", []),
			mod("lib", ["core", "own"]),
			mod("own", []),
			mod(
				"app",
				["core", "lib"],
				[
					{
						kind: "service",
						name: "run",
						module: "app",
						file: "pkgs/app/src/run.ts",
						services: [],
						gateways: [],
						libraries: ["@x/lib", "effect"],
					},
				],
			),
		],
		entryPoints: [
			entry("@x/app", "app", false),
			entry("@x/core", "core", true),
			entry("@x/core/extra", "core", true),
			entry("@x/lib", "lib", true),
			entry("@x/lib/own", "own", true),
		],
	};
	const model = mapModel(manifest);
	expect([
		model.connectors
			.filter((c) => c.kind === "imports")
			.map((c) => `${c.from} > ${c.to}`)
			.sort(compareText),
		model.cards
			.filter((c) => c.kind === "caller" || c.kind === "importer")
			.map((c) => [
				c.kind,
				c.label,
				c.facts.find((f) => f.name === "description")?.value,
				model.groups.find((g) => g.id === c.group)?.title,
			]),
		model.unjoined,
		ARRANGEMENTS.flatMap((arrangement) => {
			const layout = routeMap(model, placeMap(model, arrangement));
			return CONNECTORS.styles.flatMap(({ style }) =>
				found(layoutProblems(model, layout, style)),
			);
		}),
	]).toEqual([
		[
			"entry-point:app.@x/app > entry-point:core.@x/core",
			"entry-point:lib.@x/lib > entry-point:core.@x/core",
			"importer:project > entry-point:core.@x/core",
			"importer:project > entry-point:core.@x/core/extra",
			"importer:project > entry-point:lib.@x/lib",
			"importer:project > entry-point:own.@x/lib/own",
			"service:app.run > entry-point:lib.@x/lib",
		],
		[
			[
				"importer",
				"a project using it",
				"a project that installs a package of this project",
				"Imported by",
			],
		],
		[],
		[],
	]);
});

test("the gateways are grouped by the system each reaches, the system named once as its group's head, ordered by name without regard to case, a system of one gateway one column wide; one whose reaches is not read in a group of those; a card its gateway's name tagged by its module; what its file reads of the configuration a fact of its card, never a group", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const gateway = (name: string, reaches?: string, config?: string[]) => ({
		kind: "gateway" as const,
		name,
		module: "Order",
		file: `src/Order/${name}.ts`,
		sends: false,
		...(reaches === undefined ? {} : { reaches }),
		...(config === undefined ? {} : { config }),
	});
	const manifest: Manifest = {
		...base,
		config: [
			{ name: "KEY", secret: true, readBy: ["Order", "Rates"] },
			{ name: "URL", secret: false, readBy: ["Order"] },
		],
		modules: base.modules.map((m) =>
			m.name === "Order"
				? {
						...m,
						gateways: [
							{ ...gateway("commit", "git"), inHealth: true as const },
							gateway("embed", "a model API", ["KEY", "URL"]),
							{ ...gateway("head", "Postgres"), atStart: true as const },
							gateway("rates"),
							gateway("search", "a model API", ["KEY"]),
						],
					}
				: m,
		),
	};
	const model = mapModel(manifest);
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const gateways = model.cards.filter((c) => c.kind === "gateway");
	const bands = placeMap(model, "bands");
	const at = new Map(bands.cards.map((c) => [c.id, c.box.x]));
	expect([
		model.groups
			.filter((g) => g.kind === "system" || g.kind === "unnamed")
			.map((g) => {
				const own = gateways.filter((c) => c.group === g.id);
				return [
					g.title,
					new Set(own.map((c) => at.get(c.id))).size,
					...own.map((c) => c.name),
				];
			}),
		gateways.map((c) => [
			c.label,
			c.tag,
			groups.get(c.group ?? "")?.kind,
			c.facts.find((f) => f.name === "configuration")?.value,
		]),
		gateways
			.filter((c) => !c.unused)
			.map((c) => [c.name, c.facts.find((f) => f.name === "called")?.value]),
		bands.groups
			.filter((g) => groups.get(g.id)?.kind === "system")
			.map((g) => g.box.w < 2 * CW),
		ARRANGEMENTS.flatMap((arrangement) => {
			const layout = routeMap(model, placeMap(model, arrangement));
			return CONNECTORS.styles.flatMap(({ style }) =>
				found(layoutProblems(model, layout, style)),
			);
		}),
	]).toEqual([
		[
			["a model API", 2, "embed", "search"],
			["git", 1, "commit"],
			["Postgres", 1, "head"],
			["Reaches not named", 1, "rates"],
		],
		[
			["commit", "Order", "system", undefined],
			["embed", "Order", "system", "KEY (secret; also read by Rates), URL"],
			["head", "Order", "system", undefined],
			["rates", "Order", "unnamed", undefined],
			["search", "Order", "system", "KEY (secret; also read by Rates)"],
		],
		[
			["commit", "by the server's health"],
			["head", "at the server's start"],
		],
		[false, true, true],
		[],
	]);
});

test("a gateway that delivers says so on its card, the party it delivers to and who answers its retry, and a delivers through connector runs to it from each service sending to that party, whose card names it among its gateways, so it is reached; a send no delivery takes joins nothing and is listed unjoined", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const send = (name: string, party: string) => ({
		kind: "service" as const,
		name,
		module: "Order",
		file: `src/Order/services/${name}.ts`,
		services: [],
		gateways: [],
		steps: [{ kind: "deliver" as const, name: party, text: "stageMessage(…)" }],
	});
	const manifest: Manifest = {
		...base,
		modules: base.modules.map((m) =>
			m.name === "Order"
				? {
						...m,
						services: [
							...(m.services ?? []),
							send("smsSend", "Order.sms"),
							send("faxSend", "Order.fax"),
						],
						gateways: [
							{
								kind: "gateway" as const,
								name: "sms",
								module: "Order",
								file: "src/Order/gateways/sms.ts",
								sends: true,
								reaches: "an SMS API",
								delivery: { name: "Order.sms", retry: "role:admin" },
							},
						],
					}
				: m,
		),
	};
	const model = mapModel(manifest);
	const card = model.cards.find((c) => c.id === "gateway:Order.sms");
	expect([
		model.connectors
			.filter((c) => c.kind === "delivers")
			.map((c) => `${c.from} > ${c.to}`),
		card?.facts.filter(
			(f) => f.name === "delivers" || f.name.startsWith("retry"),
		),
		card?.unused,
		["smsSend", "faxSend"].map(
			(name) =>
				model.cards
					.find((c) => c.id === `service:Order.${name}`)
					?.facts.find((f) => f.name === "gateways")?.value,
		),
		model.unjoined.filter((u) => u.kind === "delivers"),
		ARRANGEMENTS.flatMap((arrangement) => {
			const layout = routeMap(model, placeMap(model, arrangement));
			return CONNECTORS.styles.flatMap(({ style }) =>
				found(layoutProblems(model, layout, style)),
			);
		}),
	]).toEqual([
		["service:Order.smsSend > gateway:Order.sms"],
		[
			{
				name: "delivers",
				value: "each message to outside:Order.sms/<destination>, in order",
			},
			{ name: "retry answered by", value: "role:admin" },
		],
		undefined,
		["Order.sms (delivers)", "none"],
		[
			{
				from: "service:Order.faxSend",
				kind: "delivers",
				name: "Order.fax",
				why: "no delivery of this name",
			},
		],
		[],
	]);
	expect(CONNECTOR_KINDS.delivers).toEqual({
		title: "delivers through",
		by: "delivers for",
		from: ["service", "flow"],
		to: ["gateway"],
		selection: "to a gateway",
	});
});

test("a gateway that receives says so on its card with the scheme its calls are signed by, and its webhook's route is called in from it, never from anyone over HTTP, the route's card naming the proof as its gate and who may call, so the gateway is reached; a route naming no gateway joins nothing and is listed unjoined", () => {
	const base = manifestOf("../../mapper/src/fixtures/manifests/services.json");
	const route = (name: string, receives: string) => ({
		kind: "surface" as const,
		name,
		module: "Order",
		binding: "http" as const,
		access: "anyone" as const,
		receives,
	});
	const manifest: Manifest = {
		...base,
		modules: base.modules.map((m) =>
			m.name === "Order"
				? {
						...m,
						surfaces: [
							...m.surfaces,
							route("POST /order/payments", "Order.payments"),
							route("POST /order/refunds", "Order.refunds"),
						],
						gateways: [
							{
								kind: "gateway" as const,
								name: "payments",
								module: "Order",
								file: "src/Order/gateways/payments.ts",
								sends: true,
								reaches: "a payments API",
								webhook: { name: "Order.payments", scheme: "stripe" },
							},
						],
					}
				: m,
		),
	};
	const model = mapModel(manifest);
	const card = model.cards.find((c) => c.id === "gateway:Order.payments");
	const into = (to: string) =>
		model.connectors
			.filter((c) => c.kind === "calls-in" && c.to === to)
			.map((c) => c.from);
	expect([
		into("surface:Order.POST /order/payments"),
		into("surface:Order.POST /order/refunds"),
		card?.facts.filter(
			(f) => f.name === "receives" || f.name === "signing scheme",
		),
		card?.unused,
		model.cards
			.find((c) => c.id === "surface:Order.POST /order/payments")
			?.facts.filter((f) =>
				["gate", "who may call", "proven by"].includes(f.name),
			)
			.map((f) => f.value),
		model.unjoined.filter((u) => u.kind === "calls-in"),
		ARRANGEMENTS.flatMap((arrangement) => {
			const layout = routeMap(model, placeMap(model, arrangement));
			return CONNECTORS.styles.flatMap(({ style }) =>
				found(layoutProblems(model, layout, style)),
			);
		}),
	]).toEqual([
		["gateway:Order.payments"],
		[],
		[
			{
				name: "receives",
				value:
					"each call its webhook proves, as a message from outside:Order.payments/<source>",
			},
			{ name: "signing scheme", value: "Stripe" },
		],
		undefined,
		[
			"a signature, not a session",
			"whoever signs",
			"the webhook of Order.payments, as Stripe signs",
		],
		[
			{
				from: "surface:Order.POST /order/refunds",
				kind: "calls-in",
				name: "Order.refunds",
				why: "no gateway of this name",
			},
		],
		[],
	]);
	expect(CONNECTOR_KINDS["calls-in"].from).toContain("gateway");
});

for (const file of Object.keys(FIXTURES).sort())
	test(`${file}: its map laid out in bands and in rings, the same twice; each card placed once, inside its group, its lane and its depth's band or ring, every depth drawn, none over another, no title over a card or another title, the lanes apart, every connector routed from an edge of its first card to an edge of its last, and in every style but flowing crossing no card and no title`, () => {
		const model = mapModel(manifestOf(file));
		for (const arrangement of ARRANGEMENTS) {
			const layout = routeMap(model, placeMap(model, arrangement));
			expect(
				layout.depths.map((d) => d.depth),
				arrangement,
			).toEqual([...DEPTHS]);
			expect(
				JSON.stringify(routeMap(model, placeMap(model, arrangement))),
				arrangement,
			).toBe(JSON.stringify(layout));
			for (const { style } of CONNECTORS.styles)
				expect(
					found(layoutProblems(model, layout, style)),
					`${arrangement} ${style}`,
				).toEqual([]);
		}
	});

test("the cards of one depth are laid out in CARD_KINDS' order, then by label: flows, services, ports, templates, the server's composition; entities, tables, read models", () => {
	const order: readonly string[] = Object.keys(CARD_KINDS);
	const at = (depth: Depth) =>
		order.filter(
			(k) => (CARD_KINDS[k as CardKind] as { depth?: Depth }).depth === depth,
		);
	expect([at("services"), at("storage")]).toEqual([
		[
			"flow",
			"service",
			"port",
			"template",
			"composition",
			"provider",
			"wiring",
		],
		["entity", "table", "read-model"],
	]);
	for (const file of Object.keys(FIXTURES).sort()) {
		const model = mapModel(manifestOf(file));
		const box = new Map(
			placeMap(model, "bands").cards.map((c) => [c.id, c.box]),
		);
		for (const lane of model.lanes)
			for (const depth of DEPTHS) {
				const loose = model.cards.filter(
					(c) =>
						c.group === undefined &&
						c.depth === depth &&
						laneId(c.module ?? "") === lane.id,
				);
				const drawn = [...loose].sort((p, q) => {
					const a = box.get(p.id) as Box;
					const b = box.get(q.id) as Box;
					return a.x - b.x || a.y - b.y;
				});
				const ordered = [...loose].sort(
					(p, q) =>
						order.indexOf(p.kind) - order.indexOf(q.kind) ||
						compareText(p.label, q.label),
				);
				expect(
					drawn.map((c) => c.id),
					`${file} ${lane.id} ${depth}`,
				).toEqual(ordered.map((c) => c.id));
			}
	}
});

test("an access group of 72 cards, deeper than a ring's usual thickness, is laid out in rings, its ring made thicker, and nothing found", () => {
	const model = mapModel(
		manifestOf("../../mapper/src/fixtures/manifests/services.json"),
	);
	const card = model.cards.find(
		(c) => c.group === "access:Order.trpc/signed-in",
	);
	if (card === undefined) throw new Error("the fixture holds no such card");
	const deep = {
		...model,
		cards: [
			...model.cards,
			...Array.from({ length: 60 }, (_, i) => ({
				...card,
				id: `${card.id}${i}`,
				label: `${card.label}${i}`,
			})),
		],
	};
	const layout = routeMap(deep, placeMap(deep, "rings"));
	expect(found(layoutProblems(deep, layout, "rounded"))).toEqual([]);
});

test("a corner in a narrow way is rounded by no more than what stands inside its turn leaves room for", () => {
	const model = mapModel(
		manifestOf("../../mapper/src/fixtures/manifests/services.json"),
	);
	for (const arrangement of ARRANGEMENTS) {
		const placement = placeMap(model, arrangement);
		const [a, b] = placement.cards as [Placed, Placed];
		const [title] = placement.titles as [Title];
		const joined = {
			...model,
			cards: model.cards.filter(({ id }) => id === a.id || id === b.id),
			connectors: [{ ...model.connectors[0], id: "c", from: a.id, to: b.id }],
		} as typeof model;
		const crossed = (layout: MapLayout) =>
			layoutProblems(joined, layout, "curved").found.crossings;
		let wide = 0;
		for (let k = 0; k < 90; k++) {
			const gap = 10 + (k % 15);
			const at = 200 - Math.floor(k / 15);
			const inside = { x: at, y: at, w: 300, h: 300 };
			const layout = routeMap(joined, {
				...placement,
				bounds: { x: 0, y: 0, w: 700, h: 700 },
				cards: [
					{ ...a, box: { ...a.box, x: 200 - gap / 2 - a.box.w / 2, y: 560 } },
					{ ...b, box: { ...b.box, x: 540, y: 200 - gap / 2 - b.box.h / 2 } },
				],
				titles: [
					inside,
					{ x: 440, y: 440, w: 400, h: 400 },
					{ x: -40, y: 200 - gap, w: 240 - gap, h: 340 },
					{ x: -40, y: -40, w: 560, h: 240 - gap },
				].map((box) => ({ ...title, box })),
			});
			expect(crossed(layout), `${arrangement} ${gap} ${at}`).toEqual([]);
			const unbounded = layout.routes.map((r) => ({
				...r,
				rooms: r.rooms.map(() => Number.POSITIVE_INFINITY),
			}));
			wide += crossed({ ...layout, routes: unbounded }).length;
		}
		expect(wide, arrangement).toBeGreaterThan(0);
	}
});

test("what layoutProblems is there to find, it finds: a card moved onto another, a title moved onto another, a route through a third card, an end moved off its card, a route dropped; the flowing style crossing what it likes", () => {
	const model = mapModel(
		manifestOf("../../mapper/src/fixtures/manifests/services.json"),
	);
	const layout = routeMap(model, placeMap(model, "bands"));
	const [a, b] = layout.cards as [Placed, Placed];
	const [through, moved, dropped] = layout.routes as [Route, Route, Route];
	const third = layout.cards.find(
		(c) => ![a.id, b.id, through.from, through.to].includes(c.id),
	) as Placed;
	const start = (r: Route) => r.points[0] as Point;
	const end = (r: Route) => r.points[r.points.length - 1] as Point;
	const [first, second] = layout.titles as [Title, Title];
	const broken: MapLayout = {
		...layout,
		cards: layout.cards.map((c) => (c.id === b.id ? { ...c, box: a.box } : c)),
		titles: layout.titles.map((t) =>
			t === second ? { ...t, box: first.box } : t,
		),
		routes: layout.routes.flatMap((r) =>
			r === dropped
				? []
				: r === through
					? [
							{
								...r,
								points: [
									start(r),
									[
										third.box.x + third.box.w / 2,
										third.box.y + third.box.h / 2,
									],
									end(r),
								],
								rooms: [0],
							},
						]
					: r === moved
						? [
								{
									...r,
									points: [
										[start(r)[0] - 2, start(r)[1] - 2],
										...r.points.slice(1),
									],
								},
							]
						: [r],
		),
	};
	const square = layoutProblems(model, broken, "square").found;
	expect(square.overlapping).toContain(`${a.id} & ${b.id}`);
	expect(square.titlesOverTitles).toEqual([
		`${first.kind} ${first.of} & ${second.kind} ${second.of}`,
	]);
	expect(square.crossings).toContain(`${through.id} × ${third.id}`);
	expect(square.endsOff).toContain(moved.id);
	expect(square.unrouted).toEqual([dropped.id]);
	expect(layoutProblems(model, broken, "flowing").found.crossings).toEqual([]);
});

test("each connector style draws a route as its row says: square its corners sharp, rounded and curved each corner turned at the style's radius, half the shorter leg or the room it has, flowing one curve from end to end", () => {
	const route: Route = {
		id: "c",
		from: "a",
		to: "b",
		points: [
			[0, 0],
			[100, 0],
			[100, 20],
			[300, 20],
		],
		rooms: [100, 100],
	};
	expect(connectorPath({ ...route, rooms: [4, 7] }, "curved").segments).toEqual(
		[
			{ kind: "line", to: [96, 0] },
			{ kind: "quad", control: [100, 0], to: [100, 4] },
			{ kind: "line", to: [100, 13] },
			{ kind: "quad", control: [100, 20], to: [107, 20] },
			{ kind: "line", to: [300, 20] },
		],
	);
	expect(
		CONNECTORS.styles.map(({ style }) => [style, connectorPath(route, style)]),
	).toEqual([
		[
			"square",
			{
				from: [0, 0],
				segments: [
					{ kind: "line", to: [100, 0] },
					{ kind: "line", to: [100, 20] },
					{ kind: "line", to: [300, 20] },
				],
			},
		],
		[
			"rounded",
			{
				from: [0, 0],
				segments: [
					{ kind: "line", to: [95, 0] },
					{ kind: "quad", control: [100, 0], to: [100, 5] },
					{ kind: "line", to: [100, 15] },
					{ kind: "quad", control: [100, 20], to: [105, 20] },
					{ kind: "line", to: [300, 20] },
				],
			},
		],
		[
			"curved",
			{
				from: [0, 0],
				segments: [
					{ kind: "line", to: [90, 0] },
					{ kind: "quad", control: [100, 0], to: [100, 10] },
					{ kind: "line", to: [100, 10] },
					{ kind: "quad", control: [100, 20], to: [110, 20] },
					{ kind: "line", to: [300, 20] },
				],
			},
		],
		[
			"flowing",
			{
				from: [0, 0],
				segments: [
					{
						kind: "cubic",
						controls: [
							[150, 0],
							[150, 20],
						],
						to: [300, 20],
					},
				],
			},
		],
	]);
});

test("each deviation check reports is the model's in its order and its words, placed on the card it names, else the one card whose file it is, else its module's lane or card or its client's group where a card is drawn in it, else nowhere, said why", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const order = "backend/src/modules/Order";
	const deviations: Deviation[] = [
		{ kind: "unmanaged-file", file: "scripts/release.mjs" },
		{
			kind: "table-unowned",
			table: "totals",
			file: "backend/prisma/schema.prisma",
		},
		{
			kind: "service-unoffered",
			name: "leaky",
			file: `${order}/services/leaky.ts`,
		},
		{
			kind: "surface-not-found",
			name: "order.get",
			file: `${order}/surfaces.ts`,
		},
		{
			kind: "wait-unlisted",
			flow: "Order.fulfil",
			wait: "x",
			file: `${order}/flows.ts`,
		},
		{
			kind: "offer-unknown",
			name: "Order.fulfil",
			service: "Order.gone",
			file: `${order}/flows.ts`,
		},
		{
			kind: "rule-unmatched",
			name: "Order.fulfil",
			tool: "Order.gone",
			admits: "role:admin",
			file: `${order}/flows.ts`,
		},
		{
			kind: "purpose-missing",
			module: "Csp",
			layer: "providers",
			file: "backend/src/providers/csp/module.ts",
			blank: false,
		},
		{
			kind: "outside-the-form",
			file: `${order}/rule.ts`,
			form: "rule",
			text: "t",
		},
		{
			kind: "outside-the-form",
			file: "client/src/main.tsx",
			form: "render",
			text: "t",
		},
		{ kind: "table-not-found", name: "gone", file: "backend/psytogen.ts" },
	];
	const model = mapModel(manifest, {
		coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
		report: { deviations } as unknown as CheckOutput["report"],
	});
	expect(model.deviations.map((d) => d.line)).toEqual(
		deviations.map(describeDeviation),
	);
	expect(model.deviations.map((d) => d.at)).toEqual([
		{ kind: "none", why: "a file no module or client covers" },
		{ kind: "card", id: "table:Order.totals" },
		{ kind: "card", id: "service:Order.leaky" },
		{ kind: "card", id: "surface:Order.order.get" },
		{ kind: "card", id: "flow:Order.Order.fulfil" },
		{ kind: "card", id: "flow:Order.Order.fulfil" },
		{ kind: "card", id: "flow:Order.Order.fulfil" },
		{ kind: "card", id: "provider:Csp" },
		{ kind: "lane", id: "lane:Order" },
		{ kind: "group", id: "client:web" },
		{ kind: "none", why: "the project's declaration, which no card draws" },
	]);
	const pageless = mapModel(
		{
			...manifest,
			clients: manifest.clients.map((c) => ({ ...c, pages: [] })),
		},
		{
			coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
			report: { deviations } as unknown as CheckOutput["report"],
		},
	);
	expect(pageless.deviations[9]?.at).toEqual({
		kind: "none",
		why: "no card of its module or client is drawn",
	});
	expect(mapModel(manifest).deviations).toEqual([]);
});

test("the store holds its tables' cards; a table its columns; a relation its cardinality and, held by a column, beside a key's; each page its status, declared where its client's code was not read, a page read and not declared a card in its client's group, its undeclared-page deviation placed on it; `t`'s store lights every table and every relation, a table one relation out", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const user = manifest.stores[0]?.tables.find((t) => t.name === "user");
	if (user === undefined) throw new Error("no user table");
	user.columns = [
		{ name: "id", type: "String" },
		{ name: "image", type: "String", optional: true },
	];
	user.marks = {
		id: { mark: "person" },
		image: { mark: "personal", whose: { named: "id" } },
	};
	user.relations = [
		...user.relations,
		{ to: "user", cardinality: "1-n", held: "column" },
	];
	const at = (name: string, path: string) => ({
		kind: "page" as const,
		client: "client",
		name,
		path,
		reads: [],
		tools: [],
		resolved: { expression: `pagePath("${name}")`, helper: "client/paths.ts" },
	});
	const deviation: Deviation = {
		kind: "undeclared-page",
		page: "receipt",
		file: "backend/src/providers/pages/pages.ts",
	};
	const checked = (clients?: string[]) =>
		mapModel(manifest, {
			coverage: {
				managed: 0,
				total: 0,
				optedOut: 0,
				modules: [],
				clients: [],
			},
			report: { deviations: [deviation] } as unknown as CheckOutput["report"],
			reading: {
				pages: [at("/", "/"), at("receipt", "/order/:id/receipt")],
				...(clients === undefined ? {} : { clients }),
			} as unknown as CheckOutput["reading"],
		});
	const model = checked(["client"]);
	const tables = model.cards.filter((c) => c.kind === "table").map((c) => c.id);
	expect(model.stores).toEqual([
		{ id: "store:db", name: "db", engine: "postgres", tables },
	]);
	expect(model.cards.find((c) => c.name === "user")?.columns).toEqual([
		{ name: "id", value: "String", whose: "names the person" },
		{ name: "image", value: "String?", whose: "personal, of the person in id" },
	]);
	const relations = model.connectors.filter((c) => c.kind === "relation");
	expect(
		relations
			.filter((r) => r.from === "table:Agent.agents")
			.map((r) => [r.to, r.cardinality, r.held]),
	).toEqual([
		["table:Agent.agent_tools", "1-n", undefined],
		["table:Agent.agent_delegates", "1-n", undefined],
		["table:Agent.agent_delegates", "1-n", "column"],
	]);
	const pages = model.cards.filter((c) => c.kind === "page");
	expect(pages.map((p) => [p.label, p.status, p.tag])).toEqual([
		["/", "declared and sighted", "signed-in"],
		["/sign-in", "declared, not sighted", "anyone"],
		["/chat/:id", "declared, not sighted", "signed-in"],
		["/talk/:id", "declared, not sighted", "signed-in"],
		["/order/:id/receipt", "sighted, not declared", "sighted"],
	]);
	expect(
		checked()
			.cards.filter((c) => c.kind === "page")
			.map((p) => p.status),
	).toEqual([
		"declared and sighted",
		"declared",
		"declared",
		"declared",
		"sighted, not declared",
	]);
	expect(pages.at(-1)?.group).toBe("client:web");
	expect(pages.at(-1)?.facts.find((f) => f.name === "directory")?.value).toBe(
		"client",
	);
	expect(
		pages.at(-1)?.facts.find((f) => f.name === "resolved from")?.value,
	).toBe('pagePath("receipt") in client/paths.ts');
	expect(model.deviations.map((d) => d.at)).toEqual([
		{ kind: "card", id: pages.at(-1)?.id },
	]);
	const all = litBy(model, "store:db");
	expect([...all.cards]).toEqual(tables);
	expect([...all.connectors].sort()).toEqual(relations.map((r) => r.id).sort());
	expect(relations.length).toBe(8);
	expect(
		relations
			.filter((r) => r.from === r.to)
			.map((r) => [r.from, r.cardinality, r.held]),
	).toEqual([["table:Auth.user", "1-n", "column"]]);
	for (const arrangement of ARRANGEMENTS) {
		const layout = routeMap(model, placeMap(model, arrangement));
		const route = (id: string) => layout.routes.find((r) => r.id === id);
		const pair = [
			"relation:table:Agent.agents>table:Agent.agent_delegates",
			"relation:table:Agent.agents>table:Agent.agent_delegates by column",
		].map((id) => JSON.stringify(route(id)?.points.slice(1, -1)));
		expect([arrangement, pair[0] === pair[1]]).toEqual([arrangement, false]);
		const box = layout.cards.find((c) => c.id === "table:Auth.user")?.box;
		const loop = route("relation:table:Auth.user>table:Auth.user by column");
		const ends = [loop?.points[0], loop?.points.at(-1)];
		expect([arrangement, loop?.points.length]).toEqual([arrangement, 4]);
		for (const end of ends) {
			expect([arrangement, end?.[0]]).toEqual([
				arrangement,
				box === undefined ? undefined : box.x + box.w,
			]);
			expect(end?.[1]).toBeGreaterThan(box?.y ?? Number.NaN);
			expect(end?.[1]).toBeLessThan((box?.y ?? 0) + (box?.h ?? 0));
		}
		expect((loop?.points[1]?.[0] ?? 0) - (ends[0]?.[0] ?? 0)).toBeGreaterThan(
			20,
		);
		expect((ends[1]?.[1] ?? 0) - (ends[0]?.[1] ?? 0)).toBeGreaterThan(9);
		for (const { style } of CONNECTORS.styles) {
			expect(
				found(layoutProblems(model, layout, style)),
				`${arrangement} ${style}`,
			).toEqual([]);
			const reach = Math.max(
				...connectorPath(loop as Route, style).segments.flatMap((s) =>
					[
						s.to,
						...(s.kind === "quad"
							? [s.control]
							: s.kind === "cubic"
								? s.controls
								: []),
					].map(([x]) => x),
				),
			);
			expect([style, reach > (ends[0]?.[0] ?? 0) + 15]).toEqual([style, true]);
		}
	}
	expect(
		[...litBy(model, "table:Auth.user").cards]
			.filter((id) => id.startsWith("table:"))
			.sort(),
	).toEqual(["table:Agent.agents", "table:Auth.account", "table:Auth.session"]);
});

test("an agent's tool's card says who may answer a request for it on each agent type offering it, and an agent type's card the most people its request notifies, on its request wait", () => {
	const { cards } = mapModel(
		manifestOf("../../mapper/src/fixtures/manifests/services.json"),
	);
	const fact = (id: string, name: string) =>
		cards.find((c) => c.id === id)?.facts.find((f) => f.name === name)?.value;
	expect(fact("agent-tool:Order.Order.lookup", "who may answer")).toBe(
		"the person it acts for or role:admin (Order.triage)",
	);
	expect(fact("agent-tool:Order.access", "who may answer")).toBeUndefined();
	expect(fact("flow:Order.Order.triage", "waits")).toContain(
		"request (flow; notifies whom its agent names, at most 50)",
	);
});

test("an agent type's card says what it remembers: recall's days and today's last messages of its other conversations, or the conversation in hand alone, and the trail's calls or off; none where it has no memory", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const remembering = (memory?: Flow["memory"]) =>
		mapModel({
			...manifest,
			modules: manifest.modules.map((module) => ({
				...module,
				flows: (module.flows ?? []).map((flow) =>
					flow.name === "Order.triage" && memory !== undefined
						? { ...flow, memory }
						: flow,
				),
			})),
		})
			.cards.find((c) => c.id === "flow:Order.Order.triage")
			?.facts.find((f) => f.name === "memory")?.value;
	expect(remembering()).toBeUndefined();
	expect(remembering({ recall: 3, earlier: 12, trail: 20, notes: false })).toBe(
		"recall 3 days and today's last 12 messages of other conversations · trail 20 calls · notes off · by words",
	);
	expect(
		remembering({
			recall: 3,
			earlier: 12,
			trail: 20,
			notes: false,
			meaning: true,
		}),
	).toBe(
		"recall 3 days and today's last 12 messages of other conversations · trail 20 calls · notes off · by meaning",
	);
	expect(
		remembering({ recall: false, earlier: 12, trail: 20, notes: false }),
	).toBe(
		"recall off: the conversation in hand alone · trail 20 calls of that conversation · notes off",
	);
	expect(
		remembering({ recall: false, earlier: 12, trail: false, notes: false }),
	).toBe("recall off: the conversation in hand alone · trail off · notes off");
	expect(remembering({ recall: 1, earlier: 1, trail: false, notes: 10 })).toBe(
		"recall 1 day and today's last 1 message of other conversations · trail off · notes 10 a turn · by words",
	);
});

test("a marked field of a fact says whose it is beside its type, one inside it after its path; an entity's and a flow's card list every one they hold", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const module = manifest.modules.find((m) => m.entities.length > 0);
	const [entity] = module?.entities ?? [];
	if (module === undefined || entity === undefined)
		throw new Error("no entity");
	const theirs = { mark: "personal", whose: { named: "by" } } as const;
	entity.facts = [
		{
			name: "Made",
			fields: [
				{ name: "by", type: "Schema.String" },
				{ name: "line", type: "Line" },
				{ name: "lines", type: "Lines" },
			],
			marks: { by: { mark: "person" }, "lines[].text": theirs },
		},
	];
	module.flows = [
		{
			kind: "flow",
			name: "O.a",
			module: module.name,
			marks: { text: { mark: "personal", whose: { of: "starter" } } },
			waits: {
				told: {
					answer: "starter",
					marks: { "*": { mark: "personal", whose: { of: "sender" } } },
				},
			},
		},
	];
	const { cards } = mapModel(manifest);
	const card = (kind: CardKind, name: string) =>
		cards.find((c) => c.kind === kind && c.name === name);
	const listed = (kind: CardKind, name: string) =>
		card(kind, name)?.facts.find((f) => f.name === PERSONAL)?.value;
	expect(card("entity", entity.name)?.entityFacts?.[0]?.fields).toEqual([
		{ name: "by", value: "Schema.String", whose: "names the person" },
		{ name: "line", value: "Line" },
		{
			name: "lines",
			value: "Lines",
			whose: "[].text personal, of the person in by",
		},
	]);
	expect(listed("entity", entity.name)).toBe(
		"Made.by names the person; Made.lines[].text personal, of the person in by",
	);
	expect(listed("flow", "O.a")).toBe(
		"input text personal, of the starter; told whole personal, of the sender",
	);
});

test("a table an entry of the list of what is held of a person takes the rows of says which on its panel; any other says nothing of it", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const [held, other] = manifest.stores[0]?.tables ?? [];
	if (held === undefined || other === undefined) throw new Error("no tables");
	held.heldBy = "notes";
	const { cards } = mapModel(manifest);
	const says = (name: string) =>
		cards
			.find((c) => c.kind === "table" && c.name === name)
			?.facts.find((f) => f.name === "held by")?.value;
	expect([held.name, other.name].map(says)).toEqual([
		"notes, an entry of holdings",
		undefined,
	]);
});

test("a table, a flow, an entity and the gateway erasing an entry each say on their panel how long what they hold is kept; a table no entry holds, and a part not listed, say nothing", () => {
	const manifest = manifestOf(
		"../../mapper/src/fixtures/manifests/services.json",
	);
	const tables = manifest.stores[0]?.tables ?? [];
	const module = manifest.modules.find((m) => m.name === "Order");
	const entity = manifest.modules.flatMap((m) => m.entities)[0];
	if (!tables[0] || !tables[1] || !module || !entity)
		throw new Error("no parts");
	const flow = {
		kind: "flow" as const,
		name: "Order.kept",
		module: module.name,
	};
	const agentType = {
		kind: "flow" as const,
		name: "Order.helper",
		module: module.name,
		steps: [{ kind: "ask" as const, name: AGENT_TYPE_ASK }],
		memory: { recall: 3, earlier: 12, trail: 20, notes: 5 } as const,
	};
	module.flows = [flow, agentType];
	const gateway = {
		kind: "gateway" as const,
		name: "drop",
		module: module.name,
		file: "drop.ts",
		reaches: "a store",
	};
	module.gateways = [gateway];
	tables[0].heldBy = "notes";
	const kept = {
		notes: "30 days after their last active day",
		files: "until its person is erased",
		[flow.name]: "1 days after their last active day",
		[entity.name]: "2 days after their last active day",
		[agentType.name]: "3 days after their last active day",
		Memory: "4 days after their last active day, never an always-on agent's",
	};
	manifest.retentions = Object.entries(kept).map(([name, words]) => ({
		name,
		kept: words,
		...(name === "files" && { gateway: `${module.name}.${gateway.name}` }),
	}));
	const { cards } = mapModel(manifest);
	const says = (kind: string, name: string) =>
		cards
			.find((c) => c.kind === kind && c.name === name)
			?.facts.find((f) => f.name === "personal data kept")?.value;
	expect(says("table", tables[0].name)).toBe(kept.notes);
	expect(says("table", tables[1].name)).toBeUndefined();
	expect(says("gateway", gateway.name)).toBe(kept.files);
	expect(says("flow", flow.name)).toBe(kept[flow.name]);
	expect(says("flow", agentType.name)).toBe(
		"a person's own conversations, never an always-on agent's: 3 days after their last active day; what its agents remember of them: 4 days after their last active day, never an always-on agent's",
	);
	expect(says("entity", entity.name)).toBe(kept[entity.name]);
	expect(
		cards
			.filter((c) => c.facts.some((f) => f.name === "personal data kept"))
			.map((c) => c.kind)
			.sort(),
	).toEqual(["entity", "flow", "flow", "gateway", "table"]);
});
