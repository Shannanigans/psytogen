import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { Manifest } from "../manifest.js";
import { readTree } from "../tree.js";
import { ADAPTER_FORM, BIND_FORM, PORT_FORM, portCalls } from "./port-calls.js";

let roots: string[] = [];
afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

const PORT = [
	'import { port } from "@psytogen/flow";',
	'import { Effect } from "effect";',
	"export interface Payments {",
	"\treadonly charge: (id: string) => Effect.Effect<string>;",
	"\trefund(id: string): Effect.Effect<void>;",
	"}",
	'const contract = (adapter: Payments) => adapter.refund("x");',
	'export const paymentsPort = port("payments", contract);',
].join("\n");

const adapterOf = (name: string, more = "") =>
	[
		'import { adapter } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		more,
		'import { paymentsPort } from "../../../ports/payments.ts";',
		`export const ${name} = adapter(paymentsPort, "${name}", () => ({ charge: Effect.succeed, refund: () => Effect.void }));`,
	].join("\n");

const BINDING = [
	'import { bind, gateway } from "@psytogen/flow";',
	'import { SHOP_PAYMENTS } from "../env.ts";',
	'import { card } from "../adapters/payments/card/index.ts";',
	'import { fake } from "../adapters/payments/fake/index.ts";',
	'import { paymentsPort } from "../ports/payments.ts";',
	"const bound = bind(paymentsPort, { card, fake }, SHOP_PAYMENTS);",
	'export const charge = gateway(bound.charge, { sends: true, reaches: "a card processor" });',
	'export const refund = gateway(bound.refund, { sends: true, reaches: "a card processor" });',
].join("\n");

const CONTRACT_TEST = [
	'import { paymentsPort } from "../../../ports/payments.ts";',
	'import { card } from "./index.ts";',
	'test("card", () => paymentsPort.contract(card.make()));',
].join("\n");

function readOn(files: Record<string, string>, include?: readonly string[]) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-port-calls-"));
	roots.push(root);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	const manifest = {
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "modules", mayImport: [] }],
		clients: [],
		stores: [],
		unmanaged: { modules: [], files: [] },
		modules: [
			{
				kind: "module",
				name: "Shop",
				path: "shop",
				layer: "modules",
				pages: [],
				tables: [],
				entities: [],
				surfaces: [],
			},
		],
	} as unknown as Manifest;
	return portCalls.read({
		root,
		service: "",
		tree: readTree(root, { ...(include === undefined ? {} : { include }) }),
		manifest,
		options: {},
	}).reading;
}

describe("the unit port-calls", () => {
	test("a contract run in a live test, outside every module, is read as one beside the adapter is; a test elsewhere outside a module is not", () => {
		const runsOf = (file: string) =>
			readOn(
				{
					"shop/ports/payments.ts": PORT,
					"shop/adapters/payments/card/index.ts": adapterOf("card"),
					[file]: CONTRACT_TEST.replace(
						"../../../ports/",
						"../../shop/ports/",
					).replace("./index.ts", "../../shop/adapters/payments/card/index.ts"),
				},
				["shop/**/*.ts"],
			).ports?.[0]?.adapters.map(({ runs }) => runs);
		expect(runsOf("test/live/Shop.payments.card.test.ts")).toEqual([
			["test/live/Shop.payments.card.test.ts"],
		]);
		expect(runsOf("test/other/Shop.payments.card.test.ts")).toEqual([[]]);
	});

	test("reads a port, its members, each adapter with its packages and its contract runs, and its binding's variable and gateways, each with the binding's file", () => {
		const reading = readOn({
			"shop/ports/payments.ts": PORT,
			"shop/adapters/payments/card/index.ts": adapterOf(
				"card",
				'import { Pay } from "@pay/sdk/client";',
			),
			"shop/adapters/payments/fake/index.ts": adapterOf("fake"),
			"shop/adapters/payments/card/index.test.ts": CONTRACT_TEST,
			"shop/gateways/payments.ts": BINDING,
		});
		expect(reading.unresolved).toEqual([]);
		expect(reading.ports).toEqual([
			{
				name: "payments",
				module: "Shop",
				file: "shop/ports/payments.ts",
				contract: "paymentsPort.contract",
				members: ["charge", "refund"],
				variable: "SHOP_PAYMENTS",
				gateways: [
					{ name: "charge", file: "shop/gateways/payments.ts" },
					{ name: "refund", file: "shop/gateways/payments.ts" },
				],
				adapters: [
					{
						name: "card",
						module: "Shop",
						file: "shop/adapters/payments/card/index.ts",
						runs: ["shop/adapters/payments/card/index.test.ts"],
						packages: ["@pay/sdk"],
					},
					{
						name: "fake",
						module: "Shop",
						file: "shop/adapters/payments/fake/index.ts",
						runs: [],
						packages: [],
					},
				],
			},
		]);
	});

	test("an adapter whose port gives a Rate is read with each model's numbers, or as priced in code", () => {
		const priced = [
			'import { port, type Rate } from "@psytogen/flow";',
			'import { Effect } from "effect";',
			"export interface Models { readonly rate: (id: string) => Effect.Effect<Rate | undefined>; }",
			'const contract = (adapter: Models) => adapter.rate("x");',
			'export const modelPort = port("model", contract);',
		].join("\n");
		const ratesOf = (
			table: string,
			rate = "(id) => Effect.succeed(RATES[id])",
		) =>
			readOn({
				"shop/ports/model.ts": priced,
				"shop/adapters/model/x/index.ts": [
					'import { adapter, datedRate, flatRate, rates, tieredRate } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					'import { modelPort } from "../../../ports/model.ts";',
					`const RATES = ${table};`,
					`export const x = adapter(modelPort, "x", () => ({ rate: ${rate} }));`,
				].join("\n"),
			}).ports?.[0]?.adapters[0]?.rates;
		const flat = "flatRate({ input: 1.25, output: 2.5, cachedInput: 0.2 })";
		const tiered =
			"tieredRate({ input: 1, output: 2 }, { from: 200_000, input: 2, output: 4 })";
		const mixed = `rates({ "a-1": ${flat}, "b-2": ${tiered}, "c-3": datedRate(${flat}, { from: "2027-01-01T00:00:00Z", rate: ${tiered} }), "d-4": (usage) => usage.input, "e-5": flatRate(PER), "f-6": flatRate({ ...PER, input: 1, output: 2 }) })`;
		expect(ratesOf(mixed)).toEqual([
			{ model: "a-1", price: "1.25 in · 2.5 out · 0.2 cached" },
			{ model: "b-2", price: "1 in · 2 out, from 200000 2 in · 4 out" },
			{
				model: "c-3",
				price:
					"1.25 in · 2.5 out · 0.2 cached, from 2027-01-01T00:00:00Z 1 in · 2 out, from 200000 2 in · 4 out",
			},
			{ model: "d-4", price: "priced in code" },
			{ model: "e-5", price: "priced in code" },
			{ model: "f-6", price: "priced in code" },
		]);
		for (const rate of [
			"(id) => Effect.succeed((u) => 2 * RATES[id](u))",
			"(id) => { return Effect.succeed(RATES[id]); }",
			'() => Effect.succeed(RATES["a-1"])',
			"(id) => priced(RATES[id])",
		]) {
			expect(ratesOf(mixed, rate)).toBe("in code");
		}
		expect(ratesOf("rates({ ...MORE })")).toBe("in code");
		expect(ratesOf("table")).toBe("in code");
		expect(ratesOf("rates({})")).toEqual([]);
	});

	test("each other form is one line naming the form to use", () => {
		const reading = readOn({
			"shop/ports/payments.ts": PORT.replace(
				'port("payments", contract)',
				"port(name, contract)",
			),
			"shop/ports/mail.ts": [
				'import { port, adapter, bind } from "@psytogen/flow";',
				'export const mailPort = port("mail", (m: unknown) => m);',
				'export const smtp = adapter(other, "smtp", () => ({}));',
				"const bound = bind(mailPort, [], MAIL);",
			].join("\n"),
		});
		expect(reading.ports).toBeUndefined();
		expect(
			reading.unresolved.map((u) => [u.file, u.text.split(": ")[0]]),
		).toEqual([
			["shop/ports/mail.ts", PORT_FORM],
			["shop/ports/payments.ts", PORT_FORM],
			["shop/ports/mail.ts", ADAPTER_FORM],
			["shop/ports/mail.ts", BIND_FORM],
		]);
	});
});
