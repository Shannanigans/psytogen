import { existsSync } from "node:fs";
import { join } from "node:path";
import { namesASystem, place, type WebhookScheme } from "@psytogen/mapper";
import { LIVE, LIVE_CONFIG } from "./add-agent-type.js";
import { type FlowInsertion, importTaken, WORKER } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	routerKey,
	serverProblem,
	UNFORMATTED,
} from "./add-module.js";
import {
	definerNameProblem,
	SERVICE_NAME_MAX,
	serviceAlias,
	serviceNameProblem,
	servicePath,
	serviceTestPath,
} from "./add-service.js";
import {
	APP,
	declaration,
	identifierOf,
	MCP_CLIENT_PACKAGE,
	MCP_VERSION,
	offerImports,
	routeProblem,
} from "./add-surface.js";
import { addBackendPackage, backendPackageProblem } from "./backend-package.js";
import { ENV_FILE } from "./new-project.js";
import {
	compositionInsertions,
	registrationFile,
	registrationOf,
} from "./registration.js";
import { ASK, HOOKS } from "./roles.js";
import {
	importLines,
	LINE_WIDTH,
	readTemplates,
	templateDirectory,
} from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	compareModuleNames,
	fieldsDiffer,
	insertAtAnchor,
	joinedImports,
	type PlannedInsertion,
	readerOf,
	SETTLED,
	type Served,
	shownOf,
	sortImports,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export function gatewayPath(module: string, name: string): string {
	return `${MODULES}/${module}/gateways/${name}.ts`;
}

export function gatewayText(
	module: string,
	name: string,
	reaches: string,
	receives?: WebhookScheme,
): string {
	return gatewayFileText(module, name, reaches, undefined, receives);
}

export const DELIVERY = "delivery";

export const partyPrefix = (module: string, name: string): string =>
	`outside:${module}.${name}/`;

export function deliveringGatewayText(
	module: string,
	name: string,
	reaches: string,
	retry: string,
	receives?: WebhookScheme,
): string {
	return gatewayFileText(module, name, reaches, retry, receives);
}

const SEND_RULE = "maySend";

const SEND_ASKED = [
	"\t\t\tconst caller = yield* Caller;",
	"\t\t\tif (!maySend(caller)) {",
	"\t\t\t\treturn yield* refuse(SEND_REFUSED.reason, SEND_REFUSED.next);",
	"\t\t\t}",
];

function sendRuleInsertions(
	held: string | undefined,
	module: string,
	auth: boolean,
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const file = `${MODULES}/${module}/rule.ts`;
	const asked: Served = { anchor: "rules", key: by.declared(SEND_RULE) };
	const admitted = auth ? "signedIn" : "anyone";
	return [
		...joinedImports(
			file,
			held,
			"rule-imports",
			["rule", admitted].map((word) => [word, [asked]] as const),
			"@psytogen/flow",
		),
		{
			file,
			anchor: "rules",
			lines: [
				"",
				`export const ${SEND_RULE} = rule(${admitted});`,
				"",
				"export const SEND_REFUSED = {",
				`\treason: ${JSON.stringify(auth ? "sending this is for a signed-in person" : "you may not send this")},`,
				`\tnext: ${JSON.stringify(auth ? "sign in, then call it again" : ASK)},`,
				"};",
			],
			key: asked.key,
		},
	];
}

export function sendServiceText(module: string, name: string): string {
	return [
		'import { Caller, refuse, service, stageMessage } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { maySend, SEND_REFUSED } from "../rule.ts";',
		"",
		`const TO = "${partyPrefix(module, name)}";`,
		"",
		`export const ${name}Send = service({`,
		`\tname: "${name}Send",`,
		"\tdescription:",
		`\t\t"Sends text to a destination outside the project from the caller, delivered by the gateway ${name}: in order, one message at a time, each tried again under its own key until it is accepted.",`,
		"\tinput: Schema.Struct({",
		"\t\tdestination: Schema.String.check(Schema.isMinLength(1)),",
		"\t\ttext: Schema.String,",
		"\t}),",
		"\trun: ({ destination, text }) =>",
		"\t\tEffect.gen(function* () {",
		...SEND_ASKED,
		`\t\t\tyield* Effect.orDie(stageMessage(\`\${TO}\${destination}\`, "text", text));`,
		"\t\t}),",
		"});",
		"",
	].join("\n");
}

export function outboxServiceText(module: string, name: string): string {
	return [
		'import { Caller, refuse, service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		`import { outbox } from "../../Journal/outbox.ts";`,
		'import { maySend, SEND_REFUSED } from "../rule.ts";',
		"",
		`const TO = "${partyPrefix(module, name)}";`,
		"",
		`export const ${name}Outbox = service({`,
		`\tname: "${name}Outbox",`,
		"\tdescription:",
		`\t\t"Answers where the caller's messages to a destination through the gateway ${name} stand: the first the caller sent not yet delivered, by its number, waiting, sending or held; none when every one is delivered.",`,
		"\tinput: Schema.Struct({",
		"\t\tdestination: Schema.String.check(Schema.isMinLength(1)),",
		"\t}),",
		"\trun: ({ destination }) =>",
		"\t\tEffect.gen(function* () {",
		...SEND_ASKED,
		`\t\t\tconst stands = yield* outbox(\`\${TO}\${destination}\`, caller);`,
		"\t\t\treturn { next: stands.next ?? null };",
		"\t\t}),",
		"});",
		"",
	].join("\n");
}

export const OUTBOX = `${MODULES}/Journal/outbox.ts`;

export const OUTBOX_TEXT = [
	"import {",
	"\ttype Calling,",
	"\tJournalStore,",
	"\ttype Outbox,",
	"\toutboxOf,",
	"\ttype Recipient,",
	"\trepository,",
	'} from "@psytogen/flow";',
	'import { Effect } from "effect";',
	"",
	"export const outbox = repository(",
	"\t(",
	"\t\tparty: Recipient,",
	"\t\tcaller: Calling,",
	"\t): Effect.Effect<Outbox, never, JournalStore> =>",
	"\t\tEffect.gen(function* () {",
	"\t\t\tconst store = yield* JournalStore;",
	"\t\t\treturn yield* Effect.orDie(outboxOf(store, party, caller));",
	"\t\t}),",
	");",
	"",
].join("\n");

export function deliveryTestText(
	module: string,
	name: string,
	auth = false,
): string {
	return [
		"import {",
		"\ttype Calling,",
		"\ttype Delivery,",
		"\tLastAttempt,",
		"\tmemoryStore,",
		"\treplaceGateway,",
		"\trunFlow,",
		"\trunService,",
		"\ttype Store,",
		'} from "@psytogen/flow";',
		'import { Effect, Exit } from "effect";',
		'import { describe, expect, test } from "vitest";',
		...(auth
			? [
					`import { ${name}Outbox as outbox } from "../services/${name}Outbox.ts";`,
				]
			: []),
		`import { ${name}Send as send } from "../services/${name}Send.ts";`,
		...importLines(
			[DELIVERY, name]
				.sort(compareModuleNames)
				.map((each) => (each === name ? `${name} as gateway` : each)),
			`./${name}.ts`,
		),
		"",
		`const PARTY = "${partyPrefix(module, name)}ada";`,
		"",
		'const CALLER: Calling = { source: "command", user: { id: "ada", role: null } };',
		"",
		"const sent = (store: Store, text: string) =>",
		"\tEffect.runPromise(",
		'\t\trunService(send, { destination: "ada", text }, CALLER, store),',
		"\t);",
		"",
		"const delivered = async (",
		"\tstore: Store,",
		"\tfailure: Error | LastAttempt,",
		"\tfailures: number,",
		") => {",
		"\tconst keys: string[] = [];",
		"\tconst double = (",
		"\t\tcall: Delivery,",
		"\t): Effect.Effect<{ key: string }, Error | LastAttempt> => {",
		"\t\tkeys.push(call.key);",
		"\t\treturn keys.length <= failures",
		"\t\t\t? Effect.fail(failure)",
		"\t\t\t: Effect.succeed({ key: call.key });",
		"\t};",
		"\tconst exit = await Effect.runPromise(",
		"\t\tEffect.exit(",
		"\t\t\treplaceGateway(",
		'\t\t\t\trunFlow(delivery, { store, id: PARTY, input: null, worker: "test" }),',
		"\t\t\t\tgateway,",
		"\t\t\t\tdouble,",
		"\t\t\t),",
		"\t\t),",
		"\t);",
		"\treturn { exit, keys };",
		"};",
		"",
		`describe("the delivery through the gateway ${module}.${name}", () => {`,
		'\ttest("a message the gateway fails is handed to it again under the same key until it is accepted, then the next", async () => {',
		"\t\tconst store = memoryStore();",
		'\t\tawait sent(store, "one");',
		'\t\tawait sent(store, "two");',
		'\t\tconst { keys } = await delivered(store, new Error("503"), 1);',
		`\t\texpect(keys).toEqual([\`\${PARTY}@1\`, \`\${PARTY}@1\`, \`\${PARTY}@2\`]);`,
		"\t});",
		"",
		'\ttest("a refusal for good holds: the message is handed over once, its step fails, and nothing is handed over again", async () => {',
		"\t\tconst store = memoryStore();",
		'\t\tawait sent(store, "one");',
		'\t\tawait sent(store, "two");',
		'\t\tconst refused = new LastAttempt({ error: "550 no such destination" });',
		"\t\tconst first = await delivered(store, refused, 2);",
		`\t\texpect(first.keys).toEqual([\`\${PARTY}@1\`]);`,
		"\t\texpect(Exit.isFailure(first.exit)).toBe(true);",
		"\t\tconst again = await delivered(store, refused, 2);",
		"\t\texpect(again.keys).toEqual([]);",
		"\t});",
		...(auth
			? [
					"",
					`\ttest("a caller who is not signed in is refused sending and reading where a delivery stands, nothing written; a person reads where their own messages stand, never another's", async () => {`,
					"\t\tconst store = memoryStore();",
					'\t\tconst nobody: Calling = { source: "command", user: undefined };',
					"\t\tconst refused = await Promise.all([",
					"\t\t\tEffect.runPromise(",
					"\t\t\t\tEffect.exit(",
					'\t\t\t\t\trunService(send, { destination: "ada", text: "x" }, nobody, store),',
					"\t\t\t\t),",
					"\t\t\t),",
					"\t\t\tEffect.runPromise(",
					'\t\t\t\tEffect.exit(runService(outbox, { destination: "ada" }, nobody, store)),',
					"\t\t\t),",
					"\t\t]);",
					"\t\texpect(refused.every(Exit.isFailure)).toBe(true);",
					`\t\texpect(await Effect.runPromise(store.highest(\`\${PARTY}/inbox\`))).toBe(0);`,
					'\t\tawait sent(store, "from ada");',
					"\t\tconst stands = (caller: Calling) =>",
					"\t\t\tEffect.runPromise(",
					'\t\t\t\trunService(outbox, { destination: "ada" }, caller, store),',
					"\t\t\t);",
					"\t\texpect(await stands(CALLER)).toEqual({",
					'\t\t\tnext: { seq: 1, state: "waiting" },',
					"\t\t});",
					"\t\texpect(",
					'\t\t\tawait stands({ source: "command", user: { id: "bob", role: null } }),',
					"\t\t).toEqual({ next: null });",
					"\t});",
				]
			: []),
		"});",
		"",
	].join("\n");
}

export const REACHES_MAX = 64;

export function reachesProblem(reaches: string): string | undefined {
	if (/[\p{Cc}\p{Zl}\p{Zp}"\\]/u.test(reaches)) {
		return "--reaches holds a quote, a backslash or a control character; name the system in one plain line";
	}
	if (!namesASystem(reaches)) {
		return "--reaches names the system the gateway reaches, such as git or a payments API; it is blank";
	}
	if (reaches !== reaches.trim() || reaches.startsWith("-")) {
		return "--reaches starts with a dash or a space, or ends with a space; name the system as it is written";
	}
	if ([...reaches].length > REACHES_MAX) {
		return `--reaches is longer than ${REACHES_MAX} characters; name the system in a few words`;
	}
	return undefined;
}

export const HOOK = "hook";

export const upperSnake = (name: string): string =>
	name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

export const webhookSecretName = (module: string, name: string): string =>
	`${upperSnake(module)}_${upperSnake(name)}_WEBHOOK_SECRET`;

export const receivePath = (module: string, name: string): string =>
	`/${routerKey(module)}/${name}`;

const fits = (line: string): boolean =>
	line.replaceAll("\t", "  ").length <= LINE_WIDTH;

type Call = { callee: string; arg: Call | string };

const flatCall = (call: Call | string): string =>
	typeof call === "string" ? call : `${call.callee}(${flatCall(call.arg)})`;

const callLines = (
	indent: string,
	call: Call | string,
	end: string,
): string[] =>
	typeof call === "string" || fits(`${indent}${flatCall(call)}${end}`)
		? [`${indent}${flatCall(call)}${end}`]
		: [
				`${indent}${call.callee}(`,
				...callLines(`${indent}\t`, call.arg, ","),
				`${indent})${end}`,
			];

const configRead = (secret: string): Call => ({
	callee: "Option.getOrUndefined",
	arg: { callee: "readConfig", arg: secret },
});

const registerLines = (
	path: string,
	hook: string,
	service: string,
): string[] => {
	const call = `receive("${path}", ${hook}, ${service})`;
	return fits(`\tapp.register(${call});`)
		? [`app.register(${call});`]
		: fits(`\t\t${call},`)
			? ["app.register(", `\t${call},`, ");"]
			: [
					"app.register(",
					"\treceive(",
					`\t\t"${path}",`,
					`\t\t${hook},`,
					`\t\t${service},`,
					"\t),",
					");",
				];
};

function gatewayFileText(
	module: string,
	name: string,
	reaches: string,
	retry: string | undefined,
	receives: WebhookScheme | undefined,
): string {
	const secret = webhookSecretName(module, name);
	const options = ["sends: true,", `reaches: ${JSON.stringify(reaches)},`];
	const opened = `export const ${name} = gateway((id: string) => Effect.succeed({ id }), {`;
	const plain =
		opened.length <= LINE_WIDTH
			? [opened, ...options.map((o) => `\t${o}`), "});"]
			: [
					`export const ${name} = gateway(`,
					"\t(id: string) => Effect.succeed({ id }),",
					"\t{",
					...options.map((o) => `\t\t${o}`),
					"\t},",
					");",
				];
	const delivering = [
		`export const ${name} = gateway(`,
		"\t(delivery: Delivery): Effect.Effect<{ key: string }, Error | LastAttempt> =>",
		"\t\tEffect.succeed({ key: delivery.key }),",
		"\t{",
		...options.map((o) => `\t\t${o}`),
		"\t},",
		");",
	];
	const waits = `waits: { retry: { answer: ${JSON.stringify(retry)} } },`;
	const delivered = `export const ${DELIVERY} = deliveryFlow("${module}.${name}", ${name}, {`;
	const delivery =
		delivered.length <= LINE_WIDTH
			? [delivered, `\t${waits}`, "});"]
			: [
					`export const ${DELIVERY} = deliveryFlow(`,
					`\t"${module}.${name}",`,
					`\t${name},`,
					"\t{",
					`\t\t${waits}`,
					"\t},",
					");",
				];
	const read = flatCall(configRead(secret));
	const hooked = `export const ${HOOK} = webhook("${module}.${name}", {`;
	const indent = fits(hooked) ? "\t" : "\t\t";
	const secretLines = fits(`${indent}secret: () => ${read},`)
		? [`${indent}secret: () => ${read},`]
		: [
				`${indent}secret: () =>`,
				...callLines(`${indent}\t`, configRead(secret), ","),
			];
	const scheme = `scheme: "${receives}",`;
	const hook = fits(hooked)
		? [hooked, `\t${scheme}`, ...secretLines, "\tlimits,", "});"]
		: [
				`export const ${HOOK} = webhook(`,
				`\t"${module}.${name}",`,
				"\t{",
				`\t\t${scheme}`,
				...secretLines,
				"\t\tlimits,",
				"\t},",
				");",
			];
	const comments =
		retry === undefined
			? [
					"// The placeholder the call outside the project replaces: it answers the id it is given.",
				]
			: [
					"// The placeholder the call outside the project replaces: it accepts every message. An Error is",
					"// tried again under the same key; LastAttempt refuses the message for good and holds the",
					"// destination's later ones until a retry.",
				];
	const engine =
		retry === undefined
			? ['import { gateway } from "@psytogen/flow";']
			: [
					"import {",
					"\ttype Delivery,",
					"\tdeliveryFlow,",
					"\tgateway,",
					"\ttype LastAttempt,",
					'} from "@psytogen/flow";',
				];
	const imports =
		receives !== undefined
			? sortImports(
					[
						...engine,
						'import { webhook } from "@psytogen/runtime";',
						'import { Effect, Option } from "effect";',
						...importLines([secret, "readConfig"], ENV_FROM),
						`import * as limits from "../../Journal/limits.ts";`,
					].join("\n"),
				).split("\n")
			: [...engine, 'import { Effect } from "effect";'];
	return [
		...comments,
		"",
		...imports,
		"",
		...(retry === undefined ? plain : delivering),
		...(retry === undefined ? [] : ["", ...delivery]),
		...(receives === undefined ? [] : ["", ...hook]),
		"",
	].join("\n");
}

const ENV_FROM = "../../../providers/env/env.ts";

export function webhookSecretConfig(module: string, name: string): string[] {
	const secret = webhookSecretName(module, name);
	const head = `export const ${secret} =`;
	const value: Call = {
		callee: "Config.option",
		arg: { callee: "Config.Redacted", arg: `"${secret}"` },
	};
	return fits(`${head} ${flatCall(value)};`)
		? [`${head} ${flatCall(value)};`]
		: fits(`${head} ${value.callee}(`)
			? [`${head} ${value.callee}(`, ...callLines("\t", value.arg, ","), ");"]
			: [head, ...callLines("\t", value, ";")];
}

const landed = (from: string, key: string): string[] => {
	const message = `{ from: "${from}", key: ${key} }`;
	return fits(`\t\t\tmessages: [${message}],`)
		? [`\t\t\tmessages: [${message}],`]
		: fits(`\t\t\t\t${message},`)
			? ["\t\t\tmessages: [", `\t\t\t\t${message},`, "\t\t\t],"]
			: [
					"\t\t\tmessages: [",
					"\t\t\t\t{",
					`\t\t\t\t\tfrom: "${from}",`,
					`\t\t\t\t\tkey: ${key},`,
					"\t\t\t\t},",
					"\t\t\t],",
				];
};

type Receiving = {
	secret: string;
	service: (
		module: string,
		name: string,
	) => {
		description: string;
		person?: string;
		input: string[];
		run: string;
		decide: string[];
	};
	test: {
		crypto: string;
		secret: string;
		helpers: string[];
		fields: string[];
		signing: string[];
		headers: string[];
		cases: (party: string, gateway: string) => string[];
	};
};

const defaultSource = (source: string): string[] => [
	"\t\tsource: Schema.String.pipe(",
	`\t\t\tSchema.withDecodingDefaultKey(Effect.succeed("${source}")),`,
	"\t\t),",
];

const refusedTest = (title: string): string =>
	`\ttest("${title}, one too large and one past its address's count each write nothing", async () => {`;

const unkeyedTest = (call: string, empty: string): string[] => [
	'\ttest("with no secret set, or one of no bytes, a call signed with no key writes nothing", async () => {',
	`\t\tconst unkeyed = ${call};`,
	`\t\tfor (const held of [() => undefined, () => Redacted.make(${empty})]) {`,
	"\t\t\texpect(await sent(undefined, [unkeyed], held)).toEqual({",
	"\t\t\t\tstatuses: [401],",
	"\t\t\t\tmessages: [],",
	"\t\t\t});",
	"\t\t}",
	"\t});",
];

const RECEIVING: Record<WebhookScheme, Receiving> = {
	standard: {
		secret: "whsec_<base64>",
		service: (module, name) => ({
			description: `Hands the text an outside system sends through the gateway ${name} to PERSON, the one person of this project the placeholder names, since the call's body is the outside system's word and names none of the project's people, as the outside party ${partyPrefix(module, name)}<source>, under the call's delivery id, so a repeat lands nothing, and nothing for a call with no text: run by the gateway's webhook route once the call is proven.`,
			person: "ada",
			input: [
				"\t\tkey: Schema.String,",
				"\t\tsource: Schema.String.check(Schema.isMinLength(1)),",
				"\t\ttext: Schema.String,",
			],
			run: "\trun: ({ key, text }) =>",
			decide: ['\t\t\tif (text === "") return;'],
		}),
		test: {
			crypto: "createHmac",
			secret: `\`whsec_\${Buffer.from("a-fake-secret-for-this-test").toString("base64")}\``,
			helpers: [],
			fields: [
				"\t\tid: string;",
				"\t\tseconds?: number;",
				"\t\tsecret?: string;",
			],
			signing: [
				"\t\t\tconst seconds = call.seconds ?? Math.floor(Date.now() / 1000);",
				'\t\t\tconst key = (call.secret ?? SECRET).slice("whsec_".length);',
				'\t\t\tconst signature = createHmac("sha256", Buffer.from(key, "base64"))',
				`\t\t\t\t.update(\`\${call.id}.\${seconds}.\${call.body}\`)`,
				'\t\t\t\t.digest("base64");',
			],
			headers: [
				'\t\t\t\t\t"webhook-id": call.id,',
				'\t\t\t\t\t"webhook-timestamp": String(seconds),',
				`\t\t\t\t\t"webhook-signature": \`v1,\${signature}\`,`,
			],
			cases: (party, gateway) => [
				`\tconst paid = '{"source":"acct_1","text":"paid"}';`,
				"",
				refusedTest("a call signed with another secret, one stale"),
				`\t\tconst other = \`whsec_\${Buffer.from("another-fake-secret").toString("base64")}\`;`,
				"\t\texpect(",
				"\t\t\tawait sent(3, [",
				'\t\t\t\t{ body: paid, id: "msg_1", secret: other },',
				'\t\t\t\t{ body: paid, id: "msg_2", seconds: 1_000_000_000 },',
				`\t\t\t\t{ body: \`\${paid}\${" ".repeat(300)}\`, id: "msg_3" },`,
				'\t\t\t\t{ body: paid, id: "msg_4" },',
				"\t\t\t]),",
				"\t\t).toEqual({ statuses: [401, 401, 413, 429], messages: [] });",
				"\t});",
				"",
				'\ttest("a proven call writes one message from the outside party under its delivery id; its repeat writes nothing and is answered as a success", async () => {',
				"\t\texpect(",
				"\t\t\tawait sent(undefined, [",
				'\t\t\t\t{ body: paid, id: "msg_1" },',
				'\t\t\t\t{ body: paid, id: "msg_1" },',
				"\t\t\t]),",
				"\t\t).toEqual({",
				"\t\t\tstatuses: [200, 200],",
				...landed(`${party}acct_1`, `"${gateway}@msg_1"`),
				"\t\t});",
				"\t});",
				"",
				'\ttest("a proven call the service ignores, one with no text, writes nothing and is answered as a success", async () => {',
				"\t\texpect(",
				"\t\t\tawait sent(undefined, [",
				`\t\t\t\t{ body: '{"source":"acct_1","text":""}', id: "msg_1" },`,
				"\t\t\t]),",
				"\t\t).toEqual({ statuses: [200], messages: [] });",
				"\t});",
				"",
				...unkeyedTest(
					'{ body: paid, id: "msg_1", secret: "whsec_" }',
					'"whsec_"',
				),
			],
		},
	},
	stripe: {
		secret: "the endpoint's signing secret as Stripe shows it, whsec_ and all",
		service: (module, name) => ({
			description: `Hands a payment Stripe reports through the gateway ${name} to the person the project named in its metadata, as the outside party ${partyPrefix(module, name)}stripe, under the event's id, so a repeat lands nothing, and nothing for any other event or one naming no person: run by the gateway's webhook route once the call is proven as Stripe signs.`,
			input: [
				"\t\tkey: Schema.String,",
				...defaultSource("stripe"),
				"\t\ttype: Schema.String,",
				"\t\tdata: Schema.Struct({",
				"\t\t\tobject: Schema.Struct({",
				"\t\t\t\tid: Schema.optionalKey(Schema.String),",
				"\t\t\t\tmetadata: Schema.optionalKey(",
				"\t\t\t\t\tSchema.Struct({ user: Schema.optionalKey(Schema.String) }),",
				"\t\t\t\t),",
				"\t\t\t}),",
				"\t\t}),",
			],
			run: "\trun: ({ key, type, data: { object } }) =>",
			decide: [
				"\t\t\tconst user = object.metadata?.user;",
				'\t\t\tif (type !== "payment_intent.succeeded" || !object.id || !user) return;',
				`\t\t\tconst text = \`\${type} \${object.id}\`;`,
			],
		}),
		test: {
			crypto: "createHmac",
			secret: '"whsec_a-fake-secret-for-this-test"',
			helpers: [
				"const event = (",
				"\tid: string,",
				"\ttype: string,",
				'\tobject: object = { id: "pi_1", metadata: { user: "ada" } },',
				") => JSON.stringify({ id, type, data: { object } });",
				"",
				"const succeeded = (id: string, object: object) =>",
				'\tevent(id, "payment_intent.succeeded", object);',
				"",
			],
			fields: ["\t\tseconds?: number;", "\t\tsecret?: string;"],
			signing: [
				"\t\t\tconst seconds = call.seconds ?? Math.floor(Date.now() / 1000);",
				'\t\t\tconst signature = createHmac("sha256", call.secret ?? SECRET)',
				`\t\t\t\t.update(\`\${seconds}.\${call.body}\`)`,
				'\t\t\t\t.digest("hex");',
			],
			headers: [
				`\t\t\t\t\t"stripe-signature": \`t=\${seconds},v1=\${signature}\`,`,
			],
			cases: (party, gateway) => [
				'\tconst paid = event("evt_1", "payment_intent.succeeded");',
				"",
				refusedTest("a call signed with another secret, one stale"),
				"\t\texpect(",
				"\t\t\tawait sent(3, [",
				'\t\t\t\t{ body: paid, secret: "whsec_another-fake-secret" },',
				"\t\t\t\t{ body: paid, seconds: 1_000_000_000 },",
				`\t\t\t\t{ body: \`\${paid}\${" ".repeat(300)}\` },`,
				"\t\t\t\t{ body: paid },",
				"\t\t\t]),",
				"\t\t).toEqual({ statuses: [401, 401, 413, 429], messages: [] });",
				"\t});",
				"",
				'\ttest("a proven event writes one message from the outside party under its event id; its repeat writes nothing and is answered as a success", async () => {',
				"\t\texpect(await sent(undefined, [{ body: paid }, { body: paid }])).toEqual({",
				"\t\t\tstatuses: [200, 200],",
				...landed(`${party}stripe`, `"${gateway}@evt_1"`),
				"\t\t});",
				"\t});",
				"",
				'\ttest("a proven event of a type the service does not take, or naming no person or no object, writes nothing and is answered as a success", async () => {',
				"\t\texpect(",
				"\t\t\tawait sent(undefined, [",
				'\t\t\t\t{ body: event("evt_2", "customer.created") },',
				'\t\t\t\t{ body: succeeded("evt_3", { id: "pi_1" }) },',
				'\t\t\t\t{ body: succeeded("evt_4", { id: "pi_1", metadata: { user: "" } }) },',
				'\t\t\t\t{ body: succeeded("evt_5", { metadata: { user: "ada" } }) },',
				"\t\t\t]),",
				"\t\t).toEqual({ statuses: [200, 200, 200, 200], messages: [] });",
				"\t});",
				"",
				...unkeyedTest('{ body: paid, secret: "" }', '""'),
			],
		},
	},
	github: {
		secret: "the secret given the hook on GitHub",
		service: (module, name) => ({
			description: `Hands each issue opened on a repository whose hook calls the gateway ${name} to PERSON, the one person of this project the placeholder names, since GitHub's call names none of its people, as the outside party ${partyPrefix(module, name)}github, under the digest of the call's body, so a repeat lands nothing whatever its headers say, and nothing for any other event: run by the gateway's webhook route once the call is proven as GitHub signs.`,
			person: "ada",
			input: [
				"\t\tkey: Schema.String,",
				...defaultSource("github"),
				"\t\taction: Schema.optionalKey(Schema.String),",
				"\t\tissue: Schema.optionalKey(",
				"\t\t\tSchema.Struct({ number: Schema.Number, title: Schema.String }),",
				"\t\t),",
			],
			run: "\trun: ({ key, action, issue }) =>",
			decide: [
				'\t\t\tif (action !== "opened" || issue === undefined) return;',
				`\t\t\tconst text = \`#\${issue.number} \${issue.title}\`;`,
			],
		}),
		test: {
			crypto: "createHash, createHmac",
			secret: '"a-fake-secret-for-this-test"',
			helpers: [
				"const opened = (action: string) =>",
				'\tJSON.stringify({ action, issue: { number: 1, title: "It breaks" } });',
				"",
			],
			fields: ["\t\tdelivery: string;", "\t\tsecret?: string;"],
			signing: [
				'\t\t\tconst signature = createHmac("sha256", call.secret ?? SECRET)',
				"\t\t\t\t.update(call.body)",
				'\t\t\t\t.digest("hex");',
			],
			headers: [
				'\t\t\t\t\t"x-github-delivery": call.delivery,',
				'\t\t\t\t\t"x-github-event": "issues",',
				`\t\t\t\t\t"x-hub-signature-256": \`sha256=\${signature}\`,`,
			],
			cases: (party, gateway) => [
				'\tconst issue = opened("opened");',
				"",
				refusedTest("a call signed with another secret"),
				"\t\texpect(",
				"\t\t\tawait sent(2, [",
				'\t\t\t\t{ body: issue, delivery: "d-1", secret: "another-fake-secret" },',
				`\t\t\t\t{ body: \`\${issue}\${" ".repeat(300)}\`, delivery: "d-2" },`,
				'\t\t\t\t{ body: issue, delivery: "d-3" },',
				"\t\t\t]),",
				"\t\t).toEqual({ statuses: [401, 413, 429], messages: [] });",
				"\t});",
				"",
				'\ttest("a proven call writes one message from the outside party under the digest of its body; its repeat under another delivery id writes nothing and is answered as a success", async () => {',
				'\t\tconst digest = createHash("sha256").update(issue).digest("hex");',
				"\t\texpect(",
				"\t\t\tawait sent(undefined, [",
				'\t\t\t\t{ body: issue, delivery: "d-1" },',
				'\t\t\t\t{ body: issue, delivery: "d-2" },',
				"\t\t\t]),",
				"\t\t).toEqual({",
				"\t\t\tstatuses: [200, 200],",
				...landed(`${party}github`, `\`${gateway}@\${digest}\``),
				"\t\t});",
				"\t});",
				"",
				'\ttest("a proven call of an event the service does not take writes nothing and is answered as a success", async () => {',
				"\t\texpect(",
				'\t\t\tawait sent(undefined, [{ body: opened("closed"), delivery: "d-1" }]),',
				"\t\t).toEqual({ statuses: [200], messages: [] });",
				"\t});",
				"",
				...unkeyedTest('{ body: issue, delivery: "d-1", secret: "" }', '""'),
			],
		},
	},
};

export function webhookSecretVariable(
	module: string,
	name: string,
	scheme: WebhookScheme,
): Variable {
	const secret = webhookSecretName(module, name);
	return {
		name: secret,
		lines: [
			`# The secret ${module}.${name}'s webhook proves each call by, ${RECEIVING[scheme].secret}; unset, every call is refused.`,
			`# ${secret}=`,
		],
	};
}

export function receiveServiceText(
	module: string,
	name: string,
	scheme: WebhookScheme,
): string {
	const received = RECEIVING[scheme].service(module, name);
	const to = received.person === undefined ? "user" : "PERSON";
	return [
		'import { refuse, service, stageMessage } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		"",
		'const TO = "user:";',
		...(received.person === undefined
			? []
			: [`const PERSON = "${received.person}";`]),
		"",
		`export const ${name}Receive = service({`,
		`\tname: "${name}Receive",`,
		"\tdescription:",
		`\t\t"${received.description}",`,
		"\tinput: Schema.Struct({",
		...received.input,
		"\t}),",
		received.run,
		"\t\tEffect.gen(function* () {",
		...received.decide,
		`\t\t\tyield* stageMessage(\`\${TO}\${${to}}\`, "text", text, { key }).pipe(`,
		'\t\t\t\tEffect.catchTag("KeyReused", (reused) =>',
		'\t\t\t\t\trefuse(reused.message, "send another delivery id", "conflict"),',
		"\t\t\t\t),",
		"\t\t\t);",
		"\t\t}),",
		"});",
		"",
	].join("\n");
}

export function receiveTestText(
	module: string,
	name: string,
	scheme: WebhookScheme,
): string {
	const signed = RECEIVING[scheme].test;
	return [
		`import { ${signed.crypto} } from "node:crypto";`,
		'import { memoryStore } from "@psytogen/flow";',
		'import { Effect, Redacted } from "effect";',
		'import Fastify from "fastify";',
		'import { describe, expect, test } from "vitest";',
		...importLines(["receive", "useFlowStore"], OFFERS_FROM),
		`import { ${HOOK} } from "../gateways/${name}.ts";`,
		`import { ${name}Receive } from "./${name}Receive.ts";`,
		"",
		`const SECRET = ${signed.secret};`,
		"",
		...signed.helpers,
		"const sent = async (",
		"\tsignals: number | undefined,",
		"\tcalls: readonly {",
		"\t\tbody: string;",
		...signed.fields,
		"\t}[],",
		`\tsecret: typeof ${HOOK}.secret = () => Redacted.make(SECRET),`,
		") => {",
		"\tconst store = memoryStore();",
		"\tuseFlowStore(store);",
		"\tconst app = Fastify();",
		"\tconst proving = {",
		`\t\t...${HOOK},`,
		"\t\tsecret,",
		"\t\tlimits: {",
		`\t\t\t...${HOOK}.limits,`,
		"\t\t\tADDRESS_WINDOW: undefined,",
		"\t\t\tADDRESS_SIGNALS: signals,",
		"\t\t\tADDRESSES: undefined,",
		"\t\t\tMAX_SIGNAL_BYTES: 256,",
		"\t\t},",
		"\t};",
		...registerLines(
			receivePath(module, name),
			"proving",
			`${name}Receive`,
		).map((line) => `\t${line}`),
		"\ttry {",
		"\t\tconst statuses: number[] = [];",
		"\t\tfor (const call of calls) {",
		...signed.signing,
		"\t\t\tconst response = await app.inject({",
		'\t\t\t\tmethod: "POST",',
		`\t\t\t\turl: "${receivePath(module, name)}",`,
		"\t\t\t\theaders: {",
		'\t\t\t\t\t"content-type": "application/json",',
		...signed.headers,
		"\t\t\t\t},",
		"\t\t\t\tpayload: call.body,",
		"\t\t\t});",
		"\t\t\tstatuses.push(response.statusCode);",
		"\t\t}",
		'\t\tconst messages = await Effect.runPromise(store.load("user:ada/inbox"));',
		"\t\treturn {",
		"\t\t\tstatuses,",
		"\t\t\tmessages: messages.map(({ payload }) => ({",
		"\t\t\t\tfrom: payload.from,",
		"\t\t\t\tkey: payload.key,",
		"\t\t\t})),",
		"\t\t};",
		"\t} finally {",
		"\t\tawait app.close();",
		"\t\tuseFlowStore(undefined);",
		"\t}",
		"};",
		"",
		`describe("the webhook of the gateway ${module}.${name}", () => {`,
		...signed.cases(partyPrefix(module, name), `${module}.${name}`),
		"});",
		"",
	].join("\n");
}

const OFFERS_FROM = "../../../providers/offers/offers.ts";

export type AddGatewayOptions = Formatting & {
	module: string;
	name: string;
	reaches: string;
	delivers?: true;
	receives?: WebhookScheme;
	mcp?: readonly string[];
};

const DELIVERING_BOUND: readonly string[] = [DELIVERY, "deliveryFlow"];
const RECEIVING_BOUND: readonly string[] = [HOOK, "webhook", "limits"];

export function gatewayOptionsProblem(
	options: AddGatewayOptions,
): string | undefined {
	const problem =
		moduleNameProblem(options.module, options) ??
		definerNameProblem("gateway", options.name, options) ??
		reachesProblem(options.reaches);
	if (problem !== undefined) return problem;
	if (options.mcp !== undefined) return mcpProblem(options, options.mcp);
	const flags = [
		...(options.delivers === true ? ["--delivers"] : []),
		...(options.receives === undefined ? [] : ["--receives"]),
	];
	if (flags.length === 0) return undefined;
	const bound = [
		...(options.delivers === true ? DELIVERING_BOUND : []),
		...(options.receives === undefined ? [] : RECEIVING_BOUND),
	];
	if (bound.includes(options.name)) {
		return `the gateway name "${options.name}" is refused with ${flags.join(" ")}: it is a name the gateway's file binds`;
	}
	const suffix = options.receives === undefined ? "Outbox" : "Receive";
	const most = SERVICE_NAME_MAX - suffix.length;
	if (options.formatted !== true && options.name.length > most) {
		return `the gateway name "${options.name}" is longer than ${most} characters with ${flags.join(" ")}, its service ${options.name}${suffix} one of ${SERVICE_NAME_MAX}${UNFORMATTED}`;
	}
	return undefined;
}

export function addGateway(
	root: string,
	options: AddGatewayOptions,
): WriteResult & { insertions: FlowInsertion[]; dependencies?: string[] } {
	const problem = gatewayOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name, reaches } = options;
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add gateway needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const moduleFile = `${MODULES}/${module}/module.ts`;
	if (!existsSync(at(moduleFile))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${moduleFile} (add it with psytogen add module ${module})`,
		);
	}
	if (options.mcp !== undefined) return addMcp(root, options, options.mcp);
	if (options.delivers === true || options.receives !== undefined) {
		return addParts(root, options);
	}
	return {
		...writeTree(root, {
			[gatewayPath(module, name)]: gatewayText(module, name, reaches),
		}),
		insertions: [],
	};
}

const LIMITS = place("limits");

function addParts(
	root: string,
	options: AddGatewayOptions,
): WriteResult & { insertions: FlowInsertion[]; byHand?: string[] } {
	const { module, name, reaches } = options;
	const delivers = options.delivers === true;
	const receives = options.receives;
	const command = `add gateway${delivers ? " --delivers" : ""}${receives === undefined ? "" : ` --receives ${receives}`}`;
	const at = (path: string) => join(root, ...path.split("/"));
	const lacking = serverProblem(root, command);
	if (lacking !== undefined) throw new Error(lacking);
	if (delivers && !existsSync(at(WORKER))) {
		throw new Error(
			`${command} is refused, nothing written: this project has no worker (${WORKER}), which runs a delivery; psytogen add flow <Module>.<name> writes it with the project's first flow`,
		);
	}
	if (receives !== undefined && !existsSync(at(LIMITS))) {
		throw new Error(
			`${command} is refused, nothing written: this project keeps no journal (no ${LIMITS}), whose caps count and bound a webhook's calls and whose store its message lands in; psytogen add flow <Module>.<name> writes them with the project's first flow`,
		);
	}
	const reader = readerOf(command, root);
	const file = gatewayPath(module, name);
	if (existsSync(at(file))) {
		if (delivers && reader.declaration(file, DELIVERY) === undefined) {
			throw new Error(
				`${command} is refused, nothing written: ${file} is there without its delivery; add export const ${DELIVERY} = deliveryFlow("${module}.${name}", ${name}, { waits }) to it by hand`,
			);
		}
		if (
			receives !== undefined &&
			reader.declaration(file, HOOK) === undefined
		) {
			throw new Error(
				`${command} is refused, nothing written: ${file} is there without its webhook; add export const ${HOOK} = webhook("${module}.${name}", { scheme, secret, limits }) to it by hand, with the rest psytogen add gateway ${module}.<another> --reaches <system> --receives ${receives} writes`,
			);
		}
	}
	const retry = delivers
		? existsSync(at(HOOKS))
			? "role:admin"
			: "anyone"
		: undefined;
	const files: Record<string, string> = {
		[file]: gatewayFileText(module, name, reaches, retry, receives),
	};
	const planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] = [];
	if (delivers) {
		const registration = registrationOf(module);
		const alias = `${name}Delivery`;
		const source = `./gateways/${name}.ts`;
		const taken = importTaken(reader, registration, alias, source);
		if (taken !== undefined) {
			throw new Error(
				`the gateway name "${name}" is refused with --delivers: "${alias}" in ${registration} is taken by ${taken}`,
			);
		}
		Object.assign(files, {
			[`${MODULES}/${module}/gateways/${name}.test.ts`]: sortImports(
				deliveryTestText(module, name, existsSync(at(HOOKS))),
			),
			[servicePath(module, `${name}Send`)]: sendServiceText(module, name),
			[servicePath(module, `${name}Outbox`)]: outboxServiceText(module, name),
			...(existsSync(at(OUTBOX)) ? {} : { [OUTBOX]: OUTBOX_TEXT }),
			...registrationFile(module),
		});
		const listed: Served = { anchor: "flows", key: by.element(alias) };
		const imported = `import { ${DELIVERY} as ${alias} } from "${source}";`;
		planned.push(
			...sendRuleInsertions(
				reader.text(`${MODULES}/${module}/rule.ts`),
				module,
				existsSync(at(HOOKS)),
			),
			{
				file: registration,
				anchor: "registration-imports",
				lines: [imported],
				key: by.imported([alias], source),
				usedBy: [listed],
			},
			{
				file: registration,
				anchor: "flows",
				lines: [`${alias},`],
				key: listed.key,
			},
			...compositionInsertions(module),
		);
	}
	if (receives !== undefined) {
		planned.push(...receiving(root, reader, options, receives, files));
	}
	const wanted = wantedOf(reader, planned);
	checkAnchors(command, root, files, wanted);
	const result = writeTree(root, files);
	const insertions: FlowInsertion[] = wanted.map((insertion) => ({
		...shownOf(insertion),
		outcome: insertAtAnchor(
			at(insertion.file),
			insertion.anchor,
			insertion.lines,
			insertion.key,
		),
	}));
	return receives === undefined
		? { ...result, insertions }
		: withVariables(root, { ...result, insertions }, [
				webhookSecretVariable(module, name, receives),
			]);
}

function receiving(
	root: string,
	reader: ReturnType<typeof readerOf>,
	options: AddGatewayOptions,
	scheme: WebhookScheme,
	files: Record<string, string>,
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const { module, name } = options;
	const directory = `${MODULES}/${module}`;
	const routes = `${directory}/routes.ts`;
	const surfaces = `${directory}/surfaces.ts`;
	const service = `${name}Receive`;
	const alias = serviceAlias(module, service);
	const path = receivePath(module, name);
	const surface = `POST ${path}`;
	const identifier = identifierOf(service, "http");
	const found = reader.declaration(surfaces, identifier);
	if (found !== undefined) {
		const differs = fieldsDiffer(surfaces, found, { name: surface, module });
		if (differs !== undefined) {
			throw new Error(`the gateway name "${name}" is refused: ${differs}`);
		}
	} else {
		const taken = routeProblem(root, reader, "POST", path);
		if (taken !== undefined) {
			throw new Error(`the route ${surface} is refused: ${taken}`);
		}
	}
	const skeletons = readTemplates(templateDirectory("surface"));
	Object.assign(files, {
		[servicePath(module, service)]: receiveServiceText(module, name, scheme),
		[serviceTestPath(module, service)]: sortImports(
			receiveTestText(module, name, scheme),
		),
		[routes]: skeletons["routes.ts"] as string,
		[surfaces]: skeletons["surfaces.ts"] as string,
	});
	const register = `register${module}Routes`;
	const registered: Served = { anchor: "routes", key: by.called(register) };
	const secret = webhookSecretName(module, name);
	const hookFrom = `./gateways/${name}.ts`;
	const serviceFrom = `./services/${service}.ts`;
	return [
		{
			file: ENV_FILE,
			anchor: "config",
			lines: webhookSecretConfig(module, name),
			key: by.declared(secret),
		},
		{
			file: APP,
			anchor: "route-imports",
			lines: [
				`import { registerRoutes as ${register} } from "../../modules/${module}/routes.ts";`,
			],
			key: by.imported([register], `../../modules/${module}/routes.ts`),
			usedBy: [registered],
		},
		{ file: APP, ...registered, lines: [`${register}(app);`] },
		...offerImports(routes, reader.text(routes), [["receive", []]]),
		{
			file: routes,
			anchor: "imports",
			lines: [`import { ${HOOK} as ${name}Hook } from "${hookFrom}";`],
			key: by.imported([`${name}Hook`], hookFrom),
		},
		{
			file: routes,
			anchor: "imports",
			lines: [`import { ${service} as ${alias} } from "${serviceFrom}";`],
			key: by.imported([alias], serviceFrom),
		},
		{
			file: routes,
			anchor: "routes",
			lines: registerLines(path, `${name}Hook`, alias),
			...(found === undefined ? {} : { key: SETTLED }),
		},
		{
			file: surfaces,
			anchor: "surfaces",
			lines: declaration(service, {
				surface,
				module,
				binding: "http",
			}),
			key: by.declared(identifier),
		},
	];
}

export const SERVER = "server";

const MCP_TOOL = /^[A-Za-z][A-Za-z0-9_.-]*$/;

export const mcpServiceName = (name: string, tool: string): string =>
	`${name}${tool
		.split(/[_.-]+/)
		.filter((word) => word !== "")
		.map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`)
		.join("")}`;

export const mcpVariableName = (
	module: string,
	name: string,
	what: "URL" | "TOKEN",
): string => `${upperSnake(module)}_${upperSnake(name)}_MCP_${what}`;

const mayCall = (name: string): string =>
	`mayCall${name[0]?.toUpperCase() ?? ""}${name.slice(1)}`;

const refusedOf = (name: string): string => `${upperSnake(name)}_REFUSED`;

function mcpProblem(
	options: AddGatewayOptions,
	tools: readonly string[],
): string | undefined {
	if (options.delivers === true || options.receives !== undefined) {
		return "--mcp is refused with --delivers or --receives: a gateway to an MCP server neither delivers nor receives; give each its own gateway";
	}
	if (tools.length === 0) {
		return "--mcp needs a tool's name, as its server lists it";
	}
	if (options.name === SERVER) {
		return `the gateway name "${SERVER}" is refused with --mcp: it is a name the gateway's file binds; name the gateway otherwise`;
	}
	for (const tool of tools) {
		if (!MCP_TOOL.test(tool)) {
			return `the tool "${tool}" is refused: a tool's name starts with a letter and holds only letters, digits, _, . and -`;
		}
		const named = serviceNameProblem(
			mcpServiceName(options.name, tool),
			options,
		);
		if (named !== undefined) return `the tool "${tool}" is refused: ${named}`;
	}
	const services = tools.map((tool) => mcpServiceName(options.name, tool));
	const twice = services.find((each, at) => services.indexOf(each) !== at);
	if (twice !== undefined) {
		return `--mcp names two tools whose service is ${twice}: name each tool once`;
	}
	return undefined;
}

export function mcpGatewayText(
	module: string,
	name: string,
	reaches: string,
): string {
	const url = mcpVariableName(module, name, "URL");
	const token = mcpVariableName(module, name, "TOKEN");
	const call = `mcpCall(${SERVER}, "${module}.${name}", tool, input)`;
	return [
		'import { gateway } from "@psytogen/flow";',
		'import { mcpCall } from "@psytogen/runtime";',
		...importLines(
			[token, url, "readConfig"].sort(compareModuleNames),
			ENV_FROM,
		),
		"",
		`export const ${SERVER} = () => ({`,
		`	url: readConfig(${url}),`,
		`	token: readConfig(${token}),`,
		"});",
		"",
		`export const ${name} = gateway(`,
		...(fits(`	(tool: string, input: unknown) => ${call},`)
			? [`	(tool: string, input: unknown) => ${call},`]
			: ["	(tool: string, input: unknown) =>", `		${call},`]),
		...(fits(`	{ sends: true, reaches: ${JSON.stringify(reaches)} },`)
			? [`	{ sends: true, reaches: ${JSON.stringify(reaches)} },`]
			: [
					"	{",
					"		sends: true,",
					`		reaches: ${JSON.stringify(reaches)},`,
					"	},",
				]),
		");",
		"",
	].join("\n");
}

export function mcpServiceText(
	name: string,
	tool: string,
	reaches: string,
): string {
	const service = mcpServiceName(name, tool);
	const may = mayCall(name);
	const refused = refusedOf(name);
	const description = `${tool} of ${reaches}. Replace this with the description its server lists, which pnpm --filter ./backend test:live ${service} prints.`;
	return [
		'import { Caller, refuse, service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		`import { ${name} } from "../gateways/${name}.ts";`,
		...importLines([refused, may].sort(compareModuleNames), "../rule.ts"),
		"",
		`export const TOOL = ${JSON.stringify(tool)};`,
		"",
		`export const ${service} = service({`,
		`	name: "${service}",`,
		"	description:",
		`		${JSON.stringify(description)},`,
		"	input: Schema.Struct({}),",
		"	run: (input) =>",
		"		Effect.gen(function* () {",
		"			const caller = yield* Caller;",
		`			if (!${may}(caller)) {`,
		`				return yield* refuse(${refused}.reason, ${refused}.next);`,
		"			}",
		`			return yield* ${name}(TOOL, input);`,
		"		}),",
		"});",
		"",
	].join("\n");
}

export function mcpServiceTestText(
	name: string,
	tool: string,
	auth: boolean,
): string {
	const service = mcpServiceName(name, tool);
	const run = (caller: string) =>
		`			runService(${service}, {}, ${caller}, memoryStore()),`;
	const replaced = (caller: string, double: string[]) => [
		"		replaceGateway(",
		run(caller),
		`			${name},`,
		...double,
		"		),",
	];
	const counted = [
		"			(tool: string, input: unknown) => {",
		"				calls.push([tool, input]);",
		'				return Effect.succeed({ text: "answered" });',
		"			},",
	];
	return [
		"import {",
		"	type Calling,",
		"	memoryStore,",
		"	replaceGateway,",
		"	runService,",
		'} from "@psytogen/flow";',
		`import { Effect${auth ? ", Exit" : ""} } from "effect";`,
		'import { expect, test } from "vitest";',
		`import { ${name} } from "../gateways/${name}.ts";`,
		...importLines(
			[service, "TOOL"].sort(compareModuleNames),
			`./${service}.ts`,
		),
		"",
		'const CALLER: Calling = { source: "command", user: { id: "ada", role: null } };',
		...(auth
			? ['const NOBODY: Calling = { source: "command", user: undefined };']
			: []),
		"",
		`test("${service} hands its tool and its input to the gateway ${name}", async () => {`,
		"	const calls: unknown[] = [];",
		"	const answer = await Effect.runPromise(",
		...replaced("CALLER", counted),
		"	);",
		'	expect(answer).toEqual({ text: "answered" });',
		"	expect(calls).toEqual([[TOOL, {}]]);",
		"});",
		...(auth
			? [
					"",
					`test("${service} refuses a caller ${mayCall(name)} does not admit, calling nothing", async () => {`,
					"	const calls: unknown[] = [];",
					"	const exit = await Effect.runPromiseExit(",
					...replaced("NOBODY", counted),
					"	);",
					"	expect(Exit.isFailure(exit)).toBe(true);",
					"	expect(calls).toEqual([]);",
					"});",
				]
			: []),
		"",
	].join("\n");
}

export function mcpLiveTestText(
	module: string,
	name: string,
	tool: string,
): string {
	const service = mcpServiceName(name, tool);
	const from = `../../src/modules/${module}`;
	return [
		'import { mcpDrift, mcpTools } from "@psytogen/runtime";',
		'import { Effect } from "effect";',
		'import { expect, test } from "vitest";',
		`import { ${SERVER} } from "${from}/gateways/${name}.ts";`,
		...importLines(
			[service, "TOOL"].sort(compareModuleNames),
			`${from}/services/${service}.ts`,
		),
		"",
		`test(\`${module}.${service} is \${TOOL} as its server lists it\`, async () => {`,
		`	const listed = await Effect.runPromise(mcpTools(${SERVER}, "${module}.${name}"));`,
		`	expect(mcpDrift(listed, TOOL, ${service})).toEqual([]);`,
		"});",
		"",
	].join("\n");
}

function mcpConfigLines(variable: string, value: Call): string[] {
	const head = `export const ${variable} =`;
	return fits(`${head} ${flatCall(value)};`)
		? [`${head} ${flatCall(value)};`]
		: typeof value !== "string" && fits(`${head} ${value.callee}(`)
			? [`${head} ${value.callee}(`, ...callLines("\t", value.arg, ","), ");"]
			: [head, ...callLines("\t", value, ";")];
}

function mcpRuleInsertions(
	held: string | undefined,
	module: string,
	name: string,
	auth: boolean,
): (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] {
	const file = `${MODULES}/${module}/rule.ts`;
	const may = mayCall(name);
	const asked: Served = { anchor: "rules", key: by.declared(may) };
	const admitted = auth ? "signedIn" : "anyone";
	return [
		...joinedImports(
			file,
			held,
			"rule-imports",
			["rule", admitted].map((word) => [word, [asked]] as const),
			"@psytogen/flow",
		),
		{
			file,
			anchor: "rules",
			lines: [
				"",
				`export const ${may} = rule(${admitted});`,
				"",
				`export const ${refusedOf(name)} = {`,
				...[
					["reason", `you may not use the tools of ${name}`],
					["next", auth ? "ask a person who may to call it" : ASK],
				].flatMap(([key, words]) =>
					fits(`\t${key}: ${JSON.stringify(words)},`)
						? [`\t${key}: ${JSON.stringify(words)},`]
						: [`\t${key}:`, `\t\t${JSON.stringify(words)},`],
				),
				"};",
			],
			key: asked.key,
		},
	];
}

function addMcp(
	root: string,
	options: AddGatewayOptions,
	tools: readonly string[],
): WriteResult & {
	insertions: FlowInsertion[];
	byHand?: string[];
	dependencies?: string[];
} {
	const { module, name, reaches } = options;
	const command = "add gateway --mcp";
	const at = (path: string) => join(root, ...path.split("/"));
	const lacking =
		serverProblem(root, command) ?? backendPackageProblem(command, root);
	if (lacking !== undefined) throw new Error(lacking);
	if (!existsSync(at(LIVE_CONFIG))) {
		throw new Error(
			`${command} is refused, nothing written: this project has no live run (${LIVE_CONFIG}), where each tool is held to what its server lists; psytogen add agent-type <Module>.<name> writes it with the project's models`,
		);
	}
	const reader = readerOf(command, root);
	const file = gatewayPath(module, name);
	const held = reader.text(file);
	if (held !== undefined && !held.includes(`mcpCall(${SERVER}, `)) {
		throw new Error(
			`${command} is refused, nothing written: ${file} is there, not calling mcpCall(${SERVER}, …); it is a gateway of another form, so name this one otherwise`,
		);
	}
	const auth = existsSync(at(HOOKS));
	const files: Record<string, string> = {
		[file]: mcpGatewayText(module, name, reaches),
	};
	for (const tool of tools) {
		const service = mcpServiceName(name, tool);
		Object.assign(files, {
			[servicePath(module, service)]: mcpServiceText(name, tool, reaches),
			[serviceTestPath(module, service)]: mcpServiceTestText(name, tool, auth),
			[`${LIVE}/${module}.${service}.test.ts`]: mcpLiveTestText(
				module,
				name,
				tool,
			),
		});
	}
	const url = mcpVariableName(module, name, "URL");
	const token = mcpVariableName(module, name, "TOKEN");
	const planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] = [
		{
			file: ENV_FILE,
			anchor: "config",
			lines: mcpConfigLines(url, {
				callee: "Config.Redacted",
				arg: `"${url}"`,
			}),
			key: by.declared(url),
		},
		{
			file: ENV_FILE,
			anchor: "config",
			lines: mcpConfigLines(token, {
				callee: "Config.option",
				arg: { callee: "Config.Redacted", arg: `"${token}"` },
			}),
			key: by.declared(token),
		},
		...mcpRuleInsertions(
			reader.text(`${MODULES}/${module}/rule.ts`),
			module,
			name,
			auth,
		),
	];
	const wanted = wantedOf(reader, planned);
	checkAnchors(command, root, files, wanted);
	const result = writeTree(root, files);
	const insertions: FlowInsertion[] = wanted.map((insertion) => ({
		...shownOf(insertion),
		outcome: insertAtAnchor(
			at(insertion.file),
			insertion.anchor,
			insertion.lines,
			insertion.key,
		),
	}));
	const dependencies = addBackendPackage(root, {
		dependencies: { [MCP_CLIENT_PACKAGE]: MCP_VERSION },
		devDependencies: {},
		scripts: {},
	});
	const written = withVariables(root, { ...result, insertions }, [
		{
			name: url,
			lines: [
				`# The address of ${module}.${name}'s MCP server, its Streamable HTTP endpoint; unset, every call of its tools is refused.`,
				`# ${url}=`,
			],
		},
		{
			name: token,
			lines: [
				`# The token ${module}.${name}'s MCP server is called with, sent as a bearer; unset, none is sent.`,
				`# ${token}=`,
			],
		},
	]);
	return { ...written, ...(dependencies.length > 0 ? { dependencies } : {}) };
}
