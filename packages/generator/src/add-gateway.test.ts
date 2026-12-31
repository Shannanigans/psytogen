import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import { addAgentType } from "./add-agent-type.js";
import { addEntity } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import {
	addGateway,
	deliveringGatewayText,
	deliveryTestText,
	gatewayOptionsProblem,
	gatewayPath,
	gatewayText,
	mcpGatewayText,
	mcpLiveTestText,
	mcpServiceName,
	mcpServiceTestText,
	mcpServiceText,
	OUTBOX,
	OUTBOX_TEXT,
	outboxServiceText,
	REACHES_MAX,
	receiveServiceText,
	receiveTestText,
	sendServiceText,
	webhookSecretConfig,
} from "./add-gateway.js";
import { addModule } from "./add-module.js";
import { addSurface, MCP_CLIENT_PACKAGE, MCP_VERSION } from "./add-surface.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function project(flow = false): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-gateway-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	if (flow) {
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
	}
	return dir;
}

function tree(dir: string, prefix = ""): Record<string, string> {
	const files: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(files, tree(dir, path));
		} else {
			files[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return files;
}

const RATES = { module: "Order", name: "rates", reaches: "a rates API" };

const SMS = { module: "Order", name: "sms", reaches: "an SMS API" };

const STRIPE = { module: "Order", name: "stripe", reaches: "a payments API" };

const WIKI = { module: "Order", name: "wiki", reaches: "a wiki's MCP server" };

describe("addGateway", () => {
	test("writes the placeholder in the module's gateways, marked gateway, bound to its name, naming the system it reaches, importing nothing but the engine and effect; nothing else changes", () => {
		const dir = project();
		const before = tree(dir);
		const result = addGateway(dir, RATES);
		expect(result).toEqual({
			written: ["backend/src/modules/Order/gateways/rates.ts"],
			skipped: [],
			insertions: [],
		});
		const after = tree(dir);
		const text = after[gatewayPath("Order", "rates")];
		expect(text).toBe(gatewayText("Order", "rates", "a rates API"));
		expect(text).toContain(
			'import { gateway } from "@psytogen/flow";\nimport { Effect } from "effect";\n',
		);
		expect(text).toContain(
			'export const rates = gateway((id: string) => Effect.succeed({ id }), {\n\tsends: true,\n\treaches: "a rates API",\n});\n',
		);
		delete after[gatewayPath("Order", "rates")];
		expect(after).toEqual(before);
	});

	test("a name too long for the placeholder's one line breaks it as Biome prints it", () => {
		const hugged = "abcdefghijklmno";
		expect(gatewayText("Order", hugged, "git")).toContain(
			`export const ${hugged} = gateway((id: string) => Effect.succeed({ id }), {\n\tsends: true,\n\treaches: "git",\n});\n`,
		);
		const broken = "abcdefghijklmnop";
		expect(gatewayText("Order", broken, "git")).toContain(
			`export const ${broken} = gateway(\n\t(id: string) => Effect.succeed({ id }),\n\t{\n\t\tsends: true,\n\t\treaches: "git",\n\t},\n);\n`,
		);
		const name = `r${"a".repeat(31)}`;
		expect(gatewayText("Order", name, "git")).toContain(
			`export const ${name} = gateway(\n\t(id: string) => Effect.succeed({ id }),\n\t{\n\t\tsends: true,\n\t\treaches: "git",\n\t},\n);\n`,
		);
	});

	test("again: written 0, skipped 1, the file byte-equal", () => {
		const dir = project();
		addGateway(dir, RATES);
		const before = tree(dir);
		expect(addGateway(dir, RATES)).toEqual({
			written: [],
			skipped: ["backend/src/modules/Order/gateways/rates.ts"],
			insertions: [],
		});
		expect(tree(dir)).toEqual(before);
	});

	test("refused, nothing written: a module not added, a bad name, a word JavaScript reserves, the name its file binds; a system blank, holding a quote, a backslash, a line break, a control character or a line separator, starting with a dash or a space, ending with a space or longer than its bound", () => {
		const dir = project();
		const before = tree(dir);
		expect(() => addGateway(dir, { ...RATES, module: "Customer" })).toThrow(
			'the module "Customer" is not in this project',
		);
		for (const [name, words] of [
			["Rates", "must start with a lower-case letter"],
			["delete", "a word JavaScript reserves"],
			["gateway", "a name the gateway's file binds"],
			[`r${"a".repeat(32)}`, "longer than 32 characters"],
		] as const) {
			expect(gatewayOptionsProblem({ ...RATES, name })).toContain(words);
			expect(() => addGateway(dir, { ...RATES, name })).toThrow(words);
		}
		const plain = "holds a quote, a backslash or a control character";
		const edged = "starts with a dash or a space, or ends with a space";
		for (const [reaches, words] of [
			[" ", "it is blank"],
			['a "rates" API', plain],
			["a\\rates API", plain],
			["a rates\nAPI", plain],
			["a rates\u0007API", plain],
			["a rates\u2028API", plain],
			["-x", edged],
			[" rates", edged],
			["rates ", edged],
			["r".repeat(REACHES_MAX + 1), `longer than ${REACHES_MAX} characters`],
		] as const) {
			expect(gatewayOptionsProblem({ ...RATES, reaches })).toContain(words);
			expect(() => addGateway(dir, { ...RATES, reaches })).toThrow(words);
		}
		expect(
			gatewayOptionsProblem({ ...RATES, reaches: "r".repeat(REACHES_MAX) }),
		).toBeUndefined();
		expect(tree(dir)).toEqual(before);
	});

	test("--delivers: the gateway taking a Delivery and its delivery beside it, named <Module>.<name>, listed in the module's registration; a service sending to outside:<Module>.<name>/<destination>, a service reading its outbox through the Journal's read, both asking maySend, which the module's rule.ts gains, and the delivery's test; again, nothing written", () => {
		const dir = project(true);
		const before = tree(dir);
		const result = addGateway(dir, { ...SMS, delivers: true });
		expect(result.written).toEqual([
			"backend/src/modules/Journal/outbox.ts",
			"backend/src/modules/Order/gateways/sms.test.ts",
			"backend/src/modules/Order/gateways/sms.ts",
			"backend/src/modules/Order/services/smsOutbox.ts",
			"backend/src/modules/Order/services/smsSend.ts",
		]);
		expect(result.skipped).toEqual([
			"backend/src/modules/Order/registration.ts",
		]);
		const after = tree(dir);
		const module = "backend/src/modules/Order";
		expect(after[`${module}/gateways/sms.ts`]).toBe(
			deliveringGatewayText("Order", "sms", "an SMS API", "role:admin"),
		);
		expect(after[`${module}/gateways/sms.ts`]).toContain(
			'export const delivery = deliveryFlow("Order.sms", sms, {\n\twaits: { retry: { answer: "role:admin" } },\n});\n',
		);
		expect(after[`${module}/services/smsSend.ts`]).toBe(
			sendServiceText("Order", "sms"),
		);
		expect(after[`${module}/services/smsSend.ts`]).toContain(
			'const TO = "outside:Order.sms/";',
		);
		expect(after[`${module}/services/smsOutbox.ts`]).toBe(
			outboxServiceText("Order", "sms"),
		);
		expect(after[OUTBOX]).toBe(OUTBOX_TEXT);
		expect(after[`${module}/gateways/sms.test.ts`]).toContain(
			deliveryTestText("Order", "sms").split("\n\n")[1],
		);
		const registration = after[`${module}/registration.ts`];
		expect(registration).toContain(
			'import { delivery as smsDelivery } from "./gateways/sms.ts";',
		);
		expect(registration).toContain("\t\tsmsDelivery,\n");
		expect(after[`${module}/rule.ts`]).toContain(
			"export const maySend = rule(signedIn);\n",
		);
		for (const path of [
			...result.written,
			`${module}/registration.ts`,
			`${module}/rule.ts`,
		]) {
			delete after[path];
			delete before[path];
		}
		expect(after).toEqual(before);
		const again = tree(dir);
		const second = addGateway(dir, { ...SMS, delivers: true });
		expect(second.written).toEqual([]);
		expect(second.insertions.map((each) => each.outcome)).toEqual(
			second.insertions.map(() => "present"),
		);
		expect(tree(dir)).toEqual(again);
	});

	test("--delivers refused, nothing written: a project with no worker, a name the delivering file binds, a name too long for its outbox service where no formatter runs, a gateway's file already there without its delivery", () => {
		const bare = project();
		const unchanged = tree(bare);
		expect(() => addGateway(bare, { ...SMS, delivers: true })).toThrow(
			"this project has no worker",
		);
		expect(tree(bare)).toEqual(unchanged);
		const dir = project(true);
		addGateway(dir, SMS);
		const before = tree(dir);
		for (const [name, words] of [
			["delivery", "a name the gateway's file binds"],
			["deliveryFlow", "a name the gateway's file binds"],
			[`s${"a".repeat(26)}`, "longer than 26 characters with --delivers"],
		] as const) {
			expect(gatewayOptionsProblem({ ...SMS, name, delivers: true })).toContain(
				words,
			);
			expect(() => addGateway(dir, { ...SMS, name, delivers: true })).toThrow(
				words,
			);
		}
		expect(
			gatewayOptionsProblem({
				...SMS,
				name: `s${"a".repeat(26)}`,
				delivers: true,
				formatted: true,
			}),
		).toBeUndefined();
		expect(() => addGateway(dir, { ...SMS, delivers: true })).toThrow(
			"is there without its delivery",
		);
		expect(tree(dir)).toEqual(before);
	});
	test("--receives: after the gateway its webhook, proving calls under the secret <MODULE>_<NAME>_WEBHOOK_SECRET read at each call; the route POST /<key>/<name> in the module's routes, declared, registered by app.ts; a service staging the text to PERSON, the person the project names, never one the call names, under the delivery id, and its test; the secret in env.ts and .env.example; again, nothing written", () => {
		const dir = project(true);
		const before = tree(dir);
		const result = addGateway(dir, { ...STRIPE, receives: "standard" });
		const module = "backend/src/modules/Order";
		expect(result.written).toEqual([
			".env.example",
			`${module}/gateways/stripe.ts`,
			`${module}/routes.ts`,
			`${module}/services/stripeReceive.test.ts`,
			`${module}/services/stripeReceive.ts`,
		]);
		const after = tree(dir);
		const gateway = after[`${module}/gateways/stripe.ts`];
		expect(gateway).toBe(
			gatewayText("Order", "stripe", "a payments API", "standard"),
		);
		expect(gateway).toContain(
			'export const hook = webhook("Order.stripe", {\n\tscheme: "standard",\n\tsecret: () => Option.getOrUndefined(readConfig(ORDER_STRIPE_WEBHOOK_SECRET)),\n\tlimits,\n});\n',
		);
		expect(gateway).toContain(
			'import * as limits from "../../Journal/limits.ts";',
		);
		expect(after[`${module}/services/stripeReceive.ts`]).toBe(
			receiveServiceText("Order", "stripe", "standard"),
		);
		expect(after[`${module}/services/stripeReceive.ts`]).toContain(
			'const PERSON = "ada";',
		);
		expect(after[`${module}/services/stripeReceive.ts`]).not.toContain(
			"user: Schema",
		);
		expect(after[`${module}/services/stripeReceive.test.ts`]).toContain(
			'{ from: "outside:Order.stripe/acct_1", key: "Order.stripe@msg_1" },',
		);
		expect(after[`${module}/routes.ts`]).toContain(
			'\tapp.register(receive("/order/stripe", stripeHook, orderStripeReceive));\n',
		);
		expect(after[`${module}/routes.ts`]).toContain(
			'import { hook as stripeHook } from "./gateways/stripe.ts";',
		);
		expect(after[`${module}/surfaces.ts`]).toContain(
			'export const stripeReceiveSurface = defineSurface({\n\tname: "POST /order/stripe",\n\tmodule: "Order",\n});',
		);
		expect(after["backend/src/wiring/server/app.ts"]).toContain(
			"registerOrderRoutes(app);",
		);
		expect(after["backend/src/providers/env/env.ts"]).toContain(
			webhookSecretConfig("Order", "stripe").join("\n"),
		);
		expect(after[".env.example"]).toContain("# ORDER_STRIPE_WEBHOOK_SECRET=\n");
		const again = tree(dir);
		const second = addGateway(dir, { ...STRIPE, receives: "standard" });
		expect(second.written).toEqual([]);
		expect(second.insertions.map((each) => each.outcome)).toEqual(
			second.insertions.map(() => "present"),
		);
		expect(tree(dir)).toEqual(again);
		expect(Object.keys(after).length - Object.keys(before).length).toBe(4);
	});

	test("--receives with long names breaks the secret, the route and the landed message as Biome prints them", () => {
		const [module, name] = ["OrderLine", "smsReplyGatewayHook"];
		const secret = "ORDER_LINE_SMS_REPLY_GATEWAY_HOOK_WEBHOOK_SECRET";
		expect(webhookSecretConfig(module, name)).toEqual([
			`export const ${secret} = Config.option(`,
			`\tConfig.Redacted("${secret}"),`,
			");",
		]);
		expect(gatewayText(module, name, "git", "standard")).toContain(
			`\tsecret: () =>\n\t\tOption.getOrUndefined(\n\t\t\treadConfig(${secret}),\n\t\t),\n`,
		);
		const test = receiveTestText(module, name, "standard");
		expect(test).toContain(
			`\tapp.register(\n\t\treceive(\n\t\t\t"/orderLine/${name}",\n\t\t\tproving,\n\t\t\t${name}Receive,\n\t\t),\n\t);\n`,
		);
		expect(test).toContain(
			`\t\t\tmessages: [\n\t\t\t\t{\n\t\t\t\t\tfrom: "outside:${module}.${name}/acct_1",\n\t\t\t\t\tkey: "${module}.${name}@msg_1",\n\t\t\t\t},\n\t\t\t],\n`,
		);
	});

	test("--receives beside --delivers: the gateway written once, its delivery then its webhook after it, both services' files beside", () => {
		const dir = project(true);
		const result = addGateway(dir, {
			...SMS,
			delivers: true,
			receives: "standard",
		});
		const module = "backend/src/modules/Order";
		const file = tree(dir)[`${module}/gateways/sms.ts`] as string;
		expect(file).toBe(
			deliveringGatewayText(
				"Order",
				"sms",
				"an SMS API",
				"role:admin",
				"standard",
			),
		);
		expect(file.match(/export const sms = gateway\(/g)).toHaveLength(1);
		expect(file.indexOf("export const delivery")).toBeLessThan(
			file.indexOf("export const hook"),
		);
		for (const each of ["smsSend", "smsOutbox", "smsReceive"]) {
			expect(result.written).toContain(`${module}/services/${each}.ts`);
		}
	});

	test("--receives stripe and --receives github: the hook names its scheme once; the service takes the publisher's event, decides before it stages and picks what it hands on, addressing a person only as the project named them (Stripe's metadata, GitHub's PERSON), never by an identity the publisher asserts; its test signs as the publisher signs; .env.example names the secret's form", () => {
		const module = "backend/src/modules/Order";
		const cases = [
			[
				"stripe",
				[
					"\t\t\t\t\tSchema.Struct({ user: Schema.optionalKey(Schema.String) }),",
					'\t\t\tif (type !== "payment_intent.succeeded" || !object.id || !user) return;',
				],
				[
					`\t\t\t\t\t"stripe-signature": \`t=\${seconds},v1=\${signature}\`,`,
					'{ from: "outside:Order.stripe/stripe", key: "Order.stripe@evt_1" }',
				],
				"the endpoint's signing secret as Stripe shows it",
			],
			[
				"github",
				[
					'const PERSON = "ada";',
					'\t\t\tif (action !== "opened" || issue === undefined) return;',
				],
				[
					`\t\t\t\t\t"x-hub-signature-256": \`sha256=\${signature}\`,`,
					`{ from: "outside:Order.stripe/github", key: \`Order.stripe@\${digest}\` }`,
				],
				"the secret given the hook on GitHub",
			],
		] as const;
		for (const [scheme, service, test, secret] of cases) {
			const dir = project(true);
			addGateway(dir, { ...STRIPE, receives: scheme });
			const after = tree(dir);
			const gateway = after[`${module}/gateways/stripe.ts`] as string;
			expect(gateway).toBe(
				gatewayText("Order", "stripe", "a payments API", scheme),
			);
			expect(gateway.match(/scheme: /g)).toEqual(["scheme: "]);
			expect(gateway).toContain(`\tscheme: "${scheme}",\n`);
			const text = after[`${module}/services/stripeReceive.ts`] as string;
			expect(text).toBe(receiveServiceText("Order", "stripe", scheme));
			for (const line of service) expect(text).toContain(line);
			expect(text).not.toMatch(/login|repository: /);
			expect(text).toContain(
				`\t\t\tSchema.withDecodingDefaultKey(Effect.succeed("${scheme}")),`,
			);
			expect(text.indexOf("return;")).toBeGreaterThan(0);
			expect(text.indexOf("return;")).toBeLessThan(
				text.indexOf("stageMessage(`"),
			);
			const signed = after[`${module}/services/stripeReceive.test.ts`];
			for (const line of test) expect(signed).toContain(line);
			expect(signed).not.toContain("webhook-signature");
			expect(after[".env.example"]).toContain(secret);
		}
	});

	test("--receives refused, nothing written: a project keeping no journal, a name the receiving file binds, a gateway's file already there without its webhook, a route another surface declares", () => {
		const bare = project();
		const unchanged = tree(bare);
		expect(() => addGateway(bare, { ...STRIPE, receives: "standard" })).toThrow(
			"this project keeps no journal",
		);
		expect(tree(bare)).toEqual(unchanged);
		const dir = project(true);
		addGateway(dir, STRIPE);
		const before = tree(dir);
		for (const name of ["hook", "webhook", "limits"]) {
			expect(() =>
				addGateway(dir, { ...STRIPE, name, receives: "standard" }),
			).toThrow("a name the gateway's file binds");
		}
		expect(() =>
			addGateway(dir, {
				...STRIPE,
				name: `s${"a".repeat(25)}`,
				receives: "standard",
			}),
		).toThrow("longer than 25 characters with --receives");
		expect(() => addGateway(dir, { ...STRIPE, receives: "standard" })).toThrow(
			"is there without its webhook",
		);
		expect(tree(dir)).toEqual(before);
		const taken = project(true);
		addSurface(taken, {
			module: "Order",
			name: "paid",
			binding: "http",
			method: "post",
			path: "/order/stripe",
		});
		const held = tree(taken);
		expect(() =>
			addGateway(taken, { ...STRIPE, receives: "standard" }),
		).toThrow("the route POST /order/stripe is refused");
		expect(tree(taken)).toEqual(held);
	});

	test("--mcp: a gateway calling its server's tools through mcpCall, its URL and token read from env.ts at each call; a service for each tool, asking the module's mayCall<Name>, which rule.ts gains, its test, and its live test holding it to what the server lists; .env.example names both; the MCP client in backend/package.json at @psytogen/runtime's pin; again, nothing written; refused where nothing can hold it", () => {
		const dir = project(true);
		const bare = tree(dir);
		expect(() => addGateway(dir, { ...WIKI, mcp: ["search_pages"] })).toThrow(
			"add gateway --mcp is refused, nothing written: this project has no live run (vitest.live.config.ts), where each tool is held to what its server lists; psytogen add agent-type <Module>.<name> writes it with the project's models",
		);
		expect(tree(dir)).toEqual(bare);
		addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		const before = tree(dir);
		const result = addGateway(dir, {
			...WIKI,
			mcp: ["search_pages", "read-page"],
		});
		const after = tree(dir);
		expect(mcpServiceName("wiki", "read-page")).toBe("wikiReadPage");
		expect(after[gatewayPath("Order", "wiki")]).toBe(
			mcpGatewayText("Order", "wiki", WIKI.reaches),
		);
		for (const tool of ["search_pages", "read-page"]) {
			const service = mcpServiceName("wiki", tool);
			expect(after[`backend/src/modules/Order/services/${service}.ts`]).toBe(
				mcpServiceText("wiki", tool, WIKI.reaches),
			);
			expect(
				after[`backend/src/modules/Order/services/${service}.test.ts`],
			).toBe(mcpServiceTestText("wiki", tool, true));
			expect(after[`backend/test/live/Order.${service}.test.ts`]).toBe(
				mcpLiveTestText("Order", "wiki", tool),
			);
		}
		expect(after["backend/src/modules/Order/gateways/wiki.ts"]).toContain(
			'mcpCall(server, "Order.wiki", tool, input)',
		);
		expect(after["backend/src/providers/env/env.ts"]).toContain(
			'export const ORDER_WIKI_MCP_URL = Config.Redacted("ORDER_WIKI_MCP_URL");',
		);
		expect(after["backend/src/providers/env/env.ts"]).toContain(
			'Config.option(\n\tConfig.Redacted("ORDER_WIKI_MCP_TOKEN"),\n);',
		);
		expect(after["backend/src/modules/Order/rule.ts"]).toContain(
			"export const mayCallWiki = rule(signedIn);",
		);
		expect(after[".env.example"]).toContain("# ORDER_WIKI_MCP_URL=");
		expect(after[".env.example"]).toContain("# ORDER_WIKI_MCP_TOKEN=");
		const runtime = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "..", "runtime", "package.json"),
				"utf8",
			),
		);
		expect(runtime.peerDependencies[MCP_CLIENT_PACKAGE]).toBe(MCP_VERSION);
		expect(result.dependencies).toEqual([
			`${MCP_CLIENT_PACKAGE}@${MCP_VERSION}`,
		]);
		expect(
			JSON.parse(after["backend/package.json"] ?? "{}").dependencies[
				MCP_CLIENT_PACKAGE
			],
		).toBe(MCP_VERSION);
		const changed = Object.keys(after).filter(
			(path) => before[path] !== after[path],
		);
		expect(changed.sort()).toEqual(
			[
				".env.example",
				"backend/package.json",
				"backend/src/modules/Order/gateways/wiki.ts",
				"backend/src/modules/Order/rule.ts",
				"backend/src/modules/Order/services/wikiReadPage.test.ts",
				"backend/src/modules/Order/services/wikiReadPage.ts",
				"backend/src/modules/Order/services/wikiSearchPages.test.ts",
				"backend/src/modules/Order/services/wikiSearchPages.ts",
				"backend/src/providers/env/env.ts",
				"backend/test/live/Order.wikiReadPage.test.ts",
				"backend/test/live/Order.wikiSearchPages.test.ts",
			].sort(),
		);
		expect(result.written.length).toBeGreaterThan(0);
		const again = addGateway(dir, { ...WIKI, mcp: ["search_pages"] });
		expect(again.written).toEqual([]);
		expect(again.dependencies).toBeUndefined();
		expect(tree(dir)).toEqual(after);
		addGateway(dir, RATES);
		const held = tree(dir);
		expect(() => addGateway(dir, { ...RATES, mcp: ["search"] })).toThrow(
			"add gateway --mcp is refused, nothing written: backend/src/modules/Order/gateways/rates.ts is there, not calling mcpCall(server, …); it is a gateway of another form, so name this one otherwise",
		);
		expect(tree(dir)).toEqual(held);
	});

	test("--mcp refused before anything is read: no tool, a tool's name not a server's, a service name too long, two tools of one service, the name its file binds, beside --delivers or --receives", () => {
		const problem = (mcp: string[], more = {}) =>
			gatewayOptionsProblem({ ...WIKI, mcp, ...more });
		expect(problem([])).toBe(
			"--mcp needs a tool's name, as its server lists it",
		);
		expect(problem(["1st"])).toContain('the tool "1st" is refused');
		expect(problem(["a".repeat(40)])).toContain("is longer than 32 characters");
		expect(problem(["read_page", "read-page"])).toBe(
			"--mcp names two tools whose service is wikiReadPage: name each tool once",
		);
		expect(problem(["x"], { name: "server" })).toContain(
			'the gateway name "server" is refused with --mcp',
		);
		expect(problem(["x"], { delivers: true })).toContain(
			"--mcp is refused with --delivers or --receives",
		);
		expect(problem(["search_pages"])).toBeUndefined();
	});
});
