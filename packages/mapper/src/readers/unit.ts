import type { Manifest } from "../manifest.js";
import type {
	ReadScope,
	ReadServiceOptions,
	ServiceReading,
} from "../reading.js";
import type { Tree } from "../tree.js";
import type {
	DatabaseTaker,
	EntryPoint,
	WrittenPolicy,
} from "../vocabulary.js";
import type { CommandSighting } from "./command-registry.js";
import type { FactsRead } from "./facts.js";
import type { PortReading } from "./port-calls.js";
import type { TemplateSighting } from "./templates.js";

export type UnitInput = {
	root: string;
	service: string;
	tree: Tree;
	manifest: Manifest;
	options: ReadServiceOptions;
};

export type Reading = ServiceReading & {
	entryPoints?: EntryPoint[];
	templates?: TemplateSighting[];
	facts?: FactsRead[];
	commands?: CommandSighting[];
	ports?: PortReading[];
	databaseTakers?: DatabaseTaker[];
	policies?: WrittenPolicy[];
};

export type UnitReading = { reading: Reading; scope: ReadScope };

export type ReaderUnit = {
	readonly name: string;
	read(input: UnitInput): UnitReading;
};

function merged<T>(lists: readonly (readonly T[])[]): T[] {
	const earlier = new Set<string>();
	const out: T[] = [];
	for (const list of lists) {
		const keys = list.map((entry) => JSON.stringify(entry));
		list.forEach((entry, i) => {
			if (!earlier.has(keys[i] as string)) out.push(entry);
		});
		for (const key of keys) earlier.add(key);
	}
	return out;
}

function mergedOrAbsent<T>(
	lists: readonly (readonly T[] | undefined)[],
): T[] | undefined {
	const given = lists.filter((l): l is readonly T[] => l !== undefined);
	const out = merged(given);
	return out.length === 0 ? undefined : out;
}

function mergedWhenGiven<T>(
	lists: readonly (readonly T[] | undefined)[],
): T[] | undefined {
	const given = lists.filter((l): l is readonly T[] => l !== undefined);
	return given.length === 0 ? undefined : merged(given);
}

const MERGES: {
	[K in keyof Reading]-?: (values: readonly Reading[K][]) => Reading[K];
} = {
	sightings: merged,
	sessions: (values) => values.some((v) => v),
	tables: merged,
	pages: merged,
	routes: mergedOrAbsent,
	unresolved: merged,
	writes: merged,
	reads: mergedOrAbsent,
	handlers: mergedOrAbsent,
	tableReads: mergedOrAbsent,
	flows: mergedOrAbsent,
	tools: mergedOrAbsent,
	services: mergedOrAbsent,
	repositories: mergedOrAbsent,
	gateways: mergedOrAbsent,
	entryPoints: mergedOrAbsent,
	templates: mergedWhenGiven,
	facts: mergedOrAbsent,
	commands: mergedOrAbsent,
	ports: mergedOrAbsent,
	callers: mergedOrAbsent,
	databaseTakers: mergedOrAbsent,
	policies: mergedOrAbsent,
	schema: (values) => values.find((v) => v !== undefined),
	stack: (values) => values.find((v) => v !== undefined),
	gate: (values) => values.find((v) => v !== undefined),
	holdings: (values) => values.find((v) => v !== undefined),
	retentions: (values) => values.find((v) => v !== undefined),
};

export function composeReadings(
	answers: readonly { name: string; answer: UnitReading }[],
): UnitReading {
	const [only, ...more] = answers;
	if (only === undefined) {
		throw new Error("a reader's list holds at least one unit");
	}
	if (more.length === 0) return only.answer;
	const readings = answers.map((a) => a.answer.reading);
	const reading: Record<string, unknown> = {};
	for (const key of Object.keys(MERGES) as (keyof typeof MERGES)[]) {
		const merge = MERGES[key] as (values: readonly unknown[]) => unknown;
		const value = merge(readings.map((r) => r[key]));
		if (value !== undefined) reading[key] = value;
	}
	return {
		reading: reading as Reading,
		scope: {
			clients: [...new Set(answers.flatMap((a) => a.answer.scope.clients))],
		},
	};
}
