import { globSync, readFileSync } from "node:fs";
import { join, posix, sep } from "node:path";
import { packageParts, resolveImport } from "../checker.js";
import { placeUnder } from "../layout.js";
import { compareText } from "../tree.js";
import type { Adapter } from "../vocabulary.js";
import type { UnreadText } from "./prisma.js";
import { asFunction, TEST_FILE } from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	ENGINE,
	identifierName,
	literalText,
	type Source,
	staticMember,
	unwrap,
	walk,
} from "./syntax.js";
import type { ReaderUnit } from "./unit.js";
import {
	eachExportCall,
	type FileBindings,
	firstLineOf,
	flowExport,
	moduleFiles,
} from "./walk.js";

export const PORT_FORM =
	'a port is export const <name>Port = port("<name>", contract), contract a const of its file taking the interface its file exports';
export const ADAPTER_FORM =
	'an adapter is export const <name> = adapter(<port>, "<name>", make), its port imported by name';
export const BIND_FORM =
	"a port is bound once, const <name> = bind(<port>, { <adapter>, … }, <VARIABLE>), its adapters and its variable imported by name";

export type PortReading = {
	name: string;
	module: string;
	file: string;
	contract: string;
	members: string[];
	adapters: Adapter[];
	variable?: string;
	gateways?: { name: string; file: string }[];
};

type Node = AnyNode & Record<string, unknown>;
type Call = { source: Source; call: Node; name?: string };
type Read = {
	reading: Omit<PortReading, "adapters">;
	key: string;
	priced: boolean;
	adapters: Map<string, Adapter>;
};

const byModuleAndName = (
	a: { module: string; name: string },
	b: { module: string; name: string },
) => compareText(a.module, b.module) || compareText(a.name, b.name);

const objectOf = (node: unknown, property?: string) => {
	const member = staticMember(unwrap(node));
	return member === undefined ||
		(property !== undefined && identifierName(member.property) !== property)
		? undefined
		: identifierName(member.object);
};

export const portCalls: ReaderUnit = {
	name: "port-calls",
	read(input) {
		const { root, tree } = input;
		const { files, moduleOf, sourceOf, bindingsOf } = moduleFiles(input);
		const unresolved: UnreadText[] = [];
		const unread = (source: Source, node: AnyNode, form: string) =>
			unresolved.push({
				file: source.file,
				text: `${form}: ${firstLineOf(source, node)}`,
			});
		const keyOf = (file: string, name: string | undefined) => {
			const i =
				name === undefined ? undefined : bindingsOf(file).imports.get(name);
			const target =
				i?.form === "named"
					? resolveImport(tree, file, i.specifier)
					: undefined;
			const local =
				target === undefined || i?.name === undefined
					? undefined
					: bindingsOf(target).exported.get(i.name);
			return local === undefined ? undefined : `${target}\u0000${local}`;
		};

		const calls = { port: [], adapter: [], bind: [] } as Record<
			"port" | "adapter" | "bind",
			Call[]
		>;
		for (const file of files) {
			if (TEST_FILE.test(file)) continue;
			const text = readFileSync(join(root, file), "utf8");
			if (!text.includes(ENGINE) || !/\b(port|adapter|bind)\b/.test(text)) {
				continue;
			}
			const source = sourceOf(file);
			eachExportCall(source, bindingsOf(file), ENGINE, (call, kind, bound) => {
				if (kind !== "port" && kind !== "adapter" && kind !== "bind") return;
				calls[kind].push({
					source,
					call,
					...(bound === undefined ? {} : { name: bound }),
				});
			});
		}

		const exported = (file: string, name: string | undefined) =>
			name !== undefined &&
			[...bindingsOf(file).exported.values()].includes(name);
		const args = (call: Node) => call.arguments as unknown[];
		const ports = new Map<string, Read>();
		for (const { source, call, name } of calls.port) {
			const file = source.file;
			const named = literalText(args(call)[0]);
			const contract = identifierName(args(call)[1]);
			const [taking] =
				asFunction(
					contract === undefined
						? undefined
						: bindingsOf(file).declared.get(contract)?.read,
				)?.params ?? [];
			const annotation = (
				(taking as Node | undefined)?.typeAnnotation as Node | undefined
			)?.typeAnnotation as Node | undefined;
			const members =
				annotation?.type === "TSTypeReference"
					? membersOf(source, identifierName(annotation.typeName))
					: undefined;
			if (
				!exported(file, name) ||
				named === undefined ||
				members === undefined ||
				args(call).length !== 2
			) {
				unread(source, call, PORT_FORM);
				continue;
			}
			const key = `${file}\u0000${name}`;
			ports.set(key, {
				key,
				priced: pricesIn(source, bindingsOf(file)),
				adapters: new Map(),
				reading: {
					name: named,
					module: moduleOf(file) as string,
					file,
					contract: `${name}.contract`,
					members,
				},
			});
		}

		for (const { source, call, name } of calls.adapter) {
			const file = source.file;
			const port = ports.get(keyOf(file, identifierName(args(call)[0])) ?? "");
			const named = literalText(args(call)[1]);
			if (!exported(file, name) || port === undefined || named === undefined) {
				unread(source, call, ADAPTER_FORM);
				continue;
			}
			const packages = new Set<string>();
			for (const { specifier } of bindingsOf(file).imports.values()) {
				const { name } = packageParts(specifier);
				if (
					!specifier.startsWith(".") &&
					name !== "effect" &&
					name !== ENGINE
				) {
					packages.add(name);
				}
			}
			port.adapters.set(`${file}\u0000${name}`, {
				name: named,
				module: moduleOf(file) as string,
				file,
				runs: [],
				packages: [...packages].sort(compareText),
				...(port.priced
					? { rates: ratesOf(source, bindingsOf(file), args(call)[2]) }
					: {}),
			});
		}

		for (const { source, call, name } of calls.bind) {
			const file = source.file;
			const [of, list, variable] = args(call);
			const port = ports.get(keyOf(file, identifierName(of)) ?? "");
			const elements = (asObject(list)?.properties ?? []).map((p) =>
				p.type === "Property" ? identifierName(p.value) : undefined,
			);
			const chosen = identifierName(variable);
			const imported =
				chosen === undefined ? undefined : bindingsOf(file).imports.get(chosen);
			if (
				name === undefined ||
				port === undefined ||
				port.reading.variable !== undefined ||
				elements.some((e) => !port.adapters.has(keyOf(file, e) ?? "")) ||
				imported?.form !== "named" ||
				imported.name === undefined
			) {
				unread(source, call, BIND_FORM);
				continue;
			}
			port.reading.variable = imported.name;
			port.reading.gateways = gatewaysOf(bindingsOf(file), name).map(
				(gateway) => ({ name: gateway, file }),
			);
		}

		const adapters = new Map(
			[...ports.values()].flatMap((p) =>
				[...p.adapters].map(([key, a]) => [key, { port: p.key, a }] as const),
			),
		);
		const live = globSync(
			`${posix.join(input.service, placeUnder("live", "service"))}/**/*.test.ts`,
			{ cwd: root },
		)
			.map((file) => file.split(sep).join("/"))
			.filter((file) => !files.includes(file));
		for (const file of [...files, ...live]) {
			if (!TEST_FILE.test(file)) continue;
			if (!readFileSync(join(root, file), "utf8").includes(".contract(")) {
				continue;
			}
			walk(sourceOf(file).program, (node) => {
				if (node.type !== "CallExpression") return;
				const call = node as Node;
				const port = keyOf(file, objectOf(call.callee, "contract"));
				const made = objectOf(asCall(args(call)[0])?.callee, "make");
				const adapter = adapters.get(keyOf(file, made) ?? "");
				if (
					adapter !== undefined &&
					adapter.port === port &&
					!adapter.a.runs.includes(file)
				) {
					adapter.a.runs.push(file);
				}
			});
		}

		const read = [...ports.values()]
			.map((p) => ({
				...p.reading,
				adapters: [...p.adapters.values()]
					.map((a) => ({ ...a, runs: [...a.runs].sort(compareText) }))
					.sort(byModuleAndName),
			}))
			.sort(byModuleAndName);
		return {
			reading: {
				sightings: [],
				sessions: false,
				tables: [],
				pages: [],
				unresolved,
				writes: [],
				...(read.length === 0 ? {} : { ports: read }),
			},
			scope: { clients: [] },
		};
	},
};

function membersOf(
	source: Source,
	face: string | undefined,
): string[] | undefined {
	for (const statement of source.program.body as unknown as Node[]) {
		const d = (
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: undefined
		) as Node | undefined;
		if (d?.type === "TSInterfaceDeclaration" && identifierName(d.id) === face) {
			return ((d.body as Node).body as Node[]).flatMap((member) => {
				const key = identifierName(member.key);
				return key === undefined ? [] : [key];
			});
		}
	}
	return undefined;
}

function pricesIn(source: Source, b: FileBindings): boolean {
	const ofRate = (local: string | undefined) => {
		const i = local === undefined ? undefined : b.imports.get(local);
		return i?.specifier === ENGINE && i.name === "Rate";
	};
	let found = false;
	for (const statement of source.program.body as unknown as Node[]) {
		const d = statement.declaration as Node | undefined;
		if (d?.type !== "TSInterfaceDeclaration") continue;
		for (const member of (d.body as Node).body as Node[]) {
			if (identifierName(member.key) !== "rate") continue;
			walk(member, (node) => {
				found ||=
					node.type === "TSTypeReference" &&
					ofRate(identifierName((node as Node).typeName));
			});
		}
	}
	return found;
}

const answered = (node: unknown): unknown =>
	unwrap((asFunction(node) as Node | undefined)?.body);

type Fields = ReadonlyMap<string, unknown>;

function fieldsOf(node: unknown): Fields | undefined {
	const listed = asObject(node)?.properties;
	const fields = new Map<string, unknown>();
	for (const p of listed ?? []) {
		const name =
			p.type === "Property" && !p.computed
				? (literalText(p.key) ?? identifierName(p.key))
				: undefined;
		if (p.type !== "Property" || name === undefined || fields.has(name)) {
			return undefined;
		}
		fields.set(name, p.value);
	}
	return listed === undefined ? undefined : fields;
}

function constOf(source: Source, name: string | undefined): unknown {
	for (const statement of source.program.body as unknown as Node[]) {
		if (statement.type !== "VariableDeclaration" || statement.kind !== "const")
			continue;
		for (const d of statement.declarations as Node[]) {
			if (name !== undefined && identifierName(d.id) === name) return d.init;
		}
	}
	return undefined;
}

function lookedUp(b: FileBindings, rate: unknown): string | undefined {
	const params = (asFunction(rate) as Node | undefined)?.params as
		| Node[]
		| undefined;
	const call = asCall(answered(rate));
	const succeed = staticMember(unwrap(call?.callee));
	const effect = b.imports.get(identifierName(succeed?.object) ?? "");
	const looked = unwrap(call?.arguments[0]) as Node | undefined;
	return effect?.specifier === "effect" &&
		effect.name === "Effect" &&
		identifierName(succeed?.property) === "succeed" &&
		call?.arguments.length === 1 &&
		params?.length === 1 &&
		looked?.type === "MemberExpression" &&
		looked.computed === true &&
		identifierName(params[0]) !== undefined &&
		identifierName(looked.property) === identifierName(params[0])
		? identifierName(looked.object)
		: undefined;
}

function ratesOf(
	source: Source,
	b: FileBindings,
	make: unknown,
): NonNullable<Adapter["rates"]> {
	const rate = fieldsOf(answered(make))?.get("rate");
	const table = asCall(constOf(source, lookedUp(b, rate)));
	const listed =
		flowExport(b, identifierName(table?.callee)) === "rates"
			? fieldsOf(table?.arguments[0])
			: undefined;
	return listed === undefined
		? "in code"
		: [...listed].map(([model, value]) => ({
				model,
				price: priceText(b, value) ?? "priced in code",
			}));
}

const numberOf = (node: unknown): number | undefined => {
	const n = unwrap(node) as Node | undefined;
	return n?.type === "Literal" && typeof n.value === "number"
		? n.value
		: undefined;
};

const SIDES = { input: "in", output: "out", cachedInput: "cached" } as const;

function perText(node: unknown, tier = false): string | undefined {
	const fields = fieldsOf(node);
	const words: string[] = [];
	for (const [side, said] of Object.entries(SIDES)) {
		if (fields?.has(side) !== true) {
			if (side === "cachedInput") continue;
			return undefined;
		}
		const value = numberOf(fields.get(side));
		if (value === undefined) return undefined;
		words.push(`${value} ${said}`);
	}
	const from = tier ? numberOf(fields?.get("from")) : undefined;
	if (tier && from === undefined) return undefined;
	return fields?.size === words.length + (tier ? 1 : 0)
		? `${tier ? `from ${from} ` : ""}${words.join(" · ")}`
		: undefined;
}

function datedText(b: FileBindings, node: unknown): string | undefined {
	const fields = fieldsOf(node);
	const from = literalText(fields?.get("from"));
	const rate = priceText(b, fields?.get("rate"));
	return from === undefined || rate === undefined || fields?.size !== 2
		? undefined
		: `from ${from} ${rate}`;
}

function priceText(b: FileBindings, node: unknown): string | undefined {
	const call = asCall(node);
	const [first, ...later] = (call?.arguments ?? []) as unknown[];
	const kind = flowExport(b, identifierName(call?.callee));
	const read =
		kind === "flatRate" && later.length === 0
			? [perText(first)]
			: kind === "tieredRate"
				? [perText(first), ...later.map((tier) => perText(tier, true))]
				: kind === "datedRate"
					? [priceText(b, first), ...later.map((each) => datedText(b, each))]
					: [undefined];
	return read.includes(undefined) ? undefined : read.join(", ");
}

function gatewaysOf(b: FileBindings, bound: string): string[] {
	const names: string[] = [];
	for (const [exportedAs, local] of b.exported) {
		const call = asCall(b.declared.get(local)?.read);
		if (
			flowExport(b, identifierName(call?.callee)) === "gateway" &&
			objectOf(call?.arguments[0]) === bound
		) {
			names.push(exportedAs);
		}
	}
	return names.sort(compareText);
}
