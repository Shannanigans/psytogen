import type { Manifest, ManifestModule } from "./manifest.js";
import type { FieldMarks } from "./marks.js";
import { everyStep, isAgentType } from "./steps.js";
import { compareText } from "./text.js";
import type { Flow, Retention } from "./vocabulary.js";

export type HeldEntry = {
	name: string;
	stays?: string;
	gateway?: { name: string; file: string };
};

export type StatedPeriod = { kind: string; days: number };

export type RetentionsRead = {
	file: string;
	entries: readonly HeldEntry[];
	periods: readonly StatedPeriod[];
	whole: boolean;
};

const STREAMS = "streams";

export const AGENT_MEMORY = "Memory";

const NAMES =
	"name an entry of holdings.ts, a flow or an agent type, as Order.fulfil, or an entity, as Order";

export type StreamKinds = {
	flows: ReadonlySet<string>;
	entities: ReadonlySet<string>;
};

export const streamKinds = (
	modules: readonly Pick<ManifestModule, "entities" | "flows">[],
): StreamKinds => ({
	flows: new Set(modules.flatMap((m) => (m.flows ?? []).map((f) => f.name))),
	entities: new Set(modules.flatMap((m) => m.entities.map((e) => e.name))),
});

export function kindProblem(
	kind: string,
	entries: readonly HeldEntry[],
	{ flows, entities }: StreamKinds,
): string | undefined {
	const entry = entries.find((e) => e.name === kind);
	if (entry !== undefined) return entry.stays;
	return flows.has(kind) || entities.has(kind)
		? undefined
		: `it names nothing this project holds: ${NAMES}`;
}

export const refusedPeriods = (
	{ entries, periods }: Pick<RetentionsRead, "entries" | "periods">,
	kinds: StreamKinds,
): { kind: string; why: string }[] =>
	periods.flatMap(({ kind }, at) => {
		const why =
			periods.findIndex((p) => p.kind === kind) === at
				? kindProblem(kind, entries, kinds)
				: "it is stated twice: state one period a kind";
		return why === undefined ? [] : [{ kind, why }];
	});

const personal = (marks: FieldMarks | undefined): boolean =>
	Object.values(marks ?? {}).some((m) => m.mark === "personal");

const flowHoldsText = (f: Flow): boolean =>
	isAgentType(f) ||
	personal(f.marks) ||
	Object.values(f.waits ?? {}).some((w) => personal(w.marks)) ||
	everyStep(f.steps ?? []).some((s) => "whose" in s && s.whose !== undefined);

export function retentionsOf(
	{ modules }: Pick<Manifest, "modules">,
	{ entries, periods, whole }: RetentionsRead,
	gatewayName: (gateway: { name: string; file: string }) => string,
): Retention[] {
	const flows = modules.flatMap((m) => m.flows ?? []);
	const kinds = streamKinds(modules);
	const remembers = flows.some((f) => f.memory !== undefined);
	const keptOf = (name: string, held: boolean): string | undefined => {
		const period =
			kindProblem(name, entries, kinds) === undefined
				? periods.find((p) => p.kind === name)
				: undefined;
		if (period !== undefined)
			return `${period.days} days after their last active day${name === AGENT_MEMORY && remembers ? ", never an always-on agent's" : ""}`;
		return held && whole ? "until its person is erased" : undefined;
	};
	const listed = (
		name: string,
		kept: string | undefined,
		gateway?: HeldEntry["gateway"],
	): Retention[] =>
		kept === undefined
			? []
			: [{ name, kept, ...(gateway && { gateway: gatewayName(gateway) }) }];
	const streams = new Map([
		...flows.map((f) => [f.name, flowHoldsText(f)] as const),
		...modules
			.flatMap((m) => m.entities)
			.map(
				(e) =>
					[e.name, (e.facts ?? []).some((f) => personal(f.marks))] as const,
			),
	]);
	return [
		...entries
			.filter((e) => e.name !== STREAMS)
			.flatMap((e) =>
				listed(e.name, e.stays ?? keptOf(e.name, true), e.gateway),
			),
		...[...streams]
			.sort(([a], [b]) => compareText(a, b))
			.flatMap(([name, held]) => listed(name, keptOf(name, held))),
	];
}
