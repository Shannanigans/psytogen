import type { ReadDependency, Step } from "../steps.js";
import { localBinding } from "./origin.js";
import {
	type Definer,
	definerOf,
	type Registry,
	registryOf,
	type StructureContext,
	serviceWords,
	targetOf,
} from "./services.js";
import { isFunction } from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	ENGINE,
	identifierName,
	isNode,
	keyName,
	literalText,
	propertyValue,
	RUNTIME,
	type Source,
	staticMember,
	unwrap,
} from "./syntax.js";
import { firstLineOf } from "./walk.js";

type ReadStep = Step<ReadDependency>;

export type BodyContext = {
	layer: StructureContext;
	writes: (repository: Definer) => boolean;
};

class Unread extends Error {
	constructor(readonly at: AnyNode) {
		super("unread");
	}
}

type Node = AnyNode & Record<string, unknown>;

const node = (value: unknown): Node | undefined =>
	isNode(value) ? (value as Node) : undefined;

type Scope = {
	helpers: ReadonlySet<AnyNode>;
	returned: boolean;
};

const LOGICAL_ASSIGNMENTS = ["&&=", "||=", "??="];

function isKeyOf(parent: Node | undefined, key: string | undefined): boolean {
	return (
		parent !== undefined &&
		parent.computed !== true &&
		((parent.type === "MemberExpression" && key === "property") ||
			(parent.type === "Property" &&
				key === "key" &&
				parent.shorthand !== true))
	);
}

const TYPE_KEYS = [
	"typeAnnotation",
	"typeArguments",
	"typeParameters",
	"returnType",
];

const EXPRESSIONS_TYPED = [
	"TSAsExpression",
	"TSSatisfiesExpression",
	"TSNonNullExpression",
	"TSInstantiationExpression",
];

export function stepsOf(given: BodyContext, service: Definer): ReadStep[] {
	const source = given.layer.sourceOf(service.file);
	const object = asObject(service.call.arguments[0]);
	if (source === undefined || object === undefined) {
		return [
			{
				kind: "unread",
				text: firstLineOf(
					source ?? { file: service.file, text: "", program: {} as never },
					service.call as unknown as AnyNode,
				),
			},
		];
	}
	const reader = new BodyReader(given, source);
	try {
		return reader.run(propertyValue(object, "run"), service.call as never);
	} catch (error) {
		if (!(error instanceof Unread)) throw error;
		return [{ kind: "unread", text: firstLineOf(source, error.at) }];
	}
}

export const codeText = (
	source: Source,
	n: AnyNode,
	left?: AnyNode,
): string => {
	if (left === undefined) return collapsed(uncommented(source, n.start, n.end));
	const before = uncommented(source, n.start, left.start);
	const after = uncommented(source, left.end, n.end);
	return collapsed(
		/^\s*,/.test(after)
			? `${before}${after.replace(/^\s*,/, "")}`
			: `${before.replace(/,\s*$/, "")}${after}`,
	);
};

const collapsed = (code: string): string =>
	code
		.replace(/\s+/g, " ")
		.replace(/([([])\s+/g, "$1")
		.replace(/,?\s+([)\]])/g, "$1")
		.replace(/\s+,/g, ",")
		.replace(/,\s*\}/g, " }")
		.trim();

const uncommented = (source: Source, start: number, end: number): string => {
	let out = "";
	let at = start;
	for (const c of source.comments ?? []) {
		if (c.end <= at || c.start >= end) continue;
		out += `${source.text.slice(at, c.start)} `;
		at = c.end;
	}
	return out + source.text.slice(at, end);
};

export const codeOf = (source: Source): string =>
	collapsed(uncommented(source, 0, source.text.length));

const FUNCTION_NODES = ["ArrowFunctionExpression", "FunctionExpression"];

const ADMISSION = "admitSignal";

const OUTSIDE_PARTY = /^outside:([^/]+)\//;

class BodyReader {
	protected readonly reached = new Set<AnyNode>();
	protected stepNames: ReadonlySet<string> | undefined;
	protected readonly walked: { entry: string; registry: Registry }[] = [];

	constructor(
		protected readonly given: BodyContext,
		protected readonly source: Source,
	) {}

	protected get file(): string {
		return this.source.file;
	}

	protected unreached(fn: AnyNode): void {
		const visit = (x: unknown, parent?: Node, key?: string): void => {
			if (Array.isArray(x)) {
				for (const v of x) visit(v, parent, key);
				return;
			}
			const c = node(x);
			if (c === undefined) return;
			if (c.type.startsWith("TS") && !EXPRESSIONS_TYPED.includes(c.type))
				return;
			if (c.type === "YieldExpression" && !this.reached.has(c)) {
				throw new Unread(c);
			}
			if (
				c.type === "Identifier" &&
				!this.reached.has(c) &&
				!isKeyOf(parent, key) &&
				this.isStepName(String(c.name), c)
			) {
				throw new Unread(c);
			}
			for (const [k, value] of Object.entries(c)) {
				if (k !== "parent" && !TYPE_KEYS.includes(k)) visit(value, c, k);
			}
		};
		visit(fn);
	}

	protected isStepName(name: string, at: AnyNode): boolean {
		if (localBinding(this.source, name, at) !== undefined) return false;
		return (
			this.definer(name, at) !== undefined || this.stepNamesOfFile().has(name)
		);
	}

	protected stepNamesOfFile(): ReadonlySet<string> {
		if (this.stepNames !== undefined) return this.stepNames;
		const declared = this.given.layer.bindingsOf(this.file)?.declared;
		const names = new Set<string>();
		for (const name of declared?.keys() ?? []) {
			if (this.effectHelper(name) !== undefined) names.add(name);
		}
		this.stepNames = this.grow(names, (n) =>
			this.mentions(
				n,
				(id, c) => names.has(id) || this.definer(id, c) !== undefined,
			),
		);
		return this.stepNames;
	}

	protected grow(
		names: Set<string>,
		holds: (declaration: AnyNode) => boolean,
	): Set<string> {
		const declared = this.given.layer.bindingsOf(this.file)?.declared;
		for (let grew = true; grew; ) {
			grew = false;
			for (const [name, d] of declared ?? []) {
				if (
					names.has(name) ||
					definerOf(this.given.layer, this.file, name) !== undefined ||
					this.effectHelper(name) !== undefined
				)
					continue;
				if (holds(d.read ?? d.node)) {
					names.add(name);
					grew = true;
				}
			}
		}
		return names;
	}

	protected mentions(
		n: unknown,
		is: (name: string, at: AnyNode) => boolean,
	): boolean {
		let found = false;
		const visit = (x: unknown, parent?: Node, key?: string): void => {
			if (found) return;
			if (Array.isArray(x)) {
				for (const v of x) visit(v, parent, key);
				return;
			}
			const c = node(x);
			if (c === undefined) return;
			if (
				c.type === "Identifier" &&
				!isKeyOf(parent, key) &&
				localBinding(this.source, String(c.name), c) === undefined &&
				is(String(c.name), c)
			) {
				found = true;
				return;
			}
			for (const [k, value] of Object.entries(c)) {
				if (k !== "parent") visit(value, c, k);
			}
		};
		visit(n);
		return found;
	}

	protected imported(name: string, at: AnyNode) {
		if (localBinding(this.source, name, at) !== undefined) return undefined;
		return this.given.layer.bindingsOf(this.file)?.imports.get(name);
	}

	protected isImport(n: unknown, specifier: string, name: string): boolean {
		const id = identifierName(n);
		const at = node(unwrap(n));
		if (id === undefined || at === undefined) return false;
		const b = this.imported(id, at);
		return (
			b !== undefined &&
			!b.typeOnly &&
			b.form === "named" &&
			b.specifier === specifier &&
			b.name === name
		);
	}

	protected isEffect(callee: unknown, member: string): boolean {
		const m = staticMember(unwrap(callee));
		return (
			m !== undefined &&
			identifierName(m.property) === member &&
			this.isImport(m.object, "effect", "Effect")
		);
	}

	protected definer(name: string, at: AnyNode): Definer | undefined {
		if (localBinding(this.source, name, at) !== undefined) return undefined;
		return definerOf(this.given.layer, this.file, name);
	}

	run(value: unknown, at: AnyNode): ReadStep[] {
		const fn = node(unwrap(value));
		if (fn === undefined || !FUNCTION_NODES.includes(fn.type)) {
			throw new Unread(fn ?? at);
		}
		const steps = this.runSteps(fn);
		this.unreached(fn);
		return steps;
	}

	protected runSteps(fn: Node): ReadStep[] {
		const scope: Scope = { helpers: new Set(), returned: true };
		const answered = this.answered(fn);
		if (answered === undefined) {
			throw new Unread(fn);
		}
		const generator = this.generator(answered);
		if (generator !== undefined) return this.body(generator, scope);
		throw new Unread(answered as AnyNode);
	}

	protected answered(fn: Node): AnyNode | undefined {
		const body = node(fn.body);
		if (body === undefined) return undefined;
		if (body.type !== "BlockStatement") return node(unwrap(body));
		const statements = (body.body as unknown[]) ?? [];
		const only = node(statements[0]);
		return statements.length === 1 && only?.type === "ReturnStatement"
			? node(unwrap(only.argument))
			: undefined;
	}

	protected generator(n: unknown): Node | undefined {
		const call = asCall(n);
		if (call === undefined || !this.isEffect(call.callee, "gen"))
			return undefined;
		const fn = node(unwrap(call.arguments[0]));
		if (
			call.arguments.length !== 1 ||
			fn?.type !== "FunctionExpression" ||
			fn.generator !== true ||
			fn.async === true
		) {
			throw new Unread(call as never);
		}
		return fn;
	}

	protected serviceRun(n: unknown): ReadStep | undefined {
		const call = asCall(n);
		const m = staticMember(unwrap(call?.callee));
		if (
			call === undefined ||
			m === undefined ||
			identifierName(m.property) !== "run"
		) {
			return undefined;
		}
		const name = identifierName(m.object);
		const at = node(unwrap(m.object));
		if (name === undefined || at === undefined) return undefined;
		const found = this.definer(name, at);
		if (found?.kind !== "service") return undefined;
		this.reached.add(at);
		return {
			kind: "service",
			name: serviceWords(this.given.layer, found).name,
			file: found.file,
			text: codeText(this.source, call as never),
		};
	}

	protected body(generator: Node, scope: Scope): ReadStep[] {
		const block = node(generator.body);
		const steps = this.statements((block?.body as unknown[]) ?? [], scope);
		return steps.length === 0 ? [{ kind: "answer", text: "undefined" }] : steps;
	}

	protected statements(list: readonly unknown[], scope: Scope): ReadStep[] {
		const out: ReadStep[] = [];
		let ended = false;
		for (const s of list.map(node)) {
			if (s === undefined || s.type === "EmptyStatement") continue;
			if (ended) {
				throw new Unread(s);
			}
			out.push(...this.statement(s, scope));
			ended = this.ends(s);
		}
		return out;
	}

	protected ends(s: Node): boolean {
		return s.type === "ReturnStatement" || this.refuses(s);
	}

	protected refuses(s: Node): boolean {
		if (s.type !== "ExpressionStatement") return false;
		const yielded = this.yielded(s.expression);
		return yielded !== undefined && this.refusal(yielded) !== undefined;
	}

	protected statement(s: Node | undefined, scope: Scope): ReadStep[] {
		if (s === undefined) return [];
		switch (s.type) {
			case "EmptyStatement":
				return [];
			case "BlockStatement":
				return this.statements(s.body as unknown[], scope);
			case "VariableDeclaration": {
				if (s.kind === "using" || s.kind === "await using") break;
				const out: ReadStep[] = [];
				for (const d of (s.declarations as Node[]) ?? []) {
					if (this.holdsYield(d.id)) throw new Unread(d);
					if (this.refusal(d.init) !== undefined) continue;
					out.push(...this.expression(d.init, { ...scope, returned: false }));
				}
				return out;
			}
			case "ExpressionStatement":
				return this.expression(s.expression, { ...scope, returned: false });
			case "IfStatement": {
				const test = node(unwrap(s.test)) as Node;
				const out = this.expression(test, { ...scope, returned: false });
				const taken = this.statement(node(s.consequent), scope);
				const otherwise =
					s.alternate === null || s.alternate === undefined
						? []
						: this.statement(node(s.alternate), scope);
				if (taken.length > 0 || otherwise.length > 0) {
					out.push({
						kind: "branch",
						when: codeText(this.source, test),
						steps: taken,
						...(otherwise.length === 0 ? {} : { else: otherwise }),
					});
				}
				return out;
			}
			case "ForOfStatement": {
				if (s.await === true) break;
				if (this.holdsYield(s.left)) throw new Unread(s);
				const out = this.expression(s.right, { ...scope, returned: false });
				const entries = this.registryWalked(s);
				if (entries !== undefined) this.walked.push(entries);
				const steps = this.inLoop(s, () => this.statement(node(s.body), scope));
				if (entries !== undefined) this.walked.pop();
				if (steps.length > 0) {
					out.push({
						kind: "each",
						of: `${codeText(this.source, s.left as AnyNode)} of ${codeText(this.source, s.right as AnyNode)}`,
						steps,
					});
				}
				return out;
			}
			case "ReturnStatement": {
				const argument = node(unwrap(s.argument));
				if (argument === undefined)
					return [{ kind: "answer", text: "undefined" }];
				const yielded = this.yielded(argument);
				if (yielded !== undefined) {
					const refused = this.refusal(yielded);
					if (refused !== undefined) {
						this.reached.add(argument);
						return [refused];
					}
				}
				const out = this.expression(argument, {
					...scope,
					returned: yielded !== undefined,
				});
				out.push({ kind: "answer", text: this.answerText(argument) });
				return out;
			}
		}
		throw new Unread(s);
	}

	protected inLoop<T>(_loop: Node, read: () => T): T {
		return read();
	}

	protected yielded(n: unknown): Node | undefined {
		const y = node(unwrap(n));
		return y?.type === "YieldExpression" && y.delegate === true
			? node(unwrap(y.argument))
			: undefined;
	}

	protected answerText(argument: Node): string {
		const inner = this.yielded(argument);
		if (inner === undefined) return codeText(this.source, argument);
		const { pipes } = this.piped(inner);
		for (const p of pipes) {
			const call = asCall(p);
			if (call !== undefined && this.isEffect(call.callee, "as")) {
				return codeText(this.source, call.arguments[0] as AnyNode);
			}
		}
		return codeText(this.source, inner);
	}

	protected refusal(n: unknown): ReadStep | undefined {
		const value = node(unwrap(n));
		if (value === undefined) return undefined;
		const name = identifierName(value);
		if (name !== undefined) {
			const bound = localBinding(this.source, name, value);
			if (
				bound?.kind !== "variable" ||
				bound.keyword !== "const" ||
				bound.path?.length !== 0
			) {
				return undefined;
			}
			return this.refusal(bound.init);
		}
		const call = asCall(value);
		if (call === undefined) return undefined;
		const told = this.isImport(call.callee, RUNTIME, "refuseAndTell");
		if (!told && !this.isImport(call.callee, ENGINE, "refuse")) {
			return undefined;
		}
		const words = told ? call.arguments.slice(1) : call.arguments;
		const [reason, next, kind] = words;
		if (
			words.length < 2 ||
			words.length > 3 ||
			node(reason) === undefined ||
			node(next) === undefined ||
			(kind !== undefined && literalText(kind) === undefined)
		) {
			throw new Unread(call as never);
		}
		const written = kind === undefined ? undefined : literalText(kind);
		return {
			kind: "refuse",
			reason: codeText(this.source, reason as AnyNode),
			next: codeText(this.source, next as AnyNode),
			...(written === undefined ? {} : { refusal: written }),
		};
	}

	protected piped(n: Node): { base: Node; pipes: unknown[] } {
		const pipes: unknown[] = [];
		let base = n;
		for (;;) {
			const call = asCall(base);
			const m = staticMember(unwrap(call?.callee));
			if (
				call === undefined ||
				m === undefined ||
				identifierName(m.property) !== "pipe"
			)
				break;
			pipes.unshift(...call.arguments);
			const inner = node(unwrap(m.object));
			if (inner === undefined) break;
			base = inner;
		}
		return { base, pipes };
	}

	protected expression(value: unknown, scope: Scope): ReadStep[] {
		const n = node(unwrap(value));
		if (n === undefined) return [];
		if (FUNCTION_NODES.includes(n.type)) {
			if (this.holdsYield(n.body)) {
				throw new Unread(n);
			}
			return [];
		}
		if (n.type === "YieldExpression") {
			if (n.delegate !== true) throw new Unread(n);
			this.reached.add(n);
			return this.yieldStep(node(unwrap(n.argument)) as Node, scope);
		}
		if (n.type === "ConditionalExpression") {
			const out = this.expression(n.test, scope);
			const taken = this.expression(n.consequent, scope);
			const otherwise = this.expression(n.alternate, scope);
			if (taken.length > 0 || otherwise.length > 0) {
				out.push({
					kind: "branch",
					when: codeText(this.source, node(unwrap(n.test)) as AnyNode),
					steps: taken,
					...(otherwise.length === 0 ? {} : { else: otherwise }),
				});
			}
			return out;
		}
		if (
			n.type === "LogicalExpression" ||
			(n.type === "AssignmentExpression" &&
				LOGICAL_ASSIGNMENTS.includes(String(n.operator)))
		) {
			const out = this.expression(n.left, scope);
			const right = this.expression(n.right, scope);
			if (right.some((x) => x.kind !== "rule" && x.kind !== "caller")) {
				throw new Unread(n);
			}
			return [...out, ...right];
		}
		if (
			n.type === "AssignmentExpression" &&
			["ObjectPattern", "ArrayPattern"].includes(String(node(n.left)?.type)) &&
			this.holdsYield(n.left)
		) {
			throw new Unread(n);
		}
		if (
			n.type === "ChainExpression" &&
			this.holdsYield(this.shortCircuited(n))
		) {
			throw new Unread(n);
		}
		const out: ReadStep[] = [];
		for (const child of this.children(n))
			out.push(...this.expression(child, scope));
		if (n.type === "CallExpression") {
			const rule = this.rule(n);
			if (rule !== undefined) out.push(rule);
		}
		return out;
	}

	protected shortCircuited(chain: Node): unknown[] {
		const links: Node[] = [];
		for (
			let at = node(unwrap(chain.expression));
			at?.type === "CallExpression" || at?.type === "MemberExpression";
			at = node(unwrap(at.type === "CallExpression" ? at.callee : at.object))
		) {
			links.push(at);
		}
		let innermost = -1;
		links.forEach((l, i) => {
			if (l.optional === true) innermost = i;
		});
		return links
			.slice(0, innermost + 1)
			.flatMap((l) =>
				l.type === "CallExpression"
					? ((l.arguments as unknown[]) ?? [])
					: l.computed === true
						? [l.property]
						: [],
			);
	}

	protected children(n: Node): Node[] {
		const out: Node[] = [];
		for (const [key, value] of Object.entries(n)) {
			if (
				key === "parent" ||
				key === "typeArguments" ||
				key === "typeAnnotation"
			)
				continue;
			if (
				n.type === "MemberExpression" &&
				key === "property" &&
				n.computed !== true
			)
				continue;
			if (n.type === "Property" && key === "key" && n.computed !== true)
				continue;
			if (Array.isArray(value)) {
				for (const v of value) {
					const c = node(v);
					if (c !== undefined) out.push(c);
				}
			} else {
				const c = node(value);
				if (c !== undefined) out.push(c);
			}
		}
		return out.sort((a, b) => a.start - b.start);
	}

	protected holdsYield(n: unknown): boolean {
		let found = false;
		const visit = (x: unknown): void => {
			if (found) return;
			if (Array.isArray(x)) {
				for (const v of x) visit(v);
				return;
			}
			const c = node(x);
			if (c === undefined) return;
			if (c.type === "YieldExpression") {
				found = true;
				return;
			}
			for (const [key, value] of Object.entries(c)) {
				if (key !== "parent") visit(value);
			}
		};
		visit(n);
		return found;
	}

	protected isCaller(n: unknown): boolean {
		const value = node(unwrap(n));
		if (value === undefined) return false;
		const inner = this.yielded(value);
		if (inner !== undefined) return this.isImport(inner, ENGINE, "Caller");
		const name = identifierName(value);
		if (name === undefined) return false;
		const bound = localBinding(this.source, name, value);
		return (
			bound?.kind === "variable" &&
			bound.keyword === "const" &&
			bound.path?.length === 0 &&
			this.isCaller(bound.init)
		);
	}

	protected rule(call: Node): ReadStep | undefined {
		const args = (call.arguments as unknown[]) ?? [];
		if (!args.some((a) => this.isCaller(a))) return undefined;
		const name = identifierName(call.callee);
		const at = node(unwrap(call.callee));
		if (name === undefined || at === undefined) return undefined;
		const b = this.imported(name, at);
		if (
			b === undefined ||
			b.typeOnly ||
			b.form !== "named" ||
			!b.specifier.startsWith(".")
		) {
			return undefined;
		}
		if (this.definer(name, at) !== undefined) return undefined;
		const target = targetOf(this.given.layer, this.file, b.specifier);
		if (target === undefined) return undefined;
		return {
			kind: "rule",
			name: b.name ?? name,
			file: target,
			text: codeText(this.source, call),
		};
	}

	protected yieldStep(argument: Node, scope: Scope): ReadStep[] {
		const { base, pipes } = this.piped(argument);
		const refused = this.refusal(base);
		if (refused !== undefined) {
			if (pipes.length > 0) throw new Unread(argument);
			return [refused];
		}
		if (this.isImport(base, ENGINE, "Caller")) {
			if (pipes.length > 0) throw new Unread(argument);
			return [{ kind: "caller" }];
		}
		const call = asCall(base);
		if (call === undefined) {
			throw new Unread(argument);
		}
		const out: ReadStep[] = [];
		const within = { ...scope, returned: false };
		for (const a of call.arguments) {
			const handed = this.handed(call as unknown as Node, a);
			out.push(
				...(handed === undefined
					? this.expression(a, within)
					: this.yieldStep(handed, within)),
			);
		}
		const own = this.callStep(call as unknown as Node, scope);
		out.push(...own);
		const label = this.labelOf(call as unknown as Node);
		for (const p of pipes)
			out.push(...this.pipeStep(node(unwrap(p)) as Node, label, scope));
		return out;
	}

	protected handed(call: Node, argument: unknown): Node | undefined {
		const callee = node(unwrap(call.callee)) as Node;
		const outer = identifierName(callee);
		if (
			outer === undefined ||
			this.definer(outer, callee)?.kind !== "repository"
		) {
			return undefined;
		}
		const inner = node(unwrap(argument));
		const called = asCall(inner)?.callee;
		const name = identifierName(called);
		if (
			name === undefined ||
			localBinding(this.source, name, called as AnyNode) !== undefined
		) {
			return undefined;
		}
		const own = this.fileFunction(name);
		return own !== undefined &&
			this.generator(this.answered(own as Node)) !== undefined
			? inner
			: undefined;
	}

	protected labelOf(call: Node): string {
		const callee = node(unwrap(call.callee)) as Node;
		const m = staticMember(callee);
		if (m !== undefined && identifierName(m.property) === "run") {
			return codeText(this.source, m.object as AnyNode);
		}
		return codeText(this.source, callee);
	}

	protected registryWalked(
		s: Node,
	): { entry: string; registry: Registry } | undefined {
		const of = asCall(unwrap(s.right));
		const callee = staticMember(unwrap(of?.callee));
		const [given, ...more] = of?.arguments ?? [];
		const name = identifierName(unwrap(given));
		const at = node(unwrap(given));
		const pattern = node(
			(node(s.left)?.declarations as { id?: unknown }[] | undefined)?.[0]?.id,
		);
		const entry =
			pattern?.type === "ArrayPattern"
				? identifierName((pattern.elements as unknown[])[1])
				: undefined;
		if (
			more.length > 0 ||
			identifierName(callee?.object) !== "Object" ||
			identifierName(callee?.property) !== "entries" ||
			name === undefined ||
			at === undefined ||
			entry === undefined ||
			localBinding(this.source, name, at) !== undefined
		) {
			return undefined;
		}
		const registry = registryOf(this.given.layer, this.file, name);
		return registry === undefined ? undefined : { entry, registry };
	}

	protected walkedSteps(call: Node, callee: Node): ReadStep[] | undefined {
		const member = staticMember(callee);
		const entry = identifierName(member?.object);
		const key = identifierName(member?.property);
		const within = this.walked.findLast((each) => each.entry === entry);
		if (within === undefined || key === undefined) return undefined;
		return [...within.registry].map(([, definers]) => {
			const found = definers.get(key);
			if (found === undefined) throw new Unread(call);
			return {
				kind:
					found.kind === "gateway"
						? "gateway"
						: this.given.writes(found)
							? "write"
							: "read",
				name: found.name,
				file: found.file,
				text: codeText(this.source, call as never),
			};
		});
	}

	protected callStep(call: Node, scope: Scope): ReadStep[] {
		const callee = node(unwrap(call.callee)) as Node;
		const service = this.serviceRun(call);
		if (service !== undefined) return [service];
		const walked = this.walkedSteps(call, callee);
		if (walked !== undefined) return walked;
		if (this.isImport(callee, ENGINE, "spend")) {
			return [{ kind: "spend", text: codeText(this.source, call) }];
		}
		if (this.isEffect(callee, "try")) return this.tried(call);
		if (this.isEffect(callee, "orDie")) {
			const sent = this.sent(call);
			if (sent !== undefined) return [sent];
		}
		if (this.isImport(callee, RUNTIME, ADMISSION)) return [this.admitted(call)];
		if (this.isImport(callee, ENGINE, "stageMessage")) {
			return [this.message(call, call)];
		}
		const name = identifierName(callee);
		if (name !== undefined) {
			const found = this.definer(name, callee);
			if (found?.kind === "repository" || found?.kind === "gateway") {
				this.reached.add(callee);
			}
			if (found?.kind === "repository") {
				return [
					{
						kind: this.given.writes(found) ? "write" : "read",
						name: found.name,
						file: found.file,
						text: codeText(this.source, call),
					},
				];
			}
			if (found?.kind === "gateway") {
				return [
					{
						kind: "gateway",
						name: found.name,
						file: found.file,
						text: codeText(this.source, call),
					},
				];
			}
			const helper =
				localBinding(this.source, name, callee) === undefined
					? this.fileFunction(name)
					: undefined;
			if (helper !== undefined) {
				if (scope.helpers.has(helper)) throw new Unread(call);
				const generator = this.generator(this.answered(helper as Node));
				if (generator === undefined) {
					throw new Unread(call);
				}
				this.reached.add(callee);
				const steps = this.body(generator, {
					helpers: new Set([...scope.helpers, helper]),
					returned: true,
				});
				this.unreached(helper);
				return [{ kind: "call", name, steps }];
			}
		}
		throw new Unread(call);
	}

	protected sent(call: Node): ReadStep | undefined {
		const args = (call.arguments as unknown[]) ?? [];
		const staged = node(unwrap(args[0]));
		if (
			args.length !== 1 ||
			staged?.type !== "CallExpression" ||
			!this.isImport(staged.callee, ENGINE, "stageMessage")
		) {
			return undefined;
		}
		return this.message(staged, call);
	}

	protected message(staged: Node, at: Node): ReadStep {
		const opening = this.opening((staged.arguments as unknown[])[0]);
		const text = codeText(this.source, staged);
		if (opening === undefined || !/^[a-z]+:/.test(opening)) {
			throw new Unread(at);
		}
		if (!opening.startsWith("outside:")) return { kind: "message", text };
		const name = OUTSIDE_PARTY.exec(opening)?.[1];
		if (name === undefined) throw new Unread(at);
		return { kind: "deliver", name, text };
	}

	protected opening(to: unknown): string | undefined {
		const n = node(unwrap(to));
		if (n === undefined) return undefined;
		const text = literalText(n);
		if (text !== undefined) return text;
		const name = identifierName(n);
		if (name !== undefined) return this.constant(name, n);
		if (n.type !== "TemplateLiteral") return undefined;
		const quasis = n.quasis as { value: { cooked: string | null } }[];
		const first = quasis[0]?.value.cooked ?? "";
		const hole = node(unwrap((n.expressions as unknown[])[0]));
		const held = identifierName(hole);
		return first !== "" || held === undefined || hole === undefined
			? first
			: this.constant(held, hole);
	}

	protected constant(name: string, at: AnyNode): string | undefined {
		if (localBinding(this.source, name, at) !== undefined) return undefined;
		for (const statement of this.source.program.body) {
			const declared =
				statement.type === "ExportNamedDeclaration"
					? statement.declaration
					: statement;
			if (declared?.type !== "VariableDeclaration" || declared.kind !== "const")
				continue;
			for (const each of declared.declarations) {
				if (identifierName(each.id) === name) return literalText(each.init);
			}
		}
		return undefined;
	}

	protected admitted(call: Node): ReadStep {
		const args = (call.arguments as unknown[]) ?? [];
		const handed = asObject(args[1]);
		const own = args.length === 3 ? asObject(args[2]) : undefined;
		if (
			(args.length !== 2 && own === undefined) ||
			handed === undefined ||
			own?.properties.some((p) => p.type !== "Property" || p.computed)
		)
			throw new Unread(call);
		const steps: ReadStep[] = [];
		for (const p of handed.properties) {
			if (p.type !== "Property" || p.computed) throw new Unread(call);
			const at = node(unwrap(p.value));
			const name = identifierName(at);
			const found =
				name === undefined || at === undefined
					? undefined
					: this.definer(name, at);
			if (found === undefined) continue;
			if (found.kind !== "repository" || at === undefined) {
				throw new Unread(call);
			}
			this.reached.add(at);
			const key = node(p.key);
			if (key !== undefined) this.reached.add(key);
			steps.push({
				kind: this.given.writes(found) ? "write" : "read",
				name: found.name,
				file: found.file,
				text: codeText(this.source, p as never),
			});
		}
		return { kind: "call", name: ADMISSION, library: RUNTIME, steps };
	}

	protected effectHelper(name: string): AnyNode | undefined {
		const fn = this.fileFunction(name);
		const answered = fn === undefined ? undefined : this.answered(fn as Node);
		const call = asCall(answered);
		return call !== undefined && this.isEffect(call.callee, "gen")
			? fn
			: undefined;
	}

	protected fileFunction(name: string): AnyNode | undefined {
		const bindings = this.given.layer.bindingsOf(this.file);
		if (bindings?.imports.has(name)) return undefined;
		const declared = bindings?.declared.get(name);
		const read = node(unwrap(declared?.read));
		if (read === undefined) return undefined;
		if (read.type === "FunctionDeclaration" && read.generator !== true)
			return read;
		return declared?.declarator === true &&
			isFunction(read) &&
			read.generator !== true
			? read
			: undefined;
	}

	protected tried(call: Node): ReadStep[] {
		const object = asObject((call.arguments as unknown[])[0]);
		const attempt =
			object === undefined
				? undefined
				: node(unwrap(propertyValue(object, "try")));
		const caught =
			object === undefined
				? undefined
				: node(unwrap(propertyValue(object, "catch")));
		if (
			attempt === undefined ||
			caught === undefined ||
			!FUNCTION_NODES.includes(attempt.type) ||
			!FUNCTION_NODES.includes(caught.type)
		) {
			throw new Unread(call);
		}
		const tried = this.answered(attempt);
		const made = asObject(this.answered(caught));
		const reason =
			made === undefined ? undefined : propertyValue(made, "reason");
		const next = made === undefined ? undefined : propertyValue(made, "next");
		const kind = made === undefined ? undefined : propertyValue(made, "kind");
		const keys =
			made?.properties.map((p) =>
				p.type === "Property" ? keyName(p) : undefined,
			) ?? [];
		if (
			tried === undefined ||
			made === undefined ||
			reason === undefined ||
			next === undefined ||
			keys.some((k) => k !== "reason" && k !== "next" && k !== "kind") ||
			(kind !== undefined && literalText(kind) === undefined)
		) {
			throw new Unread(call);
		}
		const written = kind === undefined ? undefined : literalText(kind);
		return [
			{
				kind: "branch",
				when: `${codeText(this.source, tried)} throws`,
				steps: [
					{
						kind: "refuse",
						reason: codeText(this.source, reason as AnyNode),
						next: codeText(this.source, next as AnyNode),
						...(written === undefined ? {} : { refusal: written }),
					},
				],
			},
		];
	}

	protected pipeStep(p: Node, label: string, scope: Scope): ReadStep[] {
		if (this.holdsYield(p)) {
			throw new Unread(p);
		}
		const call = asCall(p);
		if (call !== undefined && this.isEffect(call.callee, "as")) return [];
		if (call !== undefined && this.isEffect(call.callee, "catchTag")) {
			const [tag, handler] = call.arguments;
			const name = literalText(tag);
			if (name === undefined || call.arguments.length !== 2) {
				throw new Unread(p);
			}
			return [this.handled(label, name, node(unwrap(handler)), scope, p)];
		}
		throw new Unread(p);
	}

	protected handled(
		label: string,
		tag: string,
		handler: Node | undefined,
		scope: Scope,
		at: Node,
	): ReadStep {
		const answered =
			handler === undefined || !FUNCTION_NODES.includes(handler.type)
				? undefined
				: this.answered(handler);
		const when = `${label} fails ${tag}`;
		const refused = answered === undefined ? undefined : this.refusal(answered);
		if (refused !== undefined)
			return { kind: "branch", when, steps: [refused] };
		const call = asCall(answered);
		if (
			call !== undefined &&
			this.isEffect(call.callee, "succeed") &&
			scope.returned
		) {
			const value = call.arguments[0];
			return {
				kind: "branch",
				when,
				steps: [
					{
						kind: "answer",
						text:
							node(value) === undefined
								? "undefined"
								: codeText(this.source, value as AnyNode),
					},
				],
			};
		}
		throw new Unread(at);
	}
}
