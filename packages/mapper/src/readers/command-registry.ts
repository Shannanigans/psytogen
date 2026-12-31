import type { CallExpression } from "oxc-parser";
import { configExports } from "../config-values.js";
import type { FormName } from "../forms.js";
import { PLACES } from "../layout.js";
import type { ServiceOffer } from "../reading.js";
import { compareText, normalisePath } from "../tree.js";
import { entryFiles } from "./entry-points.js";
import { engineOf, FLOW_PACKAGE } from "./flow-calls.js";
import { localBinding } from "./origin.js";
import type { UnreadText } from "./prisma.js";
import {
	definerKey,
	runnerOf,
	type StructureContext,
	serviceRun,
	serviceWords,
} from "./services.js";
import { importCandidates, TEST_FILE } from "./shapes.js";
import {
	type AnyNode,
	identifierName,
	isNode,
	literalText,
	parse,
	type Source,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import type { ReaderUnit, UnitInput, UnitReading } from "./unit.js";
import {
	type FileBindings,
	fileBindings,
	firstLineOf,
	type IsRead,
	nameResolution,
	namesOf,
	type Region,
	spanRegion,
	type WalkCode,
	type WalkNode,
	walkNode,
} from "./walk.js";

export type CommandSighting = {
	kind: "command";
	name: string;
	file: string;
	needs?: string[];
	offers?: ServiceOffer;
};

type Node = AnyNode & Record<string, unknown>;

const REGISTRY = PLACES.commandRegistry.path;
const COMMANDS = "COMMANDS";

const FUNCTIONS: ReadonlySet<string> = new Set([
	"ArrowFunctionExpression",
	"FunctionExpression",
	"FunctionDeclaration",
]);

function keyOf(property: Node): string | undefined {
	if (property.computed === true) return undefined;
	return identifierName(property.key) ?? stringValue(property.key);
}

function constantsOf(source: Source): Map<string, unknown> {
	const found = new Map<string, unknown>();
	for (const statement of source.program.body as unknown as Node[]) {
		const d = (
			statement.type === "ExportNamedDeclaration"
				? statement.declaration
				: statement
		) as Node | null | undefined;
		if (d?.type !== "VariableDeclaration" || d.kind !== "const") continue;
		for (const x of d.declarations as Node[]) {
			const name = identifierName(x.id);
			if (name !== undefined) found.set(name, x.init);
		}
	}
	return found;
}

function registryOf(
	source: Source,
): { statement: Node; value: unknown } | { away: Node } {
	for (const statement of source.program.body as unknown as Node[]) {
		if (statement.type === "ExportAllDeclaration") return { away: statement };
		if (statement.type !== "ExportNamedDeclaration") continue;
		const d = statement.declaration as Node | null;
		const names =
			d === null
				? (statement.specifiers as Node[]).map(
						(sp) => identifierName(sp.exported) ?? stringValue(sp.exported),
					)
				: d.type === "VariableDeclaration"
					? (d.declarations as Node[]).map(
							(x) => identifierName(x.id) ?? COMMANDS,
						)
					: [identifierName(d.id)];
		if (!names.includes(COMMANDS)) continue;
		const x =
			d?.type === "VariableDeclaration" && d.kind === "const"
				? (d.declarations as Node[]).find(
						(x) => identifierName(x.id) === COMMANDS,
					)
				: undefined;
		return x === undefined ? { away: statement } : { statement, value: x.init };
	}
	const [first] = source.program.body as unknown as Node[];
	return { away: first ?? (source.program as unknown as Node) };
}

export function readCommandRegistry(input: UnitInput): UnitReading {
	const { root, tree, manifest, options } = input;
	const files = new Set(tree.files.map((f) => f.path));
	const isKnown = (file: string): boolean =>
		(file.endsWith(".ts") || file.endsWith(".tsx")) &&
		!file.endsWith(".d.ts") &&
		!TEST_FILE.test(file) &&
		files.has(file);
	const sources = new Map<string, Source>();
	const parsed = (file: string): Source => {
		const cached = sources.get(file);
		if (cached !== undefined) return cached;
		const source = parse(root, file);
		sources.set(file, source);
		return source;
	};
	const bindings = new Map<Source, FileBindings>();
	const bindingsOf = (source: Source): FileBindings => {
		let b = bindings.get(source);
		if (b === undefined) {
			b = fileBindings(source);
			bindings.set(source, b);
		}
		return b;
	};
	const layer: StructureContext = {
		sourceOf: (file) => (isKnown(file) ? parsed(file) : undefined),
		bindingsOf: (file) =>
			isKnown(file) ? bindingsOf(parsed(file)) : undefined,
	};
	const constants = new Map<Source, Map<string, unknown>>();
	const constantsIn = (source: Source): Map<string, unknown> => {
		let c = constants.get(source);
		if (c === undefined) {
			c = constantsOf(source);
			constants.set(source, c);
		}
		return c;
	};
	const code: WalkCode = {
		isKnown,
		parsed,
		bindingsOf,
		packages: options.packages ?? [],
		entries: entryFiles(root, tree),
		engine: engineOf(FLOW_PACKAGE),
	};

	const unresolved: UnreadText[] = [];
	const sent = new Set<string>();
	const away = (source: Source, node: AnyNode): void => {
		const key = JSON.stringify(["away", source.file]);
		if (sent.has(key)) return;
		sent.add(key);
		unresolved.push({
			file: source.file,
			text: `the command registry: ${firstLineOf(source, node)}`,
			form: "command",
		});
	};

	const entryOf = (
		source: Source,
		name: string,
	): { source: Source; init: unknown } | undefined => {
		const binding = bindingsOf(source).imports.get(name);
		if (binding === undefined) {
			const consts = constantsIn(source);
			return consts.has(name) ? { source, init: consts.get(name) } : undefined;
		}
		if (binding.typeOnly || binding.form !== "named") return undefined;
		const file = importCandidates(source.file, binding.specifier).find(isKnown);
		if (file === undefined) return undefined;
		const target = parsed(file);
		const local = bindingsOf(target).exported.get(binding.name ?? "");
		const consts = constantsIn(target);
		return local !== undefined && consts.has(local)
			? { source: target, init: consts.get(local) }
			: undefined;
	};

	const provider = configExports(root, input.service);
	const configName = (label: string): string | undefined => {
		if (provider === undefined) return undefined;
		const prefix = `${provider.env}:`;
		if (!label.startsWith(prefix)) return undefined;
		const name = label.slice(prefix.length);
		return provider.secrets.has(name) ? name : undefined;
	};
	const walkFrom = (
		startNode: WalkNode,
	): { needs: string[]; offers: ServiceOffer | undefined } => {
		const visited = new Set<string>();
		const read: Region[] = [];
		const isRead: IsRead = (source, node) =>
			read.some((r) => r.source === source && r.holds(node));
		const needed = new Set<string>();
		const ran = new Map<string, ServiceOffer>();
		let unnamed = false;
		const runs = (region: Region): void => {
			walk(region.node ?? region.source.program, (node) => {
				if (node.type !== "CallExpression" || !region.holds(node)) return;
				const call = node as unknown as CallExpression;
				const service = serviceRun(layer, region.source, call);
				if (service === undefined) {
					if (runnerOf(layer, region.source, call) === "runService") {
						unnamed = true;
					}
					return;
				}
				ran.set(definerKey(service), {
					name: serviceWords(layer, service).name,
					file: service.file,
				});
			});
		};
		const stop = (
			source: Source,
			at: AnyNode,
			reason: string,
			form?: FormName,
		): void => {
			const key = JSON.stringify(["stop", source.file, at.start, at.end]);
			if (sent.has(key)) return;
			sent.add(key);
			unresolved.push({
				file: source.file,
				text: `the walk stops, ${reason}: ${firstLineOf(source, at)}`,
				...(form === undefined ? {} : { form }),
			});
		};
		const visit = (node: WalkNode): void => {
			if (visited.has(node.key)) return;
			visited.add(node.key);
			read.push(node.region);
			const { source } = node.region;
			runs(node.region);
			const children: WalkNode[] = [];
			for (const name of namesOf(node.region)) {
				if ("dynamic" in name) {
					stop(source, name.dynamic, "a dynamic import", "import");
					continue;
				}
				if (localBinding(source, name.id.name, name.id) !== undefined) {
					continue;
				}
				const leads = nameResolution(code, source, name.id.name, isRead);
				if (leads === undefined) continue;
				if ("stop" in leads) {
					stop(source, name.at, leads.stop);
					continue;
				}
				const value = configName(leads.follow.label);
				if (value !== undefined) {
					needed.add(value);
					continue;
				}
				if (
					provider !== undefined &&
					source.file === provider.env &&
					leads.follow.source.file === provider.env
				) {
					continue;
				}
				children.push(walkNode(leads.follow));
			}
			for (const child of children) visit(child);
		};
		visit(startNode);
		const [only] = ran.values();
		const offers = ran.size === 1 && !unnamed ? only : undefined;
		return { needs: [...needed].sort(compareText), offers };
	};

	const commands: CommandSighting[] = [];
	const named = new Set<string>();
	for (const m of manifest.modules) {
		const dir = normalisePath(m.path);
		const registry = dir === "" ? REGISTRY : `${dir}/${REGISTRY}`;
		if (!files.has(registry)) continue;
		const source = parsed(registry);
		const registryRead = registryOf(source);
		if ("away" in registryRead) {
			away(source, registryRead.away);
			continue;
		}
		const array = unwrap(registryRead.value);
		if (!isNode(array) || array.type !== "ArrayExpression") {
			away(source, registryRead.statement);
			continue;
		}
		for (const element of (array as Node).elements as (Node | null)[]) {
			if (element === null || element.type === "SpreadElement") {
				away(source, element ?? (array as Node));
				continue;
			}
			let entrySource = source;
			let object = unwrap(element) as Node;
			if (object.type === "Identifier") {
				const found = entryOf(source, object.name as string);
				if (found !== undefined) {
					entrySource = found.source;
					object = unwrap(found.init) as Node;
				}
			}
			if (!isNode(object) || object.type !== "ObjectExpression") {
				away(source, element);
				continue;
			}
			const property = (key: string): Node | undefined =>
				(object.properties as Node[]).find(
					(p) => p.type === "Property" && keyOf(p) === key,
				);
			const nameProperty = property("name");
			const name =
				nameProperty === undefined
					? undefined
					: literalText(nameProperty.value);
			if (name === undefined || named.has(name)) {
				away(entrySource, nameProperty ?? object);
				continue;
			}
			named.add(name);
			const sighting: CommandSighting = {
				kind: "command",
				name,
				file: entrySource.file,
			};
			commands.push(sighting);
			const runProperty = property("run");
			const run =
				runProperty === undefined
					? undefined
					: (unwrap(runProperty.value) as Node);
			let root: WalkNode | undefined;
			if (
				run?.type === "ArrowFunctionExpression" ||
				run?.type === "FunctionExpression"
			) {
				root = {
					region: spanRegion(entrySource, run),
					label: `${entrySource.file}:run`,
					key: `${entrySource.file}\u0000${run.start}`,
				};
			} else if (run?.type === "Identifier") {
				const leads = nameResolution(
					code,
					entrySource,
					run.name as string,
					() => false,
				);
				if (
					leads !== undefined &&
					"follow" in leads &&
					FUNCTIONS.has((unwrap(leads.follow.node) as Node).type)
				) {
					root = walkNode(leads.follow);
				}
			}
			if (root === undefined) {
				away(entrySource, runProperty ?? object);
				continue;
			}
			const { needs, offers } = walkFrom(root);
			sighting.needs = needs;
			if (offers !== undefined) sighting.offers = offers;
		}
	}

	commands.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.name, b.name),
	);
	unresolved.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.text, b.text),
	);
	return {
		reading: {
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			unresolved,
			writes: [],
			...(commands.length === 0 ? {} : { commands }),
		},
		scope: { clients: [] },
	};
}

export const commandRegistry: ReaderUnit = {
	name: "command-registry",
	read: readCommandRegistry,
};
