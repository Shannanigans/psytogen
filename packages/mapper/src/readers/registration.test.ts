import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type {
	FlowSighting,
	GatewayOffer,
	ServiceSighting,
} from "../reading.js";
import { readRegistrations } from "./registration.js";
import type { Reading } from "./shapes.js";
import { parse } from "./syntax.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0))
		rmSync(each, { recursive: true, force: true });
});

const MODULES = "backend/src/modules";
const LISTS = "backend/src/wiring/worker/registrations.ts";
const at = (module: string) => `${MODULES}/${module}/registration.ts`;
const service = (module: string, name: string): ServiceSighting => ({
	name,
	file: `${MODULES}/${module}/services/${name}.ts`,
	services: [],
	gateways: [],
	writes: [],
	reads: [],
});
const SERVICES = [
	service("Terms", "accept"),
	service("Terms", "list"),
	service("Order", "get"),
	service("Order", "pay"),
];
const GATEWAYS = [
	{ name: "count", file: `${MODULES}/Order/gateways/stock.ts` },
	{ name: "rate", file: `${MODULES}/Terms/gateways/rates.ts` },
] as GatewayOffer[];
const IMPORTS = [
	'import { gate } from "./gate.ts";',
	'import { accept } from "./services/accept.ts";',
	'import { get } from "./services/get.ts";',
	'import { pay as paid } from "./services/pay.ts";',
	'import { get as theirs } from "../Order/services/get.ts";',
	'import { count as counted, gone } from "./gateways/stock.ts";',
	'import { rate } from "../Terms/gateways/rates.ts";',
].join("\n");
const listing = (...modules: string[]) =>
	[
		...modules.map(
			(m) =>
				`import { registration as of${m} } from "../../modules/${m}/registration.ts";`,
		),
		`export const registrations = [${modules.map((m) => `of${m}`).join(", ")}];`,
	].join("\n");

function read(
	fields: { Terms?: string; Order?: string },
	{
		listed = ["Terms", "Order"],
		list = listing(...listed),
		flows = [{ name: "Order.x", file: `${MODULES}/Order/flows/x.ts` }],
		outside = [],
		variable,
	}: {
		listed?: string[];
		list?: string;
		flows?: FlowSighting[];
		outside?: Reading["unresolved"];
		variable?: string;
	} = {},
) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-registration-"));
	roots.push(root);
	const write = (path: string, text: string) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), `${text}\n`);
	};
	write(LISTS, list);
	for (const module of ["Terms", "Order"] as const) {
		write(`${MODULES}/${module}/gate.ts`, "export const gate = {};");
		write(
			at(module),
			`${IMPORTS}\nexport ${module === variable ? "let" : "const"} registration: Registration = { flows: [], ${fields[module] ?? ""} };`,
		);
	}
	for (const { name, file } of [...SERVICES, ...GATEWAYS])
		write(file, `export const ${name} = 1;`);
	const reading = { unresolved: [...outside] } as unknown as Reading;
	const { gate, gateOf, standing, inHealth } = readRegistrations(
		root,
		"backend/src",
		reading,
		(file) => parse(root, file),
		{ services: SERVICES, gateways: GATEWAYS, flows },
	);
	return {
		gate,
		services: SERVICES.map(gateOf),
		standing: [...standing],
		health: GATEWAYS.filter(inHealth).map(({ name }) => name),
		lines: reading.unresolved.slice(outside.length),
	};
}

const stray = (module: string, form: string, text: string) => ({
	file: at(module),
	text: `${form}: ${text}`,
	form,
});

describe("readRegistrations", () => {
	test("the one gate and each service it stops or a registration leaves open, by an import renamed too; nothing of either in a project naming no gate", () => {
		expect(
			read({ Terms: "gate, ungated: [accept]", Order: "ungated: [paid]" }),
		).toEqual({
			gate: `${MODULES}/Terms/gate.ts`,
			services: ["open", "gated", "gated", "open"],
			standing: [],
			health: [],
			lines: [],
		});
		expect(read({ Order: "ungated: [get]" })).toEqual({
			gate: undefined,
			services: [undefined, undefined, undefined, undefined],
			standing: [],
			health: [],
			lines: [],
		});
	});

	test("ungated outside its form is one line an element, and no service it leaves unsaid is called gated: a spread, a name no service has, another module's service, a list computed, a registration with a spread or a computed key, or one no list holds", () => {
		for (const [order, said] of [
			["ungated: [get, ...more]", ["...more"]],
			["ungated: [get, gone]", ["gone"]],
			["ungated: [get, theirs()]", ["theirs()"]],
			["ungated: [get], ...rest", ["...rest"]],
			['ungated: [get], ["un" + "gated"]: []', ['["un" + "gated"]: []']],
		] as const)
			expect(read({ Terms: "gate", Order: order })).toMatchObject({
				services: [undefined, undefined, "open", undefined],
				lines: said.map((text) => stray("Order", "ungated", text)),
			});
		expect(read({ Terms: "gate, ungated: [theirs]" }).lines).toEqual([
			stray("Terms", "ungated", "theirs"),
		]);
		expect(read({ Terms: "gate", Order: "ungated: OPEN" }).lines).toEqual([
			stray("Order", "ungated", "OPEN"),
		]);
		expect(
			read({ Terms: "gate", Order: "ungated: [get]" }, { listed: ["Terms"] }),
		).toMatchObject({
			services: [undefined, undefined, undefined, undefined],
			lines: [
				stray("Order", "ungated", `${LISTS} does not list this registration`),
			],
		});
	});

	test("a registration that may leave a service open unread calls none gated: one written, spread or imported from elsewhere in the project's list, one line there, and a listed file holding no const registration, one line at it", () => {
		const unread = [undefined, undefined, undefined, undefined];
		for (const element of [
			"{ ...ofOrder, ungated: [] }",
			"...more",
			"elsewhere",
		])
			expect(
				read(
					{ Terms: "gate" },
					{
						list: listing("Terms", "Order")
							.replace(
								"export",
								'import { registration as elsewhere } from "../elsewhere.ts";\nexport',
							)
							.replace("ofOrder]", `ofOrder, ${element}]`),
					},
				),
			).toMatchObject({
				gate: `${MODULES}/Terms/gate.ts`,
				services: unread,
				lines: [{ file: LISTS, text: `ungated: ${element}`, form: "ungated" }],
			});
		expect(
			read({ Terms: "gate", Order: "ungated: [get]" }, { variable: "Order" }),
		).toMatchObject({
			services: unread,
			lines: [stray("Order", "ungated", "no const registration")],
		});
	});

	test("a second gate, one not imported from the module's gate.ts and one in a registration no list holds: one line each", () => {
		expect(read({ Terms: "gate", Order: "gate" })).toMatchObject({
			gate: `${MODULES}/Order/gate.ts`,
			lines: [stray("Terms", "gate", "gate")],
		});
		expect(read({ Terms: "gate: made()" })).toMatchObject({
			gate: undefined,
			lines: [stray("Terms", "gate", "made()")],
		});
		expect(read({ Terms: "gate" }, { listed: ["Order"] })).toMatchObject({
			gate: undefined,
			lines: [
				stray("Terms", "gate", `${LISTS} does not list this registration`),
			],
		});
	});

	test("standing names flows the project holds: a name no flow has, one not written in place and a list that is no array, one line each; none where a flow was not read, whose name may be it", () => {
		expect(read({ Order: 'standing: ["Order.x"]' })).toMatchObject({
			standing: ["Order.x"],
			lines: [],
		});
		const wrong = { Order: 'standing: ["Order.x", "Order.gone", named()]' };
		expect(read(wrong)).toMatchObject({
			standing: ["Order.x"],
			lines: [
				stray("Order", "standing", '"Order.gone"'),
				stray("Order", "standing", "named()"),
			],
		});
		expect(read({ Order: "standing: NAMES" }).lines).toEqual([
			stray("Order", "standing", "NAMES"),
		]);
		expect(
			read({ Order: 'standing: ["Order.x"]' }, { listed: ["Terms"] }),
		).toMatchObject({
			standing: [],
			lines: [
				stray("Order", "standing", `${LISTS} does not list this registration`),
			],
		});
		expect(
			read(wrong, {
				outside: [{ file: "x.ts", text: "Order.gone", form: "flow" }],
			}).lines,
		).toEqual([]);
	});

	test("health names gateways of its own module, imported by name and renamed too; another module's, a name no gateway has, a function written there, a call, a spread, a computed key and an object not written in place are one line each", () => {
		expect(read({ Order: 'health: { "Order.stock": counted }' })).toMatchObject(
			{ health: ["count"], lines: [] },
		);
		for (const wrong of [
			'"Order.rates": rate',
			'"Order.gone": gone',
			'"Order.stock": () => counted()',
			'"Order.stock": made(counted)',
			"...checks",
			'["Order" + ".stock"]: counted',
		])
			expect(read({ Order: `health: { ${wrong} }` })).toMatchObject({
				health: [],
				lines: [stray("Order", "health", wrong)],
			});
		expect(read({ Order: "health: CHECKS" }).lines).toEqual([
			stray("Order", "health", "CHECKS"),
		]);
		expect(
			read(
				{ Order: 'health: { "Order.stock": counted }' },
				{ listed: ["Terms"] },
			),
		).toMatchObject({
			health: [],
			lines: [
				stray("Order", "health", `${LISTS} does not list this registration`),
			],
		});
	});
});
