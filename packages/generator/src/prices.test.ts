import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Counts,
	flatRate,
	type Rates,
	rates,
	tieredRate,
} from "@psytogen/flow";
import { READER_UNITS, readTree } from "@psytogen/mapper";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addCorpus } from "./add-corpus.js";
import { newProject } from "./new-project.js";

const GOOGLE = "https://ai.google.dev/gemini-api/docs/pricing";
const XAI = "https://docs.x.ai/developers/pricing";

const LONG = 200_000;

type Price = readonly [input: number, output: number, cached?: number];

const PAGES: ReadonlyArray<{
	readonly page: string;
	readonly read: string;
	readonly adapter: string;
	readonly prices: Readonly<Record<string, readonly [Price, Price?]>>;
}> = [
	{
		page: GOOGLE,
		read: "2026-10-21",
		adapter: "model/google",
		prices: {
			"gemini-3.1-flash-lite": [[0.25, 1.5, 0.025]],
			"gemini-3.5-flash-lite": [[0.3, 2.5, 0.03]],
			"gemini-2.5-flash-lite": [[0.1, 0.4, 0.01]],
			"gemini-2.5-flash": [[0.3, 2.5, 0.03]],
			"gemini-3-flash-preview": [[0.5, 3, 0.05]],
		},
	},
	{
		page: GOOGLE,
		read: "2026-11-02",
		adapter: "embedding/google",
		prices: {
			"gemini-embedding-001": [[0.15, 0]],
			"gemini-embedding-2": [[0.2, 0]],
		},
	},
	{
		page: XAI,
		read: "2026-12-29",
		adapter: "model/xai",
		prices: {
			"grok-4.20-0309-non-reasoning": [
				[1.25, 2.5, 0.2],
				[2.5, 5, 0.4],
			],
			"grok-4.20-0309-reasoning": [
				[1.25, 2.5, 0.2],
				[2.5, 5, 0.4],
			],
			"grok-4.3": [
				[1.25, 2.5, 0.2],
				[2.5, 5, 0.4],
			],
			"grok-4.5": [
				[2, 6, 0.3],
				[4, 12, 0.6],
			],
			"grok-4.6": [
				[2, 6, 0.5],
				[4, 12, 1],
			],
			"grok-4.7": [
				[2, 6, 0.5],
				[4, 12, 1],
			],
		},
	},
];

let root: string;
beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "psytogen-prices-"));
	newProject(root, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	addCorpus(root, {
		module: "Document",
		read: "anyone",
		write: "anyone",
		flow: "link:/f",
		runtime: "link:/r",
		model: "link:/model",
	});
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const fileOf = (adapter: string) =>
	`backend/src/providers/models/adapters/${adapter}/index.ts`;

const words = ([input, output, cached]: Price) =>
	`${input} in · ${output} out${cached === undefined ? "" : ` · ${cached} cached`}`;

test("the map reads each supplied adapter's prices as its provider's page gives them", () => {
	const unit = READER_UNITS["fastify-trpc"].find(
		({ name }) => name === "port-calls",
	);
	const reading = unit?.read({
		root,
		service: "backend",
		tree: readTree(root, { packages: {} }),
		manifest: {
			service: { name: "demo", path: "backend" },
			layers: [],
			clients: [],
			stores: [],
			modules: [{ name: "Models", path: "backend/src/providers/models" }],
			unmanaged: { modules: [], files: [] },
		},
		options: {},
	} as unknown as Parameters<typeof unit.read>[0]).reading;
	const read = Object.fromEntries(
		(reading?.ports ?? []).flatMap(({ adapters }) =>
			adapters.map(({ file, rates }) => [file, rates]),
		),
	);
	for (const { page, read: day, adapter, prices } of PAGES) {
		expect(read[fileOf(adapter)], `${page}, read ${day}`).toEqual(
			Object.entries(prices).map(([model, [first, longer]]) => ({
				model,
				price:
					longer === undefined
						? words(first)
						: `${words(first)}, from ${LONG} ${words(longer)}`,
			})),
		);
	}
});

const tableOf = (adapter: string): Rates => {
	const table = /^const RATES = (rates\([\s\S]*?^\}\));$/m.exec(
		readFileSync(join(root, fileOf(adapter)), "utf8"),
	)?.[1];
	return new Function("rates", "flatRate", "tieredRate", `return ${table};`)(
		rates,
		flatRate,
		tieredRate,
	);
};

test("a call of 199,999 prompt tokens is priced at the lower tier and one of 200,000 at the higher, its output and cached tokens at the same one", () => {
	for (const { adapter, prices } of PAGES) {
		const table = tableOf(adapter);
		expect(Object.keys(table)).toEqual(Object.keys(prices));
		for (const [model, [first, longer = first]] of Object.entries(prices)) {
			const at = (usage: Counts) => table[model]?.(usage, new Date(0));
			for (const [input, [per, out, cached = per]] of [
				[LONG - 1, first],
				[LONG, longer],
			] as const) {
				const usage = { input, output: 1000, cached: 50_000 };
				expect(at(usage), `${model} ${input}`).toBeCloseTo(
					((input - usage.cached) * per + usage.cached * cached + 1000 * out) /
						1_000_000,
					12,
				);
			}
		}
	}
});
