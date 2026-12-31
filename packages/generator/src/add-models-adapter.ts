import { existsSync } from "node:fs";
import { join } from "node:path";
import { LIVE, MODELS_PROVIDER, modelKeyConfig } from "./add-agent-type.js";
import {
	type AdapterPlan,
	type AddAdapterOptions,
	adapterIn,
} from "./add-port.js";
import { EMBEDDER_FILE } from "./embedder.js";
import { ENV_FILE } from "./new-project.js";
import { roleConstant } from "./roles.js";
import { fit, importLines, LINE_WIDTH } from "./templates.js";
import { by } from "./write.js";

export const MODELS_MODULE = "Models";

export const PROVIDER_SPECIFICATION = "4.0.31";

const BOUND = new Set([
	"announce",
	"announceModels",
	"callCost",
	"development",
	"embed",
	"keyed",
	"nameInMetrics",
	"on",
	"ratesOf",
	"realHistory",
	"used",
	"withTestModel",
]);

const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;

type Port = {
	readonly portName: string;
	readonly face: string;
	readonly faceImports: readonly string[];
	readonly answers: string;
	readonly names: string;
	readonly note: readonly string[];
	readonly writer: string;
	readonly registers: string;
	readonly choose: (name: string) => string;
};

const unwritten = (name: string, asks: string, indent: string) => {
	const error = `new Error("models: the adapter ${name} ${asks} nothing yet")`;
	return fit(`${indent}Effect.die(${error}),`, [
		`${indent}Effect.die(`,
		`${indent}\t${error},`,
		`${indent}),`,
	]);
};

const TITLE = "the adapter holds its port's contract";

const RATE_NOTE = [
	"// RATES holds each id's price, a function of a call's token counts and its UTC instant that",
	"// answers credits (US dollars): flatRate({ input: 1, output: 2 }), per 1M tokens, or",
	"// tieredRate, datedRate or one of your own. An id not in it is refused as it is bound.",
];

const PORTS: Readonly<Record<string, Port>> = {
	model: {
		portName: "modelPort",
		face: "Models",
		faceImports: [
			'import { development, type Models, modelPort } from "../../../ports/model.ts";',
		],
		note: [
			"// Install the provider's AI SDK package at a version whose own @ai-sdk/provider is",
			`// ${PROVIDER_SPECIFICATION}, the one @psytogen/model is built on; a later one does not compile.`,
			"// Then model answers Effect.succeed(languageModelAdapter(provider(id), { apiKey })), where",
			"// provider is the package's create function given { apiKey: Redacted.value(apiKey) } and",
			"// languageModelAdapter is @psytogen/model's, and contractModel a cheap model of the provider's.",
			...RATE_NOTE,
		],
		answers: "model",
		names: "contractModel",
		writer: "add agent-type or add corpus",
		registers: "../../src/providers/models/models.ts",
		choose: (name) =>
			`bind a name to it by hand in ${MODELS_PROVIDER}/models.ts, once it asks its provider: <name>: on(${name}, "<model id>") in MODELS, and its import`,
	},
	embedding: {
		portName: "embeddingPort",
		face: "Embeddings",
		faceImports: [
			"import {",
			"\tdevelopment,",
			"\ttype Embeddings,",
			"\tembeddingPort,",
			'} from "../../../ports/embedding.ts";',
		],
		note: [
			"// embedder answers an EmbeddingModel of @psytogen/flow: its id, its dimensions, and embed,",
			"// which asks the provider with Redacted.value(apiKey), answers a vector for each value and",
			"// the usage, and fails with @psytogen/model's ModelCallFailed; contractEmbedder answers a",
			"// cheap model and its size.",
			...RATE_NOTE,
		],
		answers: "embedder",
		names: "contractEmbedder",
		writer: "add corpus",
		registers: "../../src/providers/models/gateways/embed.ts",
		choose: (name) =>
			`choose it by hand in ${EMBEDDER_FILE}, once it asks its provider: on(${name}, …) in EMBEDDER, and its import`,
	},
};

const keyOf = (name: string) => `${roleConstant(name)}_API_KEY`;

export function modelsAdapterText(port: string, name: string): string {
	const of = PORTS[port] as Port;
	const key = keyOf(name);
	return text([
		'import { adapter, rates } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		...importLines([key], "../../../../env/env.ts"),
		'import { keyed } from "../../../keys.ts";',
		...of.faceImports,
		"",
		...of.note,
		"const RATES = rates({});",
		"",
		`export const ${name} = adapter(`,
		`\t${of.portName},`,
		`\t"${name}",`,
		`\t(): ${of.face} => ({`,
		`\t\t${of.answers}: keyed(`,
		`\t\t\t{ ${key} },`,
		"\t\t\tdevelopment,",
		"\t\t\t(_apiKey) => () =>",
		...unwritten(name, "asks", "\t\t\t\t"),
		"\t\t),",
		"\t\trate: (id) => Effect.succeed(RATES[id]),",
		`\t\t${of.names}: () =>`,
		...unwritten(name, "names", "\t\t\t"),
		"\t}),",
		");",
	]);
}

export function modelsAdapterTestText(port: string, name: string): string {
	const of = PORTS[port] as Port;
	const opening = `test.runIf(used(${name}))("${TITLE}", async () => {`;
	const asked = `await Effect.runPromise(${of.portName}.contract(${name}.make()));`;
	return text([
		`import "${of.registers}";`,
		'import { Effect } from "effect";',
		'import { test } from "vitest";',
		...importLines(
			[name],
			`../../src/providers/models/adapters/${port}/${name}/index.ts`,
		),
		'import { used } from "../../src/providers/models/keys.ts";',
		...importLines(
			[of.portName],
			`../../src/providers/models/ports/${port}.ts`,
		),
		"",
		...(opening.length <= LINE_WIDTH
			? [opening, `\t${asked}`, "});"]
			: [
					`test.runIf(used(${name}))(`,
					`\t"${TITLE}",`,
					"\tasync () => {",
					`\t\t${asked}`,
					"\t},",
					");",
				]),
	]);
}

export function modelsAdapter(
	root: string,
	{ port, name }: AddAdapterOptions,
): AdapterPlan {
	if (BOUND.has(name)) {
		throw new Error(
			`the adapter name "${name}" is refused: the models' files bind it`,
		);
	}
	const of = Object.hasOwn(PORTS, port) ? PORTS[port] : undefined;
	if (of === undefined) {
		throw new Error(
			`the port "${MODELS_MODULE}.${port}" is not one of the models' ports: ${Object.keys(PORTS).join(", ")}`,
		);
	}
	const key = keyOf(name);
	const file = adapterIn(MODELS_PROVIDER, port, name);
	const held = existsSync(join(root, ...file.split("/")));
	return {
		needs: [
			{
				file: `${MODELS_PROVIDER}/ports/${port}.ts`,
				says: `(psytogen ${of.writer} writes it)`,
			},
		],
		files: () => ({
			[file]: modelsAdapterText(port, name),
			[`${LIVE}/${MODELS_MODULE}.${port}.${name}.test.ts`]:
				modelsAdapterTestText(port, name),
		}),
		insertions: held
			? []
			: [
					{
						file: ENV_FILE,
						anchor: "config",
						lines: modelKeyConfig(key),
						key: by.declared(key),
					},
				],
		byHand: [of.choose(name)],
		variables: held
			? []
			: [
					{
						name: key,
						lines: [
							`# The key ${file} hands its provider, asked for while it is bound.`,
							`# ${key}=`,
						],
					},
				],
	};
}
