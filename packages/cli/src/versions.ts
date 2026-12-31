import {
	describeFailure,
	type FactVersionCount,
	type FailedVersion,
	failedVersions,
	type OpenVersionCount,
	openVersions,
	postgresStore,
	readFactVersions,
} from "@psytogen/flow";
import {
	type CheckOutput,
	canonicalJson,
	currentVersion,
	isAgentType,
	type Manifest,
	MIGRATION_WORDS,
	type MigrationWay,
	unreadableAt,
	type VersionsTable,
} from "@psytogen/mapper";
import { Effect } from "effect";
import type { TextOrJson } from "./inputs.js";
import { failedNamed } from "./journal-rows.js";

export type JournalVersions = {
	readonly facts: ReadonlyArray<FactVersionCount>;
	readonly open: ReadonlyArray<OpenVersionCount>;
	readonly failed: ReadonlyMap<string, ReadonlyArray<FailedVersion>>;
};

export type CurrentVersions = ReadonlyMap<string, string>;

export type ReadVersions = (
	databaseUrl: string,
	current: CurrentVersions,
) => Promise<JournalVersions>;

export type PackageVersions = Readonly<
	Record<
		string,
		{
			readonly version: string;
			readonly migrations: Record<string, MigrationWay>;
		}
	>
>;

export type FlowVersions = {
	flow: string;
	module?: string;
	current?: string;
	versions: {
		version: string;
		open: number;
		failed?: { count: number; newest: readonly string[] };
		erased?: { count: number; newest: readonly string[] };
		migration?: MigrationWay;
	}[];
};

const readJournalVersions: ReadVersions = async (databaseUrl, current) => ({
	facts: await readFactVersions(databaseUrl),
	...(await Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(databaseUrl), (store) =>
				Effect.all({
					open: openVersions(store),
					failed: Effect.forEach(current, ([flow, version]) =>
						Effect.map(
							failedVersions(store, { flow, version }),
							(failed) => [flow, failed] as const,
						),
					).pipe(Effect.map((each) => new Map(each))),
				}),
			),
		).pipe(Effect.mapError((error) => new Error(describeFailure(error)))),
	)),
});

export const versionedByPackage = (manifest: Manifest): string[] =>
	manifest.modules.flatMap((m) => [
		...(m.flows ?? []).filter(isAgentType).map((f) => f.name),
		...(m.gateways ?? []).flatMap((g) =>
			g.delivery === undefined ? [] : [g.delivery.name],
		),
	]);

type CodedFlow = {
	readonly module: string;
	readonly current?: string;
	readonly migrations: Record<string, MigrationWay>;
};

const codedFlows = (
	manifest: Manifest,
	packages: PackageVersions,
): Map<string, CodedFlow> => {
	const coded = new Map<string, CodedFlow>();
	for (const m of manifest.modules) {
		for (const f of m.flows ?? []) {
			const current = f.version ?? packages[f.name]?.version;
			coded.set(f.name, {
				module: m.name,
				...(current === undefined ? {} : { current }),
				migrations: f.migrations ?? {},
			});
		}
		for (const { delivery } of m.gateways ?? []) {
			if (delivery === undefined) continue;
			const { version: current, migrations = {} } =
				packages[delivery.name] ?? {};
			coded.set(delivery.name, {
				module: m.name,
				...(current === undefined ? {} : { current }),
				migrations,
			});
		}
	}
	return coded;
};

export function flowVersions(
	manifest: Manifest,
	packages: PackageVersions,
	open: ReadonlyArray<OpenVersionCount>,
	failed: ReadonlyMap<string, ReadonlyArray<FailedVersion>>,
): FlowVersions[] {
	const coded = codedFlows(manifest, packages);
	return [...new Set([...coded.keys(), ...open.map((row) => row.flow)])]
		.sort(compareText)
		.map((flow) => {
			const counts = new Map(
				open
					.filter((row) => row.flow === flow)
					.map((row) => [row.version, row.count]),
			);
			const failedAt = (whole: boolean) =>
				new Map(
					failed
						.get(flow)
						?.filter((each) => (each.erased === undefined) === whole)
						.map(({ version, count, newest }) => [version, { count, newest }]),
				);
			const ends = failedAt(true);
			const gone = failedAt(false);
			const { migrations: stated = {}, ...code } = coded.get(flow) ?? {};
			const migrations = new Map(Object.entries(stated));
			return {
				flow,
				...code,
				versions: [
					...new Set([
						...counts.keys(),
						...ends.keys(),
						...gone.keys(),
						...migrations.keys(),
					]),
				]
					.sort(compareText)
					.map((version) => {
						const migration = migrations.get(version);
						const failed = ends.get(version);
						const erased = gone.get(version);
						return {
							version,
							open: counts.get(version) ?? 0,
							...(failed === undefined ? {} : { failed }),
							...(erased === undefined ? {} : { erased }),
							...(migration === undefined ? {} : { migration }),
						};
					}),
			};
		});
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export function versionsTable(
	manifest: Manifest,
	output: CheckOutput,
	rows: ReadonlyArray<FactVersionCount>,
): VersionsTable {
	return {
		modules: (output.evolution ?? []).map((read) => {
			const declared = manifest.modules.find((m) => m.name === read.module);
			const kinds = [
				...new Set([
					...(declared?.entities ?? []).flatMap((e) =>
						(e.facts ?? []).map((f) => f.name),
					),
					...Object.keys(read.versions),
				]),
			].sort(compareText);
			return {
				module: read.module,
				file: read.file,
				kinds: kinds.map((kind) => ({
					kind,
					current: currentVersion(read, kind),
					versions: rows
						.filter((row) => row.kind === kind)
						.sort((a, b) => a.version - b.version)
						.map((row) => ({
							version: row.version,
							count: row.count,
							...(unreadableAt(read, kind, row.version)
								? { unreadable: true as const }
								: {}),
						})),
				})),
			};
		}),
	};
}

export const unreadableFacts = (table: VersionsTable): string[] =>
	table.modules.flatMap((m) =>
		m.kinds.flatMap((k) =>
			k.versions.flatMap((v) =>
				v.unreadable === true
					? [`${m.module}.${k.kind} at version ${v.version}`]
					: [],
			),
		),
	);

export function versionsText(table: VersionsTable): string {
	const lines: string[] = [];
	let kinds = 0;
	let facts = 0;
	let unreadable = 0;
	for (const m of table.modules) {
		for (const k of m.kinds) {
			kinds += 1;
			const parts = k.versions.map((v) => {
				facts += v.count;
				if (v.unreadable === true) unreadable += 1;
				const noun = v.count === 1 ? "fact" : "facts";
				return `version ${v.version}: ${v.count} ${noun}${v.unreadable === true ? ", unreadable" : ""}`;
			});
			lines.push(
				`${m.module}.${k.kind} · current ${k.current} · ${parts.length === 0 ? "no facts" : parts.join(" · ")}`,
			);
		}
	}
	lines.push(`kinds: ${kinds} · facts: ${facts} · unreadable: ${unreadable}`);
	return `${lines.join("\n")}\n`;
}

export function flowsText(flows: readonly FlowVersions[]): string {
	if (flows.length === 0) return "";
	let open = 0;
	let left = 0;
	let failed = 0;
	let erased = 0;
	const lines = flows.flatMap((each) => {
		const { flow, module, current, versions } = each;
		const parts = versions.map((v) => {
			open += v.open;
			failed += v.failed?.count ?? 0;
			erased += v.erased?.count ?? 0;
			const count = `version ${v.version}: ${v.open === 0 ? "none" : v.open} open${v.failed === undefined ? "" : `, ${v.failed.count} failed`}${v.erased === undefined ? "" : `, ${v.erased.count} failed and erased`}`;
			if (module !== undefined && current === undefined) return count;
			if (v.version === current) return count;
			left += v.open;
			return [
				count,
				"not run by this code",
				...(module === undefined
					? []
					: [
							v.migration === undefined
								? "no migration stated"
								: `a migration ${MIGRATION_WORDS[v.migration]}`,
						]),
			].join(", ");
		});
		const code =
			module === undefined
				? "not in the code: restore the flow, or end each (psytogen end <flow id> --reason <text>)"
				: `current ${current ?? "not read"}`;
		return [
			[flow, code, ...(parts.length === 0 ? ["none open"] : parts)].join(" · "),
			...versions.flatMap((v) =>
				v.failed === undefined
					? []
					: [
							`  failed at version ${v.version}: ${failedNamed(v.failed.count, v.failed.newest)}; next: psytogen migrate <flow id>, one at a time`,
						],
			),
			...versions.flatMap((v) =>
				v.erased === undefined
					? []
					: [
							`  failed at version ${v.version} and erased, which no migration takes: ${failedNamed(v.erased.count, v.erased.newest)}`,
						],
			),
		];
	});
	lines.push(
		`flows: ${flows.length} · open: ${open} · not run by this code: ${left} · failed at another version: ${failed}${erased === 0 ? "" : ` · and erased: ${erased}`}`,
	);
	return `${lines.join("\n")}\n`;
}

export async function versionsOutput(
	manifest: Manifest,
	output: CheckOutput,
	databaseUrl: string,
	format: TextOrJson,
	packages: PackageVersions,
	read: ReadVersions = readJournalVersions,
): Promise<{ text: string; unreadable: boolean }> {
	const current = new Map(
		[...codedFlows(manifest, packages)].flatMap(([name, flow]) =>
			flow.current === undefined ? [] : [[name, flow.current] as const],
		),
	);
	const { facts, open, failed } = await read(databaseUrl, current);
	const table = versionsTable(manifest, output, facts);
	const flows = flowVersions(manifest, packages, open, failed);
	return {
		text:
			format === "json"
				? canonicalJson({ ...table, flows })
				: `${versionsText(table)}${flowsText(flows)}`,
		unreadable: unreadableFacts(table).length > 0,
	};
}
