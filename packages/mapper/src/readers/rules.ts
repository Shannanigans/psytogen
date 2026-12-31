import type { CallExpression } from "oxc-parser";
import { admitsOf, and, atom, CUSTOM, type Formula, or } from "../admits.js";
import { PLACES } from "../layout.js";
import {
	everyStep,
	isUnread,
	type ReadDependency,
	type Step,
} from "../steps.js";
import { compareText } from "../tree.js";
import type { Start, StartPlace } from "../vocabulary.js";
import {
	type Definer,
	definerKey,
	definerOf,
	type StructureContext,
	targetOf,
} from "./services.js";
import {
	type AnyNode,
	asCall,
	asObject,
	ENGINE,
	exportedConstants,
	identifierName,
	isNode,
	keyName,
	propertyValue,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";

export type RulesContext = {
	layer: StructureContext;
	steps: (service: Definer) => readonly Step<ReadDependency>[];
	outside: (file: string, name: string) => void;
	unread?: (file: string, text: string) => void;
};

type Words =
	| { word: string }
	| { role: string }
	| { any: Words[] }
	| { all: Words[] };

type Read = Formula | typeof CUSTOM;

const RECORD: Readonly<Record<string, string>> = {
	isOwner: "owner",
	isStarter: "starter",
	agents: "agent",
	isListed: "callers",
};

const WORDS = ["anyone", "signedIn", ...Object.keys(RECORD)];

const S = atom("S");

const CONTROL_WAITS = ["end", "retry"];

type Node = AnyNode & Record<string, unknown>;

const RUNTIME = "@psytogen/runtime";

const node = (value: unknown): Node | undefined => {
	const n = unwrap(value);
	return isNode(n) ? (n as Node) : undefined;
};

const basename = (file: string) => file.slice(file.lastIndexOf("/") + 1);

function formulaOf(words: Words, keys: ReadonlySet<string> | "all"): Read {
	if ("role" in words) return and(S, atom(`R:${words.role}`));
	if ("word" in words) {
		const key = RECORD[words.word];
		if (key !== undefined) {
			if (keys !== "all" && !keys.has(key)) return false;
			if (key === "agent") return atom("B:agent");
			return and(S, atom(`${key === "callers" ? "L" : "F"}:${key}`));
		}
		if (words.word === "anyone") return true;
		if (words.word === "signedIn") return S;
		return CUSTOM;
	}
	const each = ("any" in words ? words.any : words.all).map((w) =>
		formulaOf(w, keys),
	);
	if (each.length === 0) return false;
	if (each.includes(CUSTOM)) return CUSTOM;
	const held = each as Formula[];
	return "any" in words ? or(...held) : and(...held);
}

export class RuleReader {
	private readonly rules = new Map<string, Words | undefined>();
	private readonly services = new Map<string, Read | "reading">();

	constructor(private readonly context: RulesContext) {}

	private get layer(): StructureContext {
		return this.context.layer;
	}

	admits(service: Definer): string | undefined {
		if (isUnread(this.context.steps(service))) return undefined;
		const read = this.readOf(service);
		return typeof read === "string" ? read : admitsOf(read);
	}

	private readOf(service: Definer): Read {
		const key = definerKey(service);
		const held = this.services.get(key);
		if (held === "reading") return CUSTOM;
		if (held !== undefined) return held;
		this.services.set(key, "reading");
		const read = this.serviceRead(service);
		this.services.set(key, read);
		return read;
	}

	private serviceRead(service: Definer): Read {
		const steps = this.context.steps(service);
		if (isUnread(steps)) return CUSTOM;
		const own = this.signals(service) ? this.ownRule(service) : null;
		if (own === undefined) return CUSTOM;
		const reads: Read[] = this.asked(service);
		if (own !== null) reads.push(this.ruleRead(own, new Set(["starter"])));
		for (const step of everyStep(steps)) {
			if (step.kind !== "service") continue;
			const run = definerOf(this.layer, step.file, step.name);
			if (run?.kind === "service") reads.push(this.readOf(run));
		}
		return reads.includes(CUSTOM) ? CUSTOM : and(...(reads as Formula[]));
	}

	private asked(service: Definer): Read[] {
		const reads: Read[] = [];
		const object = asObject(service.call.arguments[0]);
		const run = object === undefined ? undefined : propertyValue(object, "run");
		walk(run, (n) => {
			const call = asCall(n);
			if (call === undefined) return;
			const record = asObject(call.arguments[1]);
			const keys =
				record === undefined
					? call.arguments.length > 1
						? "all"
						: new Set<string>()
					: record.properties.some((p) => p.type !== "Property")
						? "all"
						: new Set(record.properties.map((p) => keyName(p as never) ?? ""));
			const callee = this.ruleAt(service.file, call.callee);
			if (callee !== undefined) reads.push(this.ruleRead(callee, keys));
			for (const argument of call.arguments) {
				const given = this.ruleAt(service.file, argument);
				if (given !== undefined) reads.push(this.ruleRead(given, "all"));
			}
		});
		return reads;
	}

	private ruleAt(
		file: string,
		value: unknown,
	): { file: string; name: string } | undefined {
		const name = identifierName(value);
		const b =
			name === undefined
				? undefined
				: this.layer.bindingsOf(file)?.imports.get(name);
		if (
			b === undefined ||
			b.typeOnly ||
			b.form !== "named" ||
			b.name === undefined ||
			!b.specifier.startsWith(".")
		)
			return undefined;
		const target = targetOf(this.layer, file, b.specifier);
		if (target === undefined || basename(target) !== PLACES.rule.path)
			return undefined;
		const local = this.layer.bindingsOf(target)?.exported.get(b.name);
		const init = local === undefined ? undefined : this.constOf(target, local);
		if (node(init)?.type === "ObjectExpression") return undefined;
		return { file: target, name: b.name };
	}

	private ruleRead(
		at: { file: string; name: string },
		keys: ReadonlySet<string> | "all",
	): Read {
		const key = definerKey(at);
		if (!this.rules.has(key)) {
			const local = this.layer.bindingsOf(at.file)?.exported.get(at.name);
			const words =
				local === undefined ? undefined : this.ruleOf(at.file, local, []);
			this.rules.set(key, words);
			if (words === undefined) this.context.outside(at.file, at.name);
		}
		const words = this.rules.get(key);
		return words === undefined ? CUSTOM : formulaOf(words, keys);
	}

	private constOf(file: string, name: string): unknown {
		const program = this.layer.sourceOf(file)?.program;
		return program === undefined
			? undefined
			: exportedConstants(program).find((c) => c.name === name)?.init;
	}

	private ruleOf(
		file: string,
		name: string,
		seen: readonly string[],
	): Words | undefined {
		if (seen.includes(name)) return undefined;
		const init = node(this.constOf(file, name));
		const alias = identifierName(init);
		if (alias !== undefined && this.flowImport(file, alias) === undefined)
			return this.ruleOf(file, alias, [...seen, name]);
		const call = asCall(init);
		if (call?.arguments.length !== 1) return undefined;
		if (this.flowImport(file, identifierName(call.callee)) !== "rule")
			return undefined;
		return this.wordsOf(file, call.arguments[0], [...seen, name]);
	}

	private wordsOf(
		file: string,
		value: unknown,
		seen: readonly string[],
	): Words | undefined {
		const name = identifierName(value);
		if (name !== undefined) {
			const word = this.flowImport(file, name);
			if (word !== undefined)
				return WORDS.includes(word) ? { word } : undefined;
			return this.ruleOf(file, name, seen);
		}
		const call = asCall(value);
		const word = this.flowImport(file, identifierName(call?.callee));
		if (call === undefined || word === undefined) return undefined;
		if (word === "hasRole") {
			const role =
				call.arguments.length === 1
					? this.roleOf(file, call.arguments[0])
					: undefined;
			return role === undefined || role === "" ? undefined : { role };
		}
		if (word !== "anyOf" && word !== "allOf") return undefined;
		const each = call.arguments.map((a) => this.wordsOf(file, a, seen));
		if (each.some((w) => w === undefined)) return undefined;
		return word === "anyOf"
			? { any: each as Words[] }
			: { all: each as Words[] };
	}

	private roleOf(file: string, value: unknown): string | undefined {
		const text = stringValue(value);
		if (text !== undefined) return text;
		const name = identifierName(value);
		if (name === undefined) return undefined;
		const b = this.layer.bindingsOf(file)?.imports.get(name);
		if (b === undefined) return stringValue(this.constOf(file, name));
		if (b.typeOnly || b.form !== "named" || b.name === undefined) return;
		if (!b.specifier.startsWith(".")) return undefined;
		const target = targetOf(this.layer, file, b.specifier);
		const local =
			target === undefined
				? undefined
				: this.layer.bindingsOf(target)?.exported.get(b.name);
		return target === undefined || local === undefined
			? undefined
			: stringValue(this.constOf(target, local));
	}

	private flowImport(file: string, id: string | undefined): string | undefined {
		if (id === undefined) return undefined;
		const b = this.layer.bindingsOf(file)?.imports.get(id);
		return b !== undefined &&
			!b.typeOnly &&
			b.form === "named" &&
			b.specifier === ENGINE
			? b.name
			: undefined;
	}

	flowOf(service: Definer): string | undefined {
		const read = this.generatorOf(service);
		const only =
			read?.statements.length === 1 ? node(read.statements[0]) : undefined;
		const yielded =
			only?.type === "ReturnStatement" ? node(only.argument) : undefined;
		const call = asCall(
			yielded?.delegate === true ? yielded.argument : undefined,
		);
		const m = staticMember(node(call?.callee));
		if (
			read === undefined ||
			call === undefined ||
			m === undefined ||
			identifierName(m.property) !== "run"
		)
			return undefined;
		const name = identifierName(m.object);
		const target =
			name === undefined
				? undefined
				: definerOf(this.layer, service.file, name);
		if (target?.kind !== "service" || !this.signals(target)) return undefined;
		const given = asObject(call.arguments[0]);
		const properties = (given?.properties ?? []) as unknown as Node[];
		let at = -1;
		properties.forEach((p, i) => {
			if (p.type !== "Property" || keyName(p as never) === "flow") at = i;
		});
		const flow = properties[at];
		if (flow?.type !== "Property") return undefined;
		const text = stringValue(flow.value);
		if (text !== undefined) return text;
		const constant = identifierName(flow.value);
		if (constant === undefined) return undefined;
		const params: string[] = [];
		walk(read.run.params, (n) => {
			if (n.type === "Identifier") params.push(String((n as Node).name));
		});
		if (params.includes(constant)) return undefined;
		return this.fileString(service.file, constant);
	}

	private fileString(file: string, name: string): string | undefined {
		const program = this.layer.sourceOf(file)?.program;
		for (const statement of (program?.body ?? []) as unknown as Node[]) {
			const declared =
				statement.type === "ExportNamedDeclaration"
					? node(statement.declaration)
					: statement;
			if (declared?.type !== "VariableDeclaration" || declared.kind !== "const")
				continue;
			for (const d of declared.declarations as Node[]) {
				if (identifierName(d.id) === name) return stringValue(d.init);
			}
		}
		return undefined;
	}

	private flowNamed(
		service: Definer,
		run: Node,
		value: unknown,
	): string | undefined {
		const text = stringValue(value);
		if (text !== undefined) return text;
		const name = identifierName(value);
		if (name === undefined) return undefined;
		const params: string[] = [];
		walk(run.params, (n) => {
			if (n.type === "Identifier") params.push(String((n as Node).name));
		});
		return params.includes(name)
			? undefined
			: this.fileString(service.file, name);
	}

	private runOf(service: Definer): Node | undefined {
		const object = asObject(service.call.arguments[0]);
		const run = node(
			object === undefined ? undefined : propertyValue(object, "run"),
		);
		return run !== undefined &&
			["ArrowFunctionExpression", "FunctionExpression"].includes(run.type)
			? run
			: undefined;
	}

	startsOf(service: Definer): Start[] {
		const run = this.runOf(service);
		if (run === undefined) return [];
		const found = new Map<string, Start>();
		const bound = this.boundIn(run);
		const party = (value: unknown): boolean => {
			const call = asCall(node(value));
			return (
				call !== undefined &&
				this.flowImport(service.file, identifierName(call.callee)) ===
					"agentParty"
			);
		};
		walk(run.body, (n) => {
			const call = asCall(n);
			const callee = identifierName(call?.callee);
			if (call === undefined || callee === undefined) return;
			const written = definerOf(this.layer, service.file, callee);
			if (written?.kind !== "repository" || !this.stagesStart(written)) return;
			const flow = this.flowNamed(service, run, call.arguments[0]);
			const given = call.arguments[3];
			const options = asObject(given);
			const plain =
				given === undefined ||
				options?.properties.every((p) => p.type === "Property") === true;
			const at =
				options === undefined ? undefined : propertyValue(options, "at");
			const name = identifierName(at);
			const place: StartPlace | undefined = !plain
				? undefined
				: at === undefined
					? "<flow>:<id>"
					: party(at) || (name !== undefined && party(bound.get(name)))
						? "agent:<id>"
						: undefined;
			if (flow === undefined || place === undefined) {
				this.context.unread?.(
					service.file,
					`the service ${service.name} starts a flow by ${callee}, read where its flow is a string or a const of one and its options an object with no spread, its at, where given, agentParty(<id>)`,
				);
				return;
			}
			found.set(`${flow}\u0000${place}`, { flow, at: place });
		});
		return [...found.values()].sort(
			(a, b) => compareText(a.flow, b.flow) || compareText(a.at, b.at),
		);
	}

	messagesOf(service: Definer): string[] {
		const run = this.runOf(service);
		if (run === undefined) return [];
		const bound = this.boundIn(run);
		const engine = (value: unknown, name: string) => {
			const call = asCall(node(value));
			return call !== undefined &&
				this.flowImport(service.file, identifierName(call.callee)) === name
				? call
				: undefined;
		};
		const found = new Set<string>();
		walk(run.body, (n) => {
			const call = engine(n, "stageMessage");
			const to = node(call?.arguments[0]);
			if (call === undefined || to === undefined) return;
			const held = identifierName(to);
			const quasis =
				to.type === "TemplateLiteral"
					? (to.quasis as { value: { cooked: string | null } }[])
					: [];
			const opening =
				(held === undefined
					? (quasis[0]?.value.cooked ?? stringValue(to))
					: this.fileString(service.file, held)) ?? "";
			if (opening.startsWith("agent:")) {
				found.add("agent:<id>");
				return;
			}
			if (!opening.startsWith("flow:")) return;
			const hole = identifierName(
				(to.expressions as unknown[] | undefined)?.[0],
			);
			const at =
				opening === "flow:" &&
				quasis.length === 2 &&
				quasis[1]?.value.cooked === "" &&
				hole !== undefined
					? engine(bound.get(hole), "flowOn")
					: undefined;
			const flow =
				at === undefined
					? undefined
					: this.flowNamed(service, run, at.arguments[0]);
			if (flow !== undefined) found.add(flow);
			else
				this.context.unread?.(
					service.file,
					`the service ${service.name} sends a message to a flow's party by stageMessage, read where it is \`flow:\${at}\`, at a const of its run bound to flowOn(<flow>, <id>)`,
				);
		});
		return [...found].sort(compareText);
	}

	private boundIn(run: Node): Map<string, unknown> {
		const bound = new Map<string, unknown>();
		walk(run.body, (n) => {
			const d = n as Node;
			const name = identifierName(d.id);
			if (n.type === "VariableDeclarator" && name !== undefined)
				bound.set(name, d.init);
		});
		return bound;
	}

	private stagesStart(written: Definer): boolean {
		let found = false;
		walk(written.call, (n) => {
			const call = n as Node;
			if (
				n.type === "CallExpression" &&
				this.flowImport(written.file, identifierName(call.callee)) ===
					"stageStart"
			)
				found = true;
		});
		return found;
	}

	signalOf(
		service: Definer,
	): { flow: string; wait: string; ownRule?: true } | undefined {
		const run = this.runOf(service);
		if (run === undefined) return undefined;
		let read: { flow: string; wait: string; ownRule?: true } | undefined;
		for (const call of this.admissions(service, run.body)) {
			const given = asObject(call.arguments[0]);
			if (given === undefined) continue;
			const flow = this.flowNamed(service, run, propertyValue(given, "flow"));
			const wait = stringValue(propertyValue(given, "name"));
			if (flow === undefined || wait === undefined) {
				this.context.unread?.(
					service.file,
					`the service ${service.name} signals a flow by admitSignal, read where its flow is a string or a const of one and its name a string`,
				);
				continue;
			}
			const own = this.handed(service, call);
			if (own === "unread") {
				this.context.unread?.(
					service.file,
					`the service ${service.name} hands admitSignal its own rule, read where it is { admits: <rule> }, a rule its module's rule.ts exports`,
				);
			} else if (own !== undefined && !CONTROL_WAITS.includes(wait)) {
				this.context.unread?.(
					service.file,
					`the service ${service.name} hands admitSignal its own rule for the wait ${wait}, which the engine refuses: a service states its own rule only for ${CONTROL_WAITS.join(" or ")}`,
				);
			}
			read = {
				flow,
				wait,
				...(own !== undefined &&
				own !== "unread" &&
				CONTROL_WAITS.includes(wait)
					? { ownRule: true as const }
					: {}),
			};
		}
		return read;
	}

	private admissions(service: Definer, body: unknown): CallExpression[] {
		const calls: CallExpression[] = [];
		walk(body, (n) => {
			const call = asCall(n);
			const callee = identifierName(call?.callee);
			const b =
				callee === undefined
					? undefined
					: this.layer.bindingsOf(service.file)?.imports.get(callee);
			if (
				call !== undefined &&
				b !== undefined &&
				!b.typeOnly &&
				b.form === "named" &&
				b.specifier === RUNTIME &&
				b.name === "admitSignal"
			)
				calls.push(call);
		});
		return calls;
	}

	private handed(
		service: Definer,
		call: CallExpression,
	): { file: string; name: string } | "unread" | undefined {
		const third = call.arguments[2];
		if (third === undefined) return undefined;
		const given = asObject(third);
		const only =
			given?.properties.length === 1 ? given.properties[0] : undefined;
		if (only?.type !== "Property" || keyName(only as never) !== "admits")
			return "unread";
		return this.ruleAt(service.file, unwrap(only.value)) ?? "unread";
	}

	private ownRule(
		service: Definer,
	): { file: string; name: string } | undefined {
		const run = this.runOf(service);
		if (run === undefined) return undefined;
		let own: { file: string; name: string } | undefined;
		for (const call of this.admissions(service, run.body)) {
			const given = asObject(call.arguments[0]);
			const wait =
				given === undefined
					? undefined
					: stringValue(propertyValue(given, "name"));
			const handed = this.handed(service, call);
			if (
				wait !== undefined &&
				CONTROL_WAITS.includes(wait) &&
				handed !== undefined &&
				handed !== "unread"
			)
				own = handed;
		}
		return own;
	}

	private signals(service: Definer): boolean {
		return everyStep(this.context.steps(service)).some((s) => {
			if (s.kind !== "write") return false;
			const written = definerOf(this.layer, s.file, s.name);
			let found = false;
			walk(written?.call, (n) => {
				const call = n as Node;
				if (
					n.type === "CallExpression" &&
					this.flowImport(s.file, identifierName(call.callee)) === "stageSignal"
				)
					found = true;
			});
			return written?.kind === "repository" && found;
		});
	}

	private generatorOf(
		service: Definer,
	): { run: Node; statements: unknown[] } | undefined {
		const object = asObject(service.call.arguments[0]);
		const run = node(
			object === undefined ? undefined : propertyValue(object, "run"),
		);
		if (
			run === undefined ||
			!["ArrowFunctionExpression", "FunctionExpression"].includes(run.type)
		)
			return undefined;
		let answered = node(run.body);
		if (answered?.type === "BlockStatement") {
			const list = answered.body as unknown[];
			const only = node(list[0]);
			answered =
				list.length === 1 && only?.type === "ReturnStatement"
					? node(only.argument)
					: undefined;
		}
		const call = asCall(answered);
		const m = staticMember(node(call?.callee));
		const block = node(node(call?.arguments[0])?.body);
		const effect = identifierName(m?.object);
		const imported =
			effect === undefined
				? undefined
				: this.layer.bindingsOf(service.file)?.imports.get(effect);
		return m !== undefined &&
			identifierName(m.property) === "gen" &&
			imported !== undefined &&
			!imported.typeOnly &&
			imported.form === "named" &&
			imported.specifier === "effect" &&
			imported.name === "Effect" &&
			call?.arguments.length === 1 &&
			block?.type === "BlockStatement"
			? { run, statements: block.body as unknown[] }
			: undefined;
	}
}
