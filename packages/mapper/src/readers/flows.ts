import { posix } from "node:path";
import { BACKEND_LAYOUT, placeInModules, placeUnder } from "../layout.js";
import type { Whose } from "../marks.js";
import type {
	FlowOffer,
	FlowSighting,
	RepositorySighting,
	ServiceOffer,
	ServiceSighting,
	Unlisted,
} from "../reading.js";
import {
	AGENT_TYPE_ASK,
	GATE,
	type ReadDependency,
	type Step,
} from "../steps.js";
import { KEYED } from "../text.js";
import { compareText, normalisePath } from "../tree.js";
import {
	AGENT_TYPE_ACCESS,
	type AgentTypeMemoryRead,
	type Ask,
	type FlowInput,
	isWaitAnswer,
	MESSAGE_WAIT,
	type MigrationWay,
	MOST_REQUEST_PEOPLE,
	RENEW_WAIT,
	REQUEST_WAIT,
	type WaitRule,
} from "../vocabulary.js";
import { FLOW_PACKAGE } from "./flow-calls.js";
import { MarkReader } from "./marks.js";
import { localBinding } from "./origin.js";
import type { UnreadText } from "./prisma.js";
import {
	importCandidates,
	importedFile,
	type ParseFile,
	type Reading,
	relativeImport,
	TEST_FILE,
} from "./shapes.js";
import { codeText } from "./steps.js";
import {
	constsOf,
	isFile,
	isNode,
	listFiles,
	parse,
	RUNTIME,
	type Source,
	unwrap as unwrapped,
} from "./syntax.js";
import { firstLineOf, topLevelCallee } from "./walk.js";

// biome-ignore lint/suspicious/noExplicitAny: oxc's tree, read by its shape
export type N = any;
type ReadStep = Step<ReadDependency>;

const OPS = ["step", "wait", "waitFor", "guard", "askUntil"];

class Outside extends Error {
	constructor(readonly at?: { file: string; text: string }) {
		super();
	}
}
const outside = (): never => {
	throw new Outside();
};

export const unwrap = (n: N): N => unwrapped(n);
const isFunction = (n: N) =>
	n?.type === "ArrowFunctionExpression" || n?.type === "FunctionExpression";
function visit(n: N, f: (n: N) => boolean): void {
	if (!f(n)) return;
	for (const [k, v] of Object.entries(n)) {
		if (k === "parent") continue;
		if (Array.isArray(v)) for (const x of v) isNode(x) && visit(x, f);
		else if (isNode(v)) visit(v, f);
	}
}
const propertyOf = (obj: N, key: string): N =>
	unwrap(obj)?.type === "ObjectExpression"
		? unwrap(obj).properties.find(
				(p: N) =>
					p.type === "Property" &&
					!p.computed &&
					(p.key.name ?? p.key.value) === key,
			)
		: undefined;
export const prop = (obj: N, key: string): N => propertyOf(obj, key)?.value;
const member = (n: N, object: string, property: string) =>
	n?.type === "CallExpression" &&
	n.callee.type === "MemberExpression" &&
	n.callee.object?.name === object &&
	n.callee.property?.name === property;

function namesOnly(n: N, name: string): boolean {
	let only = true;
	visit(n, (x) => {
		if (!only) return false;
		if (x.type === "MemberExpression" && !x.computed) {
			only = namesOnly(x.object, name);
			return false;
		}
		if (x.type === "Property" && !x.computed) {
			only = namesOnly(x.value, name);
			return false;
		}
		if (x.type === "Identifier") {
			only = x.name === name;
			return false;
		}
		return true;
	});
	return only;
}

export class FlowFile {
	readonly engine = new Map<string, string>();
	readonly runtime = new Map<string, string>();
	readonly effect = new Map<string, string>();
	readonly consts: Map<string, N>;
	readonly taken = new Set<number>();
	given: { fn: N; name: string } | undefined;
	plain: Source;
	constructor(
		readonly s: Source,
		readonly known: (file: string) => boolean,
	) {
		for (const st of s.program.body as N[]) {
			const into =
				st.type !== "ImportDeclaration" || st.importKind === "type"
					? undefined
					: st.source.value === FLOW_PACKAGE.package
						? this.engine
						: st.source.value === RUNTIME
							? this.runtime
							: st.source.value === "effect"
								? this.effect
								: undefined;
			if (into !== undefined)
				for (const sp of st.specifiers)
					if (sp.type === "ImportSpecifier" && sp.importKind !== "type")
						into.set(sp.local.name, sp.imported.name);
		}
		this.consts = constsOf(s);
		this.plain = s;
	}
	outside(n: N): never {
		throw new Outside(
			isNode(n)
				? { file: this.s.file, text: firstLineOf(this.s, n) }
				: undefined,
		);
	}
	isAgentType(n: N): boolean {
		return this.calls(n, "agentType");
	}
	calls(n: N, name: string): boolean {
		return (
			n?.type === "CallExpression" &&
			n.callee.type === "Identifier" &&
			this.runtime.get(n.callee.name) === name
		);
	}
	op(n: N): string | undefined {
		if (n?.type !== "CallExpression") return undefined;
		const callee = topLevelCallee(this.s, n);
		if (callee !== undefined) return this.engine.get(callee);
		return this.own(n) ? "waitFor" : undefined;
	}
	own(call: N): boolean {
		const callee = unwrap(call.callee);
		const given = this.given;
		if (
			given === undefined ||
			callee?.type !== "Identifier" ||
			callee.name !== given.name
		)
			return false;
		const bound = localBinding(this.s, callee.name, callee);
		return (
			bound?.kind === "parameter" && bound.fn === given.fn && bound.index === 1
		);
	}
	text(n: N, left?: N): string {
		return typeof n?.start === "number"
			? codeText(this.plain, n, left)
			: outside();
	}
	shape(n: N): { name: string; text: string } {
		const named = unwrap(n);
		const init =
			named?.type === "Identifier"
				? unwrap(this.consts.get(named.name))
				: undefined;
		const callee = init?.type === "CallExpression" ? init.callee : undefined;
		const schema =
			callee?.type === "MemberExpression" &&
			!callee.computed &&
			callee.object?.type === "Identifier" &&
			this.effect.get(callee.object.name) === "Schema" &&
			callee.property?.name === "Struct"
				? callee.object.name
				: undefined;
		return schema !== undefined && namesOnly(init, schema)
			? { name: named.name, text: this.text(init) }
			: this.outside(n);
	}
	held(n: N): N {
		n = unwrap(n);
		return n?.type === "Identifier" && this.consts.has(n.name)
			? unwrap(this.consts.get(n.name))
			: n;
	}
	str(n: N): string | undefined {
		n = this.held(n);
		if (n?.type === "Literal" && typeof n.value === "string") return n.value;
		return n?.type === "TemplateLiteral" && n.expressions.length === 0
			? n.quasis[0].value.cooked
			: undefined;
	}
	name(n: N): string {
		return this.str(n) ?? this.outside(n);
	}
	keyed(n: N, said: N): string {
		const name = this.name(n);
		const options = unwrap(said);
		if (
			options !== undefined &&
			(options.type !== "ObjectExpression" ||
				options.properties.some(
					(p: N) => p.type === "SpreadElement" || p.computed,
				))
		)
			return this.outside(said);
		return prop(said, "key") === undefined ? name : `${name}${KEYED}`;
	}
	num(n: N): number | undefined {
		n = this.held(n);
		return n?.type === "Literal" && typeof n.value === "number"
			? n.value
			: undefined;
	}
	imported(n: N): ReadDependency | undefined {
		const at =
			n?.type === "Identifier"
				? relativeImport(this.s, n.name, this.known)
				: undefined;
		return at && { name: at.name, file: at.file };
	}
}

class Body {
	readonly opens = new Set<string>();
	readonly asks: Ask[] = [];
	readonly runs: ReadDependency[] = [];
	readonly roles: N[] = [];
	constructor(
		readonly f: FlowFile,
		readonly flow: string,
		readonly parseFile: ParseFile,
	) {}

	statements(list: N[]): ReadStep[] {
		return list.flatMap((st) => this.statement(st));
	}

	statement(st: N): ReadStep[] {
		try {
			return this.stepsOf(st);
		} catch (error) {
			if (error instanceof Outside && error.at === undefined)
				return this.f.outside(st);
			throw error;
		}
	}

	stepsOf(st: N): ReadStep[] {
		const f = this.f;
		switch (st.type) {
			case "BlockStatement":
				return this.statements(st.body);
			case "IfStatement": {
				const before = this.yields(st.test);
				const then = this.statement(st.consequent);
				const other = st.alternate ? this.statement(st.alternate) : [];
				if (then.length === 0 && other.length === 0) return before;
				return [
					...before,
					{
						kind: "branch",
						when: f.text(st.test),
						steps: then,
						...(other.length ? { else: other } : {}),
					},
				];
			}
			case "ForOfStatement": {
				const steps = this.statement(st.body);
				if (steps.length === 0) return [];
				const of = f
					.text({ start: st.start, end: st.body.start })
					.replace(/^for ?\(|\)$/g, "");
				return [{ kind: "each", of, steps }];
			}
			case "ReturnStatement": {
				if (!st.argument) return [{ kind: "answer", text: "undefined" }];
				const arg = unwrap(st.argument);
				const steps = this.expression(arg);
				const text =
					arg.type === "YieldExpression" && arg.delegate
						? (() => {
								const c = this.piped(arg.argument).base;
								return `${f.text(c.callee)}(${c.arguments[0] ? f.text(c.arguments[0]) : ""}, …)`;
							})()
						: f.text(arg);
				return [...steps, { kind: "answer", text }];
			}
			case "ExpressionStatement":
				return this.expression(st.expression);
			case "VariableDeclaration":
				return st.declarations.flatMap((d: N) =>
					d.init ? this.expression(d.init) : [],
				);
			default:
				return outside();
		}
	}

	expression(e: N): ReadStep[] {
		e = unwrap(e);
		if (
			e.type === "ConditionalExpression" &&
			(this.has(e.consequent) || this.has(e.alternate))
		) {
			const then = this.expression(e.consequent);
			const other = this.expression(e.alternate);
			return [
				...this.yields(e.test),
				{
					kind: "branch",
					when: this.f.text(e.test),
					steps: then,
					...(other.length ? { else: other } : {}),
				},
			];
		}
		return this.yields(e);
	}

	has(e: N): boolean {
		let found = false;
		visit(e, (n) => {
			if (isFunction(n)) return false;
			if (n.type === "YieldExpression") found = true;
			return !found;
		});
		return found;
	}

	yields(e: N): ReadStep[] {
		const out: ReadStep[] = [];
		visit(e, (n) => {
			if (isFunction(n)) return false;
			if (
				(n.type === "LogicalExpression" ||
					n.type === "ChainExpression" ||
					(n.type === "AssignmentExpression" && n.operator !== "=")) &&
				this.has(n)
			)
				outside();
			if (n.type !== "YieldExpression") return true;
			if (!n.delegate) outside();
			out.push(...this.yielded(n.argument));
			return false;
		});
		return out;
	}

	piped(e: N): { base: N; pipes: N[] } {
		e = unwrap(e);
		return e.type === "CallExpression" &&
			e.callee.type === "MemberExpression" &&
			e.callee.property.name === "pipe"
			? { base: unwrap(e.callee.object), pipes: e.arguments }
			: { base: e, pipes: [] };
	}

	yielded(arg: N): ReadStep[] {
		const f = this.f;
		const { base, pipes } = this.piped(arg);
		if (base.type === "Identifier" && f.engine.get(base.name) === "FlowContext")
			return [];
		const op = f.op(base);
		if (op === undefined || !OPS.includes(op)) return outside();
		if (op === "waitFor" && !f.own(base)) return outside();
		f.taken.add(base.start);
		if (base.arguments.some((a: N) => this.has(a))) outside();
		const [first, second, third] = base.arguments;
		const name =
			op === "waitFor" || op === "guard"
				? f.name(first)
				: f.keyed(first, third);
		const own: ReadStep[] = [];
		if (op === "step") {
			const ran = unwrap(second);
			own.push({
				kind: "step",
				name,
				steps: this.run(ran),
				...(third ? { options: f.text(third) } : {}),
				...this.whose(
					f.op(ran) === "inStep"
						? ran.arguments[3]
						: member(ran, "Effect", "succeed")
							? ran.arguments[0]
							: undefined,
				),
			});
		} else if (op === "wait") {
			own.push({ kind: "timer", name, text: f.text(base) });
		} else if (op === "waitFor" || op === "guard") {
			this.opens.add(name);
			own.push({
				kind: op === "guard" ? "guard" : "wait",
				name,
				text: f.text(base),
			});
			const or = op === "waitFor" ? prop(second, "or") : undefined;
			if (or !== undefined) {
				if (unwrap(or).type !== "ArrayExpression") outside();
				for (const o of unwrap(or).elements) this.opens.add(f.name(o));
			}
		} else {
			const tools = prop(third, "tools");
			const shape = prop(third, "shape");
			const turns = f.num(prop(third, "turns"));
			this.asks.push({ name, ...(turns === undefined ? {} : { turns }) });
			own.push({
				kind: "ask",
				name,
				text: f.text(base, propertyOf(third, "whose")),
				model: f.text(second),
				...(tools ? { tools: f.text(tools) } : {}),
				...(shape ? { shape: f.shape(shape) } : {}),
				...this.whose(third),
			});
		}
		for (const p of pipes) {
			const c = unwrap(p);
			const handler = member(c, "Effect", "catchTag")
				? unwrap(c.arguments[1])
				: undefined;
			const value =
				isFunction(handler) && member(unwrap(handler.body), "Effect", "succeed")
					? unwrap(handler.body).arguments[0]
					: undefined;
			if (value === undefined) outside();
			own.push({
				kind: "branch",
				when: `${name} fails ${f.name(c.arguments[0])}`,
				steps: [{ kind: "value", text: f.text(value) }],
			});
		}
		return own;
	}

	sharesWhose(said: N): boolean {
		const object = unwrap(said);
		const shared: N[] =
			object?.type === "ObjectExpression"
				? object.properties
						.filter((p: N) => p.type === "SpreadElement")
						.map((p: N) => p.argument)
				: [object];
		return shared.some((n) => {
			const init =
				importedConst(this.f, unwrap(n), this.parseFile)?.init ??
				this.f.held(n);
			return (
				init !== object &&
				(prop(init, "whose") !== undefined || this.sharesWhose(init))
			);
		});
	}

	whose(said: N): { whose?: Whose } {
		const given = prop(said, "whose");
		if (given === undefined)
			return this.sharesWhose(said) ? this.f.outside(said) : {};
		return {
			whose:
				this.f.str(given) === "starter"
					? { of: "starter" }
					: { named: this.f.text(given) },
		};
	}

	run(e: N): ReadStep[] {
		const f = this.f;
		if (f.op(e) === "inStep") {
			f.taken.add(e.start);
			const service = f.imported(e.arguments[0]);
			if (service === undefined || !saysWhose(e.arguments[3]))
				return f.outside(e);
			this.runs.push(service);
			this.roles.push(e.arguments[2]);
			return [{ kind: "service", ...service, text: f.text(e, e.arguments[3]) }];
		}
		if (member(e, "Effect", "succeed"))
			return [
				{
					kind: "answer",
					text: e.arguments[0]
						? f.text(e.arguments[0], propertyOf(e.arguments[0], "whose"))
						: "undefined",
				},
			];
		if (f.op(e) === "continueAs")
			return [{ kind: "continue", flow: this.flow, text: f.text(e) }];
		return [{ kind: "inline", text: f.text(e) }];
	}
}

const saysWhose = (said: N): boolean =>
	said === undefined ||
	(said.type === "ObjectExpression" &&
		said.properties.length === 1 &&
		prop(said, "whose") !== undefined);

function reExported(
	parseFile: ParseFile,
	known: (file: string) => boolean,
	at: ReadDependency,
): ReadDependency {
	for (const st of parseFile(at.file).program.body as N[]) {
		const sp =
			st.type === "ExportNamedDeclaration" && st.source
				? st.specifiers.find((x: N) => x.exported.name === at.name)
				: undefined;
		if (sp === undefined) continue;
		const file = importCandidates(at.file, st.source.value).find(known);
		if (file !== undefined) return { name: sp.local.name, file };
	}
	return at;
}

function importedConst(
	f: FlowFile,
	n: N,
	parseFile: ParseFile,
): { file: FlowFile; init: N } | undefined {
	const at = f.imported(n);
	if (at === undefined) return undefined;
	const file = new FlowFile(parseFile(at.file), f.known);
	return { file, init: unwrap(file.consts.get(at.name)) };
}

function offersOf(
	f: FlowFile,
	tools: N,
	parseFile: ParseFile,
	roles: N[],
): { offers: FlowOffer[]; files: FlowFile[] } {
	const { file: tf, init: list } =
		importedConst(f, tools, parseFile) ?? f.outside(tools);
	if (list?.type !== "ArrayExpression") return f.outside(tools);
	const toolName = (file: FlowFile, n: N): string =>
		file.op(unwrap(n)) === "tool"
			? file.name(prop(unwrap(n).arguments[0], "name"))
			: file.outside(n);
	const offers = list.elements.map((el: N): FlowOffer => {
		const given = unwrap(el);
		const e = tf.calls(given, "gatedTool") ? unwrap(given.arguments[0]) : given;
		if (tf.op(e) === "agentTool") {
			const service = tf.imported(e.arguments[0]) ?? tf.outside(e);
			roles.push(e.arguments[1]);
			const approval = unwrap(prop(e.arguments[2], "approval"))?.value;
			return typeof approval === "boolean" ? { ...service, approval } : service;
		}
		if (e?.type !== "Identifier") return tf.outside(e);
		const there = importedConst(tf, e, parseFile);
		return there === undefined
			? toolName(tf, tf.consts.get(e.name))
			: toolName(there.file, there.init);
	});
	return { offers: sortedOffers(offers), files: [tf] };
}

function sortedOffers(offers: FlowOffer[]): FlowOffer[] {
	const key = (o: FlowOffer) =>
		typeof o === "string" ? [o, ""] : [o.name, "file" in o ? o.file : ""];
	return offers.sort(
		(a, b) =>
			compareText(key(a)[0] as string, key(b)[0] as string) ||
			compareText(key(a)[1] as string, key(b)[1] as string),
	);
}

export function filesNamed(file: FlowFile, list: N): Set<string> {
	const files = new Set<string>();
	const read = new Set<N>();
	const take = (from: N) => {
		if (!isNode(from) || read.has(from)) return;
		read.add(from);
		visit(from, (n) => {
			if (n.type !== "Identifier") return true;
			const at = importedFile(file.s, n.name, file.known);
			if (at !== undefined) files.add(at);
			else take(file.consts.get(n.name));
			return true;
		});
	};
	take(list);
	return files;
}

export function unlistedOf(
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
): (
	file: string,
	module: string,
	list: "flows" | "facts",
) => Unlisted | undefined {
	const at = `${server}/${BACKEND_LAYOUT.registrations}`;
	if (!known(at)) return () => undefined;
	const registrations = new FlowFile(parseFile(at), known);
	const listed = filesNamed(
		registrations,
		registrations.consts.get("registrations"),
	);
	return (file, module, list) => {
		const by = `${module}/${placeUnder("registration", "module")}`;
		const own = known(by) ? new FlowFile(parseFile(by), known) : undefined;
		const given = own && prop(own.consts.get("registration"), list);
		if (own === undefined || !filesNamed(own, given).has(file))
			return { by, list };
		return listed.has(by) ? undefined : { by: at, list: "registrations" };
	};
}

const capOf = (file: FlowFile, n: N): number | string =>
	file.num(n) ?? file.str(n) ?? file.text(n);

function limitsOf(
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
): {
	capsOf: (name: string) => Record<string, number | string> | undefined;
	strays: (names: ReadonlySet<string>) => UnreadText[];
} {
	const at = `${server}/${BACKEND_LAYOUT.limits}`;
	if (!known(at)) return { capsOf: () => undefined, strays: () => [] };
	const file = new FlowFile(parseFile(at), known);
	const plain = (p: N) => p.type === "Property" && !p.computed;
	const strays = (names: ReadonlySet<string>) =>
		(unwrap(file.consts.get("FLOWS"))?.properties ?? [])
			.filter(
				(p: N) =>
					!plain(p) ||
					!names.has(p.key.name ?? p.key.value) ||
					!unwrap(p.value).properties?.every(plain),
			)
			.map(
				(p: N): UnreadText => ({
					file: at,
					text: firstLineOf(file.s, p),
					form: "caps",
				}),
			);
	const capsOf = (name: string) => {
		const entry = unwrap(prop(file.consts.get("FLOWS"), name));
		if (entry?.type !== "ObjectExpression" || entry.properties.length === 0)
			return undefined;
		const limits: Record<string, number | string> = {};
		for (const p of entry.properties) {
			if (!plain(p)) return undefined;
			limits[p.key.name ?? p.key.value] = capOf(file, p.value);
		}
		return limits;
	};
	return { capsOf, strays };
}

const SERVER_LIMITS = new Set([
	"ACCOUNT_REQUESTS",
	"ADDRESS_REQUESTS",
	"FOLLOW_TIME",
	"MAX_PARAM_LENGTH",
	"MOST_FOLLOWS",
	"REQUEST_TIMEOUT",
	"REQUEST_WINDOW",
]);

export function readProjectLimits(
	root: string,
	service: string,
): Record<string, number | string> | undefined {
	const known = (file: string) => isFile(root, file);
	const server = normalisePath(
		posix.join(service, placeUnder("source", "service")),
	);
	const limits: Record<string, number | string> = {};
	const take = (at: string, taken: (name: string) => boolean) => {
		if (!known(at)) return;
		const file = new FlowFile(parse(root, at), known);
		for (const st of file.s.program.body as N[])
			if (
				st.type === "ExportNamedDeclaration" &&
				st.declaration?.kind === "const"
			)
				for (const v of st.declaration.declarations)
					if (
						v.id.type === "Identifier" &&
						v.init &&
						taken(v.id.name) &&
						!isFunction(unwrap(v.init))
					)
						limits[v.id.name] = capOf(file, v.init);
	};
	take(
		`${server}/${BACKEND_LAYOUT.limits}`,
		(name) => name !== "NONE" && name !== "FLOWS",
	);
	take(`${server}/${BACKEND_LAYOUT.server}`, (name) => SERVER_LIMITS.has(name));
	return Object.keys(limits).length === 0 ? undefined : limits;
}

function readFlowFile(
	s: Source,
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
	unread: UnreadText[],
): FlowSighting & {
	steps: ReadStep[];
	runs: ReadDependency[];
	roles: ReadDependency[];
} {
	const f = new FlowFile(s, known);
	const def = unwrap(f.consts.get("definition"));
	if (def?.type !== "ArrowFunctionExpression") return f.outside(def);
	let expr = def.body;
	if (expr.type === "BlockStatement") {
		const ret = expr.body.find((st: N) => st.type === "ReturnStatement");
		expr = ret?.argument;
	}
	expr = unwrap(expr);
	if (f.isAgentType(expr))
		return readAgentType(f, def, expr, server, parseFile, known, unread);
	let tools: N;
	if (f.op(expr) === "priced") expr = unwrap(expr.arguments[0]);
	if (f.op(expr) === "offer") {
		tools = expr.arguments[1];
		expr = unwrap(expr.arguments[0]);
	}
	if (f.op(expr) !== "flow") return f.outside(expr);
	const [nameArg, bodyArg, optionsArg] = expr.arguments;
	const name = f.name(nameArg);
	const given = bodyArg?.params?.[1];
	if (given !== undefined) {
		const [waitFor, ...rest] = given.properties ?? [];
		if (
			given.type !== "ObjectPattern" ||
			rest.length > 0 ||
			!waitFor?.shorthand ||
			waitFor.key.name !== "waitFor"
		)
			f.outside(given);
		f.given = { fn: bodyArg, name: waitFor.value.name };
	}
	const gen = isFunction(bodyArg) ? unwrap(bodyArg.body) : undefined;
	const fn = member(gen, "Effect", "gen") ? gen.arguments[0] : undefined;
	if (!fn?.generator) return f.outside(bodyArg);
	capsHanded(f, def, name, server, "flow");
	const options = unwrap(optionsArg);
	const listed = unwrap(prop(options, "waits"));
	if (options !== undefined && options.type !== "ObjectExpression")
		f.outside(options);
	const spread = options?.properties.find(
		(p: N) => p.type !== "Property" || p.computed,
	);
	if (spread !== undefined) f.outside(spread);
	if (listed !== undefined && listed.type !== "ObjectExpression")
		f.outside(propertyOf(options, "waits"));
	const stated = prop(options, "version");
	const version: string | undefined =
		stated === undefined
			? undefined
			: stated.type === "Literal" &&
					typeof stated.value === "string" &&
					stated.value !== ""
				? stated.value
				: f.outside(propertyOf(options, "version"));
	const listedOn = unwrap(prop(options, "on"));
	const on: string[] | undefined =
		listedOn === undefined
			? undefined
			: listedOn.type === "ArrayExpression" &&
					listedOn.elements.length > 0 &&
					listedOn.elements.every(
						(e: N) =>
							unwrap(e)?.type === "Literal" &&
							typeof unwrap(e).value === "string" &&
							unwrap(e).value !== "",
					)
				? listedOn.elements.map((e: N) => unwrap(e).value as string)
				: f.outside(propertyOf(options, "on"));
	if (on !== undefined && new Set(on).size !== on.length)
		f.outside(propertyOf(options, "on"));
	const personal = new MarkReader(s, known, parseFile);
	const marks = personal.read(f.held(prop(options, "input")), {
		of: "starter",
	});
	const payloads = (listed?.properties ?? []).map((w: N) =>
		personal.read(f.held(prop(w.value, "payload")), { of: "sender" }, w),
	);
	f.plain = personal.plain;
	const input = inputOf(f, expr, options, on !== undefined, parseFile);
	const migrations = migrationsOf(f, options, parseFile, unread);
	const waits: Record<string, WaitRule> = {};
	for (const [i, w] of (listed?.properties ?? []).entries()) {
		if (w.computed) f.outside(w);
		const answer = f.str(prop(w.value, "answer"));
		if (!isWaitAnswer(answer)) return f.outside(w);
		const named = w.key.name ?? w.key.value;
		if (named === MESSAGE_WAIT && answer !== "flow") return f.outside(w);
		const written = unwrap(prop(w.value, "payload"));
		const payload =
			written?.type === "Identifier" && f.consts.has(written.name)
				? f.consts.get(written.name)
				: written;
		waits[named] = {
			answer,
			...(payload === undefined ? {} : { payload: f.text(payload) }),
			...(payloads[i] === undefined ? {} : { marks: payloads[i] }),
		};
	}
	unread.push(...personal.unread);
	const body = new Body(f, name, parseFile);
	const may = unwrap(prop(options, "may"));
	const gate: ReadStep[] =
		may === undefined
			? []
			: [
					{
						kind: "step",
						name: GATE.name,
						steps: body.run(
							isFunction(may) && f.op(unwrap(may.body)) === "inStep"
								? unwrap(may.body)
								: f.outside(propertyOf(options, "may")),
						),
						options: GATE.options,
					},
				];
	const steps = body.statements(fn.body.body);
	if (steps.length === 0) steps.push({ kind: "answer", text: "undefined" });
	steps.unshift(...gate);
	const roles: N[] = [...body.roles];
	const offered =
		tools === undefined ? undefined : offersOf(f, tools, parseFile, roles);
	const starts = new Set<string>();
	for (const file of [f, ...(offered?.files ?? [])])
		visit(file.s.program, (n) => {
			const op = file.op(n);
			if (
				op === "ask" ||
				((op === "inStep" || OPS.includes(op ?? "")) &&
					!file.taken.has(n.start))
			)
				file.outside(n);
			if (op === "continueAs") starts.add(name);
			if (op === "started") starts.add(startedName(file, n, name, parseFile));
			return true;
		});
	const models = [...f.engine.values()].includes("routed")
		? modelNames(server, parseFile, known)
		: [];
	const asks = [
		...new Map(body.asks.map((a) => [`${a.name}\u0000${a.turns}`, a])).values(),
	].sort(
		(a, b) => compareText(a.name, b.name) || (a.turns ?? 0) - (b.turns ?? 0),
	);
	const roleFiles = roles
		.filter(
			(r) =>
				r !== undefined && !(r.type === "Identifier" && r.name === "undefined"),
		)
		.map((r) => reExported(parseFile, known, f.imported(r) ?? f.outside(r)));
	return {
		name,
		file: s.file,
		...(version === undefined ? {} : { version }),
		input,
		...(marks === undefined ? {} : { marks }),
		...(migrations === undefined ? {} : { migrations }),
		waits,
		opens: [...body.opens].sort(compareText),
		...(asks.length ? { asks } : {}),
		...(offered?.offers.length ? { offers: offered.offers } : {}),
		...(starts.size ? { starts: [...starts].sort(compareText) } : {}),
		...(on === undefined ? {} : { on }),
		...(models.length ? { models } : {}),
		steps,
		runs: [
			...body.runs,
			...(offered?.offers ?? []).filter(
				(o): o is ServiceOffer => typeof o !== "string" && "file" in o,
			),
		],
		roles: roleFiles,
	};
}

function capsHanded(
	f: FlowFile,
	def: N,
	name: string,
	server: string,
	kind: "flow" | "agentType",
): string | undefined {
	const param = def.params[1];
	if (param === undefined) return undefined;
	const limit = (n: N, named: string) => {
		const at = f.imported(unwrap(n));
		return (
			at?.name === named && at.file === `${server}/${BACKEND_LAYOUT.limits}`
		);
	};
	const entry = (n: N) =>
		n?.type === "MemberExpression" &&
		n.computed &&
		limit(n.object, "FLOWS") &&
		f.str(n.property) === name;
	const given = unwrap(param.right);
	const [spread, bound, ...rest] =
		given?.type === "ObjectExpression" ? given.properties : [];
	return param.left?.type === "Identifier" &&
		(kind === "flow"
			? entry(given)
			: spread?.type === "SpreadElement" &&
				entry(unwrap(spread.argument)) &&
				bound?.shorthand === true &&
				limit(bound.value, "MAX_ASK_FILE_BYTES") &&
				rest.length === 0)
		? param.left.name
		: f.outside(param);
}

function modelNames(
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
): string[] {
	const names = `${server}/${placeUnder("modelNames", "source")}`;
	const list = known(names)
		? unwrap(constsOf(parseFile(names)).get("MODEL_NAMES"))
		: undefined;
	return (list?.elements ?? []).map((e: N) => e.value).sort(compareText);
}

function fallbacksOf(
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
	reading: Reading,
): Record<string, string[]> | undefined {
	const file = `${server}/${placeUnder("models", "source")}`;
	if (!known(file)) return undefined;
	const f = new FlowFile(parseFile(file), known);
	const init = unwrap(f.consts.get("MODELS"));
	const record =
		init?.type === "CallExpression" ? unwrap(init.arguments[0]) : init;
	if (record?.type !== "ObjectExpression") return undefined;
	const out: Array<[string, string[]]> = [];
	for (const p of record.properties as N[]) {
		if (p.type !== "Property" || p.computed) continue;
		const value = unwrap(p.value);
		if (f.op(value) !== "fallback") continue;
		const names = (value.arguments as N[]).slice(1).map((n) => f.str(n));
		if (names.every((n): n is string => n !== undefined))
			out.push([p.key.name ?? p.key.value, names]);
		else
			reading.unresolved.push({
				file,
				text: firstLineOf(f.s, value),
				form: "fallback",
			});
	}
	return out.length === 0
		? undefined
		: Object.fromEntries(out.sort(([a], [b]) => compareText(a, b)));
}

function memoryOf(
	f: FlowFile,
	written: N | undefined,
): AgentTypeMemoryRead | undefined {
	if (written === undefined) return undefined;
	const memory = unwrap(written);
	if (memory?.type !== "ObjectExpression") return f.outside(written);
	const whole = (name: string): number => {
		const value = unwrap(prop(memory, name));
		const n = value === undefined ? undefined : f.num(value);
		return n !== undefined && Number.isInteger(n) && n >= 1
			? n
			: f.outside(propertyOf(memory, name) ?? memory);
	};
	const switched = (name: string): number | false => {
		const value = unwrap(prop(memory, name));
		return value?.type === "Literal" && value.value === false
			? false
			: whole(name);
	};
	return {
		recall: switched("recall"),
		earlier: whole("earlier"),
		trail: switched("trail"),
		notes: switched("notes"),
		...(prop(memory, "meaning") === undefined ? {} : { meaning: true }),
	};
}

function inputOf(
	f: FlowFile,
	call: N,
	options: N,
	reaction: boolean,
	parseFile: ParseFile,
): FlowInput {
	const at = propertyOf(options, "input");
	if (at === undefined)
		throw new Outside({
			file: f.s.file,
			text: `${f.text(call.callee)}(…) states no input`,
		});
	const given = unwrap(at.value);
	if (
		given?.type === "Identifier" &&
		f.engine.get(given.name) === "ReactionInput"
	)
		return "ReactionInput";
	if (reaction) return f.outside(at);
	const schema = (n: N, property: string) =>
		n?.type === "MemberExpression" &&
		!n.computed &&
		f.effect.get(n.object?.name) === "Schema" &&
		n.property.name === property;
	if (schema(given, "Null")) return "Schema.Null";
	const init =
		given?.type === "Identifier" ? unwrap(f.consts.get(given.name)) : undefined;
	const [fields, ...rest] =
		init?.type === "CallExpression" && schema(init.callee, "Struct")
			? init.arguments
			: [];
	if (fields?.type !== "ObjectExpression" || rest.length > 0)
		return f.outside(init ?? at);
	return Object.fromEntries(
		fields.properties.map((p: N): [string, string] =>
			p.type === "Property" && !p.computed
				? [String(p.key.name ?? p.key.value), schemaText(f, p.value, parseFile)]
				: f.outside(p),
		),
	);
}

function schemaText(f: FlowFile, n: N, parseFile: ParseFile): string {
	const { file, init } = importedConst(f, unwrap(n), parseFile) ?? {
		file: f,
		init: f.held(n),
	};
	return init === undefined ? f.text(n) : file.text(init);
}

function migrationsOf(
	f: FlowFile,
	options: N,
	parseFile: ParseFile,
	unread: UnreadText[],
): Record<string, MigrationWay> | undefined {
	const written = unwrap(prop(options, "migrations"));
	if (written === undefined) return undefined;
	if (written.type !== "ObjectExpression")
		return f.outside(propertyOf(options, "migrations"));
	const flow = posix.basename(f.s.file, ".ts");
	const out: Array<[string, MigrationWay]> = [];
	for (const p of written.properties as N[]) {
		if (p.type !== "Property" || p.computed) return f.outside(p);
		const from = String(p.key.name ?? p.key.value);
		const file = `${posix.dirname(f.s.file)}/${flow}.from-${from}.ts`;
		const way = wayOf(f, unwrap(p.value), file, parseFile) ?? "unread";
		if (way === "unread")
			unread.push({
				file: f.s.file,
				text: firstLineOf(f.s, p),
				form: "migration",
			});
		out.push([from, way]);
	}
	return out.length === 0
		? undefined
		: Object.fromEntries(out.sort(([a], [b]) => compareText(a, b)));
}

function wayOf(
	f: FlowFile,
	named: N,
	file: string,
	parseFile: ParseFile,
): MigrationWay | undefined {
	const there = importedConst(f, named, parseFile);
	if (there?.file.s.file !== file) return undefined;
	const call = there.init;
	if (there.file.op(call) !== "migration") return undefined;
	if (call.arguments.length === 0) return "no-transform";
	const given = unwrap(call.arguments[0]);
	if (
		given?.type !== "ObjectExpression" ||
		given.properties.some((p: N) => p.type !== "Property" || p.computed)
	)
		return undefined;
	return prop(given, "transform") === undefined ? "no-transform" : "transform";
}

function readAgentType(
	f: FlowFile,
	def: N,
	call: N,
	server: string,
	parseFile: ParseFile,
	known: (file: string) => boolean,
	unread: UnreadText[],
): ReturnType<typeof readFlowFile> {
	const [nameArg, optionsArg, ...rest] = call.arguments;
	const options = unwrap(optionsArg);
	if (options?.type !== "ObjectExpression" || rest.length > 0) f.outside(call);
	const left = options.properties.find(
		(p: N) => p.type !== "Property" || p === propertyOf(options, "alwaysOn"),
	);
	if (left !== undefined) f.outside(left);
	const name = f.name(nameArg);
	const answers = unwrap(prop(options, "answers"));
	if (answers?.type !== "ObjectExpression")
		f.outside(propertyOf(options, "answers") ?? call);
	const waits: Record<string, WaitRule> = {
		[MESSAGE_WAIT]: { answer: "flow" },
		[REQUEST_WAIT]: { answer: "flow", notifies: MOST_REQUEST_PEOPLE },
		[RENEW_WAIT]: { answer: "flow" },
	};
	for (const w of answers.properties) {
		if (w.type !== "Property" || w.computed) f.outside(w);
		const answer = f.str(w.value);
		const named = w.key.name ?? w.key.value;
		if (!isWaitAnswer(answer) || Object.hasOwn(waits, named))
			return f.outside(w);
		waits[named] = { answer };
	}
	const agent = prop(options, "agent");
	const talk =
		f.imported(prop(agent, "talk")) ??
		f.outside(propertyOf(options, "agent") ?? call);
	const roles: N[] = [
		prop(agent, "roleOf") ?? f.outside(propertyOf(options, "agent")),
	];
	const tools = prop(options, "tools") ?? f.outside(call);
	const offered = offersOf(f, tools, parseFile, roles);
	const turns = f.num(prop(options, "turns"));
	const stated = unwrap(prop(options, "actsFor"));
	const actsFor: unknown =
		stated?.type === "Literal" ? stated.value : undefined;
	if (actsFor !== "sender" && actsFor !== "itself")
		return f.outside(propertyOf(options, "actsFor") ?? call);
	const memory = memoryOf(f, prop(options, "memory"));
	const migrations = migrationsOf(f, options, parseFile, unread);
	const approvers = prop(options, "approvers");
	const rules =
		approvers === undefined ? [] : rulesNamed(f, approvers, parseFile);
	const paths = prop(options, "escalation");
	const escalation =
		paths === undefined ? undefined : pathsNamed(f, paths, parseFile);
	const limits = capsHanded(f, def, name, server, "agentType");
	const handed = unwrap(prop(options, "limits"));
	if (limits === undefined || handed?.name !== limits)
		f.outside(propertyOf(options, "limits") ?? call);
	const model = prop(options, "models") ?? f.outside(call);
	const from = unwrap(model);
	if (
		from.type !== "MemberExpression" ||
		from.computed ||
		from.property.name !== "models" ||
		from.object.type !== "Identifier" ||
		from.object.name !== def.params[0]?.name
	)
		f.outside(propertyOf(options, "models"));
	const models = modelNames(server, parseFile, known);
	return {
		name,
		file: f.s.file,
		...(migrations === undefined ? {} : { migrations }),
		waits,
		asks: [{ name: AGENT_TYPE_ASK, ...(turns === undefined ? {} : { turns }) }],
		offers: sortedOffers([
			...offered.offers,
			{ name: AGENT_TYPE_ACCESS, approval: true },
		]),
		starts: [name],
		actsFor,
		...(memory === undefined ? {} : { memory }),
		rules,
		...(escalation === undefined || Object.keys(escalation).length === 0
			? {}
			: { escalation }),
		...(models.length ? { models } : {}),
		steps: [
			{
				kind: "ask",
				name: AGENT_TYPE_ASK,
				text: f.text(call, propertyOf(options, "migrations")),
				model: f.text(model),
				tools: f.text(tools),
			},
		],
		runs: [
			talk,
			...offered.offers.filter(
				(o): o is ServiceOffer => typeof o !== "string" && "file" in o,
			),
		],
		roles: roles.map((r) =>
			reExported(parseFile, known, f.imported(r) ?? f.outside(r)),
		),
	};
}

function rulesNamed(f: FlowFile, approvers: N, parseFile: ParseFile): string[] {
	const call = unwrap(approvers);
	const callee =
		call?.type === "CallExpression" ? topLevelCallee(f.s, call) : undefined;
	if (callee === undefined || f.runtime.get(callee) !== "approversFrom")
		return f.outside(approvers);
	const { file, init: rules } =
		importedConst(f, call.arguments[0], parseFile) ?? f.outside(approvers);
	if (rules?.type !== "ObjectExpression") return f.outside(approvers);
	return rules.properties
		.map((p: N): string =>
			p.type === "Property" && !p.computed
				? (p.key.name ?? p.key.value)
				: file.outside(p),
		)
		.sort(compareText);
}

function pathsNamed(
	f: FlowFile,
	stated: N,
	parseFile: ParseFile,
): Record<string, string[]> {
	const { file, init: paths } =
		importedConst(f, stated, parseFile) ?? f.outside(stated);
	if (paths?.type !== "ObjectExpression") return f.outside(stated);
	const out: Array<[string, string[]]> = paths.properties.map(
		(p: N): [string, string[]] => {
			const path = p.type === "Property" ? unwrap(p.value) : undefined;
			if (p.computed || path?.type !== "ArrayExpression")
				return file.outside(p);
			return [
				p.key.name ?? p.key.value,
				path.elements.map((rung: N) => file.str(rung) ?? file.outside(p)),
			];
		},
	);
	return Object.fromEntries(out.sort(([a], [b]) => compareText(a, b)));
}

function startedName(
	f: FlowFile,
	call: N,
	own: string,
	parseFile: ParseFile,
): string {
	const d = unwrap(call.arguments[0]);
	const callee = d?.type === "CallExpression" ? d.callee : d;
	if (callee?.type === "Identifier" && callee.name === "definition") return own;
	const other = f.imported(callee);
	if (other?.name !== "definition") return f.outside(call);
	return new FlowFile(parseFile(other.file), f.known).name({
		type: "Identifier",
		name: "NAME",
	});
}

export function readFlows(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
	given: {
		services?: readonly ServiceSighting[];
		repositories?: readonly RepositorySighting[];
		modules?: readonly string[];
	},
): FlowSighting[] {
	const files = listFiles(root, server, ["**/*.ts"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const known = (file: string) => isFile(root, file);
	const flowFile = (file: string) =>
		placeInModules(file, server, given.modules) === "flow";
	const { capsOf, strays } = limitsOf(server, parseFile, known);
	const unlistedIn = unlistedOf(server, parseFile, known);
	const fallback = fallbacksOf(server, parseFile, known, reading);
	const tables = new Map<string, string[]>();
	for (const x of [...(given.services ?? []), ...(given.repositories ?? [])])
		tables.set(
			`${x.name}\u0000${x.file}`,
			x.reads.flatMap((r) => ("table" in r ? [r.table] : [])),
		);
	const flows: FlowSighting[] = [];
	let whole = true;
	const drawn = (
		file: string,
		named: string | undefined,
		at?: { file: string; text: string },
	) => {
		whole = false;
		if (named !== undefined) flows.push({ name: named, file });
		reading.unresolved.push({
			file: at?.file ?? file,
			text: [named, at?.text].filter((x) => x !== undefined).join(": "),
			form: "flow",
		});
	};
	for (const file of files) {
		const s = parseFile(file);
		const f = new FlowFile(s, known);
		let first: N;
		if (f.engine.size + f.runtime.size > 0)
			visit(s.program, (n) => {
				if (f.op(n) === "flow" || f.isAgentType(n)) first ??= n;
				return first === undefined;
			});
		const flowName = () => (first ? f.str(first.arguments[0]) : undefined);
		if (!flowFile(file)) {
			if (first !== undefined)
				drawn(file, flowName(), { file, text: firstLineOf(s, first) });
			continue;
		}
		const unread: UnreadText[] = [];
		try {
			const { runs, roles, steps, ...facts } = readFlowFile(
				s,
				server,
				parseFile,
				known,
				unread,
			);
			reading.unresolved.push(...unread);
			const reads = [
				...new Set(
					[...runs, ...roles].flatMap(
						(x) => tables.get(`${x.name}\u0000${x.file}`) ?? [],
					),
				),
			].sort(compareText);
			const limits = capsOf(facts.name);
			flows.push({
				...facts,
				...(facts.models === undefined || fallback === undefined
					? {}
					: { fallback }),
				...(limits === undefined ? {} : { limits }),
				...(reads.length ? { reads } : {}),
				steps,
			});
		} catch (error) {
			if (!(error instanceof Outside)) throw error;
			drawn(
				file,
				f.str({ type: "Identifier", name: "NAME" }) ??
					flowName() ??
					`${file.split("/").at(-3)}.${posix.basename(file, ".ts")}`,
				error.at,
			);
		}
	}
	for (const flow of flows) {
		const module = posix.dirname(posix.dirname(flow.file));
		const unlisted = flowFile(flow.file)
			? unlistedIn(flow.file, module, "flows")
			: undefined;
		if (unlisted !== undefined) flow.unlisted = unlisted;
	}
	if (whole) {
		const names = new Set(flows.map((x) => x.name));
		reading.unresolved.push(...strays(names));
	}
	return flows.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
	);
}
