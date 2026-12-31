import { expect, test } from "vitest";
import {
	type CardKind,
	CONNECTOR_KINDS,
	type ConnectorKind,
	type MapModel,
	SELECTION_FOLLOWS,
} from "./kinds.js";
import { drawnOnSelection, holdersOf, litBy } from "./lit.js";

const modelOf = (lines: readonly string[]): MapModel => {
	const connectors = lines.map((line) => {
		const [from = "", kind = "", to = ""] = line.split(" ");
		return {
			id: `${kind}:${from}>${to}`,
			kind: kind as ConnectorKind,
			from,
			to,
		};
	});
	const ids = new Set(connectors.flatMap((c) => [c.from, c.to]));
	return {
		project: { key: "p", path: ".", layers: [], facts: [] },
		lanes: [],
		groups: [],
		cards: [...ids].map((id) => ({
			id,
			kind: id.split(":")[0] as CardKind,
			name: id,
			label: id,
			facts: [],
		})),
		connectors,
		unplaced: [],
		unjoined: [],
		undrawnImports: [],
		deviations: [],
		stores: [],
	};
};

const lit = (model: MapModel, id: string) => [...litBy(model, id).cards].sort();

test("each connector kind is followed one way of the selection's: the lines code runs along on, a read on to its table alone, what an entity feeds only past a write, an import or export one step, a relation only from a selected table, a reach of an outside system to its gateway and never through it", () => {
	expect(
		Object.fromEntries(
			Object.keys(SELECTION_FOLLOWS).map((way) => [
				way,
				Object.entries(CONNECTOR_KINDS)
					.filter(([, k]) => k.selection === way)
					.map(([kind]) => kind),
			]),
		),
	).toEqual({
		runs: [
			"calls-in",
			"offers",
			"offers-tool",
			"calls",
			"write",
			"rw",
			"stored",
			"streams",
		],
		reads: ["read"],
		feeds: ["kept", "starts", "messages"],
		"one step": ["imports"],
		"from a table": ["relation"],
		"to a gateway": ["gateway", "delivers"],
	});
});

test("a gateway joins what reaches it and what calls in from it by name alone: a service reaching or delivering through it lights it and nothing calling in from it, a webhook's route lights it and nothing reaching it, and the gateway selected lights both sides", () => {
	const model = modelOf([
		"surface:send offers service:send",
		"service:send delivers gateway:sms",
		"service:rates gateway gateway:sms",
		"gateway:sms calls-in surface:hook",
		"surface:hook offers service:receive",
		"service:receive write entity:Message",
	]);
	expect([
		lit(model, "service:send"),
		lit(model, "service:rates"),
		lit(model, "surface:hook"),
		lit(model, "gateway:sms"),
	]).toEqual([
		["gateway:sms", "surface:send"],
		["gateway:sms"],
		["entity:Message", "gateway:sms", "service:receive"],
		[
			"entity:Message",
			"service:rates",
			"service:receive",
			"service:send",
			"surface:hook",
			"surface:send",
		],
	]);
});

test("a command lights its shell, its service, what the service reaches and the entry points the service imports, none of what they import; a card of the server's composition or an entry point lights what it imports and what imports it one step; a service calling a service lit both ways", () => {
	const model = modelOf([
		"caller:shell calls-in command:new",
		"caller:shell calls-in command:check",
		"command:new offers service:new",
		"command:check offers service:check",
		"service:new gateway gateway:projectProblem",
		"service:new gateway gateway:projectWritten",
		"service:new imports entry-point:generator",
		"service:new imports entry-point:mapper",
		"service:check imports entry-point:mapper",
		"service:check calls service:report",
		"service:report imports entry-point:view",
		"entry-point:generator imports entry-point:flow",
		"composition:Database imports composition:Env",
		"composition:Worker imports composition:Database",
		"importer:project imports entry-point:generator",
	]);
	expect(lit(model, "command:new")).toEqual([
		"caller:shell",
		"entry-point:generator",
		"entry-point:mapper",
		"gateway:projectProblem",
		"gateway:projectWritten",
		"service:new",
	]);
	expect([...litBy(model, "command:new").connectors].sort()).toEqual(
		[
			"calls-in:caller:shell>command:new",
			"offers:command:new>service:new",
			"gateway:service:new>gateway:projectProblem",
			"gateway:service:new>gateway:projectWritten",
			"imports:service:new>entry-point:generator",
			"imports:service:new>entry-point:mapper",
		].sort(),
	);
	expect([
		lit(model, "gateway:projectWritten"),
		lit(model, "composition:Database"),
		lit(model, "entry-point:generator"),
		lit(model, "importer:project"),
		lit(model, "service:check"),
		lit(model, "service:report"),
	]).toEqual([
		["caller:shell", "command:new", "service:new"],
		["composition:Env", "composition:Worker"],
		["entry-point:flow", "importer:project", "service:new"],
		["entry-point:generator"],
		[
			"caller:shell",
			"command:check",
			"entry-point:mapper",
			"entry-point:view",
			"service:report",
		],
		["caller:shell", "command:check", "entry-point:view", "service:check"],
	]);
});

test("an imports line is drawn and followed from a selected end alone, but one from an entry point, the importer or a service to an entry point: a surface lights what it takes and nothing its service takes; the service selected lights what it takes and the other modules' parts importing it; a composition card what takes it and what it takes", () => {
	const model = modelOf([
		"service:charge imports service:get",
		"command:hello imports entry-point:mapper",
		"surface:get offers service:get",
		"surface:get imports composition:Procedures",
		"service:get imports composition:Database",
		"service:get read repository:load",
		"repository:load imports composition:Procedures",
		"composition:Database imports composition:Env",
		"composition:Worker imports composition:Database",
		"service:get imports entry-point:mapper",
	]);
	expect([
		lit(model, "surface:get"),
		lit(model, "service:get"),
		lit(model, "composition:Database"),
		[...drawnOnSelection(model)].sort(),
	]).toEqual([
		[
			"composition:Procedures",
			"entry-point:mapper",
			"repository:load",
			"service:get",
		],
		[
			"composition:Database",
			"entry-point:mapper",
			"repository:load",
			"service:charge",
			"surface:get",
		],
		["composition:Env", "composition:Worker", "service:get"],
		[
			"imports:command:hello>entry-point:mapper",
			"imports:composition:Database>composition:Env",
			"imports:composition:Worker>composition:Database",
			"imports:repository:load>composition:Procedures",
			"imports:service:charge>service:get",
			"imports:service:get>composition:Database",
			"imports:surface:get>composition:Procedures",
		],
	]);
});

test("an outside system selected lights each of its gateways and what each lights, and no other system's", () => {
	const base = modelOf([
		"service:send delivers gateway:sms",
		"service:rates gateway gateway:sms",
		"gateway:sms calls-in surface:hook",
		"surface:hook offers service:receive",
		"surface:quote offers service:quote",
		"service:quote gateway gateway:rates",
		"service:mail gateway gateway:mail",
	]);
	const model: MapModel = {
		...base,
		groups: [
			{ id: "system:SMS", kind: "system", title: "an SMS API", facts: [] },
			{ id: "system:Mail", kind: "system", title: "a mail API", facts: [] },
		],
		cards: base.cards.map((c) =>
			c.kind !== "gateway"
				? c
				: {
						...c,
						group: c.id === "gateway:mail" ? "system:Mail" : "system:SMS",
					},
		),
	};
	expect(lit(model, "system:SMS")).toEqual([
		"gateway:rates",
		"gateway:sms",
		"service:quote",
		"service:rates",
		"service:receive",
		"service:send",
		"surface:hook",
		"surface:quote",
	]);
});

test("through an entity a read stops at its table and a write goes on to the flows it starts and the read models it keeps; up from those, only the entity's writers; a relation followed one step from a selected table alone", () => {
	const model = modelOf([
		"service:get read repository:load",
		"repository:load read entity:Order",
		"service:create write repository:append",
		"repository:append write entity:Order",
		"entity:Order stored table:facts",
		"entity:Order starts flow:fulfil",
		"flow:fulfil starts flow:fulfil",
		"entity:Order kept read-model:totals",
		"read-model:totals stored table:totals",
		"table:totals relation table:user",
		"table:user relation table:account",
		"flow:fulfil calls service:make",
	]);
	expect([
		lit(model, "service:get"),
		lit(model, "service:create"),
		lit(model, "flow:fulfil"),
		lit(model, "table:totals"),
		lit(model, "table:facts"),
	]).toEqual([
		["entity:Order", "repository:load", "table:facts"],
		[
			"entity:Order",
			"flow:fulfil",
			"read-model:totals",
			"repository:append",
			"service:make",
			"table:facts",
			"table:totals",
		],
		["entity:Order", "repository:append", "service:create", "service:make"],
		[
			"entity:Order",
			"read-model:totals",
			"repository:append",
			"service:create",
			"table:user",
		],
		[
			"entity:Order",
			"repository:append",
			"repository:load",
			"service:create",
			"service:get",
		],
	]);
});

test("holdersOf: the groups and lanes holding the selection or what it lights, each group's own around it, none other; none with nothing selected", () => {
	const base = modelOf([
		"page:web.signIn calls-in surface:Auth.in",
		"gateway:Pay.charge calls-in surface:Order.paid",
	]);
	const model: MapModel = {
		...base,
		lanes: ["Auth", "Order"].map((m) => ({
			kind: "module",
			id: `lane:${m}`,
			title: m,
			module: m,
			layer: "modules",
			path: m,
			imports: [],
		})),
		groups: [
			{ id: "client:web", kind: "client", title: "web", facts: [] },
			{ id: "system:Pay", kind: "system", title: "Pay", facts: [] },
			{
				id: "reach:Auth.http",
				kind: "reach",
				title: "HTTP",
				module: "Auth",
				within: "lane:Auth",
				facts: [],
			},
			{
				id: "access:Auth.http/anyone",
				kind: "access",
				title: "anyone",
				module: "Auth",
				within: "reach:Auth.http",
				facts: [],
			},
		],
		cards: base.cards.map((c) =>
			c.id === "page:web.signIn"
				? { ...c, group: "client:web" }
				: c.id === "gateway:Pay.charge"
					? { ...c, group: "system:Pay" }
					: {
							...c,
							module: c.id.includes("Auth") ? "Auth" : "Order",
							depth: "surfaces" as const,
							...(c.id.includes("Auth")
								? { group: "access:Auth.http/anyone" }
								: {}),
						},
		),
	};
	const held = (id: string | undefined) =>
		[
			...holdersOf(
				model,
				id === undefined
					? { cards: new Set(), connectors: new Set() }
					: litBy(model, id),
				id,
			),
		].sort();
	expect(held("page:web.signIn")).toEqual([
		"access:Auth.http/anyone",
		"client:web",
		"lane:Auth",
		"reach:Auth.http",
	]);
	expect(held("system:Pay")).toEqual(["lane:Order", "system:Pay"]);
	expect(held(undefined)).toEqual([]);
});
