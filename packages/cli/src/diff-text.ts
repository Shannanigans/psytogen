import {
	type CheckOutput,
	type DatabaseTaker,
	type Difference,
	type DiffOutput,
	type DiffSide,
	describeCaller,
	describeDatabaseTaker,
	describePolicyVersion,
	describePortDifference,
	describeStep,
	diffPorts,
	everyStep,
	type FieldMark,
	type FlowInput,
	flowOutlines,
	formatPath,
	inputWords,
	isUnread,
	MIGRATION_WORDS,
	type MigrationWay,
	markWords,
	migrationWords,
	type Painter,
	PLAIN,
	type PolicyVersion,
	type PortDifference,
	type Retention,
	type SightingDifference,
	type StackEntry,
	type Step,
	serialiseDiffOutput,
	type Tone,
	type Whose,
	type WrittenCaller,
	type WrittenPolicy,
	whoseWords,
} from "@psytogen/mapper";
import type { ChangeLine } from "@psytogen/observatory/model";
import { clean } from "./ansi.js";
import type { Terminal } from "./inputs.js";
import { paintingOf } from "./mapping.js";
import { changeWords, outlineChange } from "./outlines.js";
import { oneLine } from "./text.js";

function parts(key: string): string[] {
	return key.split("\u0000");
}

function isUnreadText(side: CheckOutput | undefined, key: string): boolean {
	const checker = (side?.report.unresolved ?? []).some(
		(u) => `${u.file}\u0000${u.specifier}` === key,
	);
	const reader = (side?.reading?.unresolved ?? []).some(
		(u) => `${u.file}\u0000${u.text}` === key,
	);
	return reader && !checker;
}

export type DiffGroup =
	| "differences"
	| "flows"
	| "entry points"
	| "templates"
	| "ports"
	| "sightings";

export type DiffLine = {
	readonly group: DiffGroup;
	readonly count?: true;
	readonly indent?: string;
	readonly sign?: "+" | "-" | "~";
	readonly text: string;
	readonly tone?: Tone;
	readonly difference?: Difference;
	readonly path?: readonly string[];
	readonly sighting?: SightingDifference;
};

type Line = Omit<DiffLine, "group">;

const SIGN = { added: "+", removed: "-", changed: "~" } as const;

function sightingLine(d: SightingDifference, output: DiffOutput): Line {
	const [first = "", second = "", third = ""] = parts(d.key);
	const file = d.file ?? "";
	const line = (text: string): Line => ({
		sign: SIGN[d.kind],
		text,
		tone: d.kind,
		sighting: d,
	});
	switch (d.what) {
		case "surface":
			return line(`sighted surface ${first} (${second}) ${file}`);
		case "command":
			return line(`sighted command ${first} ${file}`);
		case "page":
			return line(`sighted page ${second} (${first})`);
		case "table":
			return line(`sighted table ${d.key}`);
		case "write":
			return line(`sighted write ${first} ${second} ${third}`);
		case "excused":
			return line(`excused ${first} ${second} ${third}`);
		case "deviation":
			return line(`deviation ${d.key}`);
		case "unresolved": {
			const side = d.kind === "added" ? output.b.check : output.a.check;
			const rest = d.key.slice(first.length + 1);
			return line(
				isUnreadText(side, d.key)
					? `unresolved ${first}: ${rest}`
					: `unresolved ${first} -> ${rest}`,
			);
		}
		case "import":
			return line(
				`import into unmanaged code ${first} -> ${d.key.slice(first.length + 1)}`,
			);
	}
}

function stepsText(d: Difference): string | undefined {
	if (
		d.path[0] !== "modules" ||
		(d.path[2] !== "services" && d.path[2] !== "flows") ||
		d.path[4] !== "steps"
	)
		return undefined;
	const value = d.kind === "added" ? d.after : d.before;
	if (d.kind === "changed") return undefined;
	if (d.path.length === 5 && Array.isArray(value)) {
		const steps = value as Step[];
		return isUnread(steps)
			? describeStep(steps[0] as Step)
			: `${everyStep(steps).length} step${everyStep(steps).length === 1 ? "" : "s"}`;
	}
	return d.path.length > 5 && typeof value === "object" && value !== null
		? describeStep(value as Step)
		: undefined;
}

function stackText(d: Difference): string | undefined {
	if (d.path[0] !== "requestStack" || d.kind === "changed") return undefined;
	const value = d.kind === "added" ? d.after : d.before;
	if (d.path.length === 1 && Array.isArray(value))
		return `${value.length} ${value.length === 1 ? "entry" : "entries"}`;
	const e = value as Partial<StackEntry> | undefined;
	return d.path.length !== 2 || e?.kind === undefined
		? undefined
		: `${e.kind} ${e.name}${e.from === undefined ? "" : ` (${e.from})`}`;
}

function callerText(d: Difference): string | undefined {
	if (d.path[0] !== "callers" || d.kind === "changed") return undefined;
	const c = (d.kind === "added" ? d.after : d.before) as WrittenCaller;
	return `${c.file}: ${describeCaller(c)}`;
}

function takerText(d: Difference): string | undefined {
	if (d.path[0] !== "databaseTakers" || d.kind === "changed") return undefined;
	const t = (d.kind === "added" ? d.after : d.before) as DatabaseTaker;
	return `${t.file}: ${describeDatabaseTaker(t)}`;
}

function policyText(d: Difference): string | undefined {
	if (d.path[0] !== "policies" || d.kind === "changed") return undefined;
	const value = d.kind === "added" ? d.after : d.before;
	const words = (v: PolicyVersion) => `${describePolicyVersion(v)} (${v.text})`;
	if (d.path.length === 4) return words(value as PolicyVersion);
	if (d.path.length !== 2) return undefined;
	const { asks, versions } = value as WrittenPolicy;
	return `asks ${asks}; ${versions.map((v) => `version ${v.version} ${words(v)}`).join("; ")}`;
}

function retentionText(d: Difference): string | undefined {
	if (d.path[0] !== "retentions" || d.kind === "changed") return undefined;
	return ((d.kind === "added" ? d.after : d.before) as Retention).kept;
}

function baseText(d: Difference): string | undefined {
	const value = d.kind === "added" ? d.after : d.before;
	return d.path[0] === "clients" &&
		d.path.length === 2 &&
		typeof value === "object" &&
		value !== null &&
		"base" in value
		? `base ${JSON.stringify(value.base)}`
		: undefined;
}

function versionText(d: Difference): string | undefined {
	const value = d.kind === "added" ? d.after : d.before;
	return d.path[0] === "modules" &&
		d.path[2] === "entities" &&
		d.path[4] === "facts" &&
		d.path.length === 7 &&
		d.path[6] === "version" &&
		typeof value === "number"
		? String(value)
		: undefined;
}

function migrationText(d: Difference): string | undefined {
	if (
		d.path[0] !== "modules" ||
		d.path[2] !== "flows" ||
		d.path[4] !== "migrations"
	)
		return undefined;
	if (d.kind === "changed")
		return `${MIGRATION_WORDS[d.before as MigrationWay]} -> ${MIGRATION_WORDS[d.after as MigrationWay]}`;
	const value = d.kind === "added" ? d.after : d.before;
	return d.path.length === 5
		? `from ${migrationWords(value as Record<string, MigrationWay>).join(", ")}`
		: MIGRATION_WORDS[value as MigrationWay];
}

function inputText(d: Difference): string | undefined {
	if (d.path[0] !== "modules" || d.path[2] !== "flows" || d.path[4] !== "input")
		return undefined;
	if (d.kind === "changed")
		return `${inputWords(d.before as FlowInput)} -> ${inputWords(d.after as FlowInput)}`;
	return inputWords((d.kind === "added" ? d.after : d.before) as FlowInput);
}

function markText(d: Difference): string | undefined {
	const given = d.kind === "added" ? d.after : d.before;
	const words =
		d.path.at(-2) === "marks" &&
		(given as Partial<FieldMark>)?.mark !== undefined
			? (value: unknown) => markWords(value as FieldMark)
			: d.path[4] === "steps" && d.path.at(-1) === "whose"
				? (value: unknown) => whoseWords(value as Whose)
				: undefined;
	if (words === undefined) return undefined;
	return d.kind === "changed"
		? `${words(d.before)} -> ${words(d.after)}`
		: words(given);
}

function differenceLine(d: Difference): Line {
	const path = formatPath(d.path);
	const step =
		markText(d) ??
		stepsText(d) ??
		stackText(d) ??
		callerText(d) ??
		takerText(d) ??
		policyText(d) ??
		retentionText(d) ??
		inputText(d) ??
		migrationText(d) ??
		(d.kind === "changed" ? undefined : (baseText(d) ?? versionText(d)));
	return {
		sign: SIGN[d.kind],
		text:
			step !== undefined
				? `${path}: ${step}`
				: d.kind === "changed"
					? `${path}: ${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}`
					: path,
		tone: d.kind,
		difference: d,
	};
}

function entryPointLines(d: Difference): Line[] {
	const line = (text: string): Line => ({
		sign: SIGN[d.kind],
		text,
		tone: d.kind,
		difference: d,
	});
	const [, specifier, field, name] = d.path;
	const value = d.kind === "added" ? d.after : d.before;
	if (d.kind !== "changed" && d.path.length === 1 && Array.isArray(value)) {
		const names = value.map((e) =>
			typeof e === "object" && e !== null && "name" in e ? e.name : undefined,
		);
		if (names.every((n) => typeof n === "string")) {
			return names.map((n) => line(`entry point ${n}`));
		}
	}
	if (d.kind !== "changed" && d.path.length === 2) {
		return [line(`entry point ${specifier}`)];
	}
	if (d.kind !== "changed" && d.path.length === 4) {
		const text = typeof value === "string" ? value : name;
		if (field === "values") {
			return [line(`${specifier} ${text}`)];
		}
		if (field === "types") {
			return [line(`${specifier} type ${text}`)];
		}
		if (field === "exports") {
			return [line(`${specifier} exports ${text}`)];
		}
	}
	if (d.kind !== "changed" && d.path.length === 3 && field === "packed") {
		return [line(`${specifier} packed`)];
	}
	if (
		d.kind !== "changed" &&
		d.path.length === 3 &&
		field === "exports" &&
		Array.isArray(value)
	) {
		return value.map((f) => line(`${specifier} exports ${String(f)}`));
	}
	if (d.kind === "changed" && d.path.length === 3 && field === "file") {
		return [
			line(
				`${specifier} file: ${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}`,
			),
		];
	}
	return [differenceLine(d)];
}

function flowLines(output: DiffOutput): Line[] {
	const before = flowOutlines(output.a.manifest);
	const lines = Object.entries(flowOutlines(output.b.manifest)).flatMap(
		([flow, is]): Line[] => {
			const was = before[flow];
			const change =
				was?.version === is.version ? outlineChange(was, is) : undefined;
			const [module = ""] = flow.split(".");
			return change === undefined
				? []
				: [
						{
							sign: "~",
							text: oneLine(
								`${flow}: version ${is.version} on both sides · ${changeWords(change)}; an instance open at it goes on by the newer code`,
							),
							tone: "changed",
							path: ["modules", module, "flows", flow],
						},
					];
		},
	);
	return lines.length === 0
		? []
		: [
				{
					count: true,
					text: `flows changed with their version the same: ${lines.length}`,
					tone: "label",
				},
				...lines,
			];
}

function byCodeUnit(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function isTemplatePath(path: readonly string[]): boolean {
	return path[0] === "modules" && path[2] === "templates";
}

function isPortPath(path: readonly string[]): boolean {
	return path[0] === "modules" && path[2] === "ports";
}

function namesOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((e: unknown) =>
		typeof e === "object" &&
		e !== null &&
		"name" in e &&
		typeof e.name === "string"
			? [e.name]
			: [],
	);
}

function templateLines(differences: readonly Difference[]): Line[] {
	type Each = {
		module: string;
		name: string;
		whole?: "added" | "removed";
		from?: Difference;
		oneSide: boolean;
		files: Difference[];
	};
	const each = new Map<string, Each>();
	const at = (module: string, name: string): Each => {
		const key = `${module}\u0000${name}`;
		const found = each.get(key);
		if (found !== undefined) return found;
		const fresh: Each = { module, name, oneSide: false, files: [] };
		each.set(key, fresh);
		return fresh;
	};
	for (const d of differences) {
		if (!isTemplatePath(d.path)) continue;
		const [, module = "", , name, field] = d.path;
		if (name === undefined) {
			const whole = d.kind === "added" ? "added" : "removed";
			for (const n of namesOf(d.kind === "added" ? d.after : d.before)) {
				const t = at(module, n);
				t.whole = whole;
				t.from = d;
			}
			continue;
		}
		const t = at(module, name);
		if (d.path.length === 4) {
			t.whole = d.kind === "added" ? "added" : "removed";
			t.from = d;
		} else if (field === "files" && d.path.length === 5) {
			t.oneSide = true;
		} else if (field === "files" && d.path.length === 6) {
			t.files.push(d);
		}
	}
	if (each.size === 0) return [];
	const tally = { changed: 0, added: 0, removed: 0 };
	const lines: Line[] = [];
	const sorted = [...each.values()].sort(
		(a, b) => byCodeUnit(a.module, b.module) || byCodeUnit(a.name, b.name),
	);
	for (const t of sorted) {
		const name = `${t.module}.${t.name}`;
		if (t.whole !== undefined) {
			tally[t.whole] += 1;
			lines.push({
				sign: SIGN[t.whole],
				text: name,
				tone: t.whole,
				...(t.from === undefined ? {} : { difference: t.from }),
			});
			continue;
		}
		tally.changed += 1;
		if (t.oneSide) {
			lines.push({
				sign: "~",
				text: `${name}: read on one side only`,
				tone: "changed",
			});
		} else {
			const n = { changed: 0, added: 0, removed: 0 };
			for (const f of t.files) n[f.kind] += 1;
			lines.push({
				sign: "~",
				text: `${name}: changed ${n.changed} · added ${n.added} · removed ${n.removed}`,
				tone: "changed",
			});
		}
		if (t.oneSide) continue;
		for (const f of [...t.files].sort((a, b) =>
			byCodeUnit(a.path[5] ?? "", b.path[5] ?? ""),
		)) {
			lines.push({
				indent: "  ",
				sign: SIGN[f.kind],
				text: f.path[5] ?? "",
				tone: f.kind,
				difference: f,
			});
		}
	}
	return [
		{
			count: true,
			text: `templates: changed ${tally.changed} · added ${tally.added} · removed ${tally.removed}`,
			tone: "label",
		},
		...lines,
	];
}

const PORT_TONE: Readonly<Record<PortDifference["kind"], Tone>> = {
	"port-added": "added",
	"port-removed": "removed",
	interface: "changed",
	contract: "changed",
	binding: "changed",
	"adapter-added": "added",
	"adapter-removed": "removed",
	"adapter-moved": "changed",
	"adapter-rates": "changed",
	check: "changed",
};

const PORT_SIGN: Readonly<
	Record<PortDifference["kind"], "+" | "-" | "~" | undefined>
> = {
	"port-added": "+",
	"port-removed": "-",
	interface: "~",
	contract: "~",
	binding: "~",
	"adapter-added": "+",
	"adapter-removed": "-",
	"adapter-moved": "~",
	"adapter-rates": "~",
	check: undefined,
};

const PORT_WHOLE: ReadonlySet<PortDifference["kind"]> = new Set([
	"port-added",
	"port-removed",
]);

function portLines(output: DiffOutput): Line[] {
	const differences = diffPorts(output.a.manifest, output.b.manifest, {
		a: output.a.check,
		b: output.b.check,
	});
	if (differences.length === 0) return [];
	const lines: Line[] = [];
	let heading: string | undefined;
	for (const d of differences) {
		const at = `${d.port} (${d.module})`;
		if (at !== heading) lines.push({ indent: "  ", text: at });
		heading = at;
		const sign = PORT_SIGN[d.kind];
		const words = describePortDifference(d);
		lines.push({
			indent: "    ",
			...(sign === undefined ? {} : { sign }),
			text: sign === undefined ? words : words.slice(sign.length + 1),
			tone: PORT_TONE[d.kind],
			path: [
				"modules",
				d.module,
				"ports",
				d.port,
				...(PORT_WHOLE.has(d.kind) ? [] : [d.kind]),
			],
		});
	}
	const n = differences.filter((d) => d.kind !== "check").length;
	return [{ count: true, text: `ports: ${n}`, tone: "label" }, ...lines];
}

export function diffLines(output: DiffOutput): DiffLine[] {
	const count = { added: 0, removed: 0, changed: 0 };
	const general = output.differences.filter(
		(d) =>
			d.path[0] !== "entryPoints" &&
			!isTemplatePath(d.path) &&
			!isPortPath(d.path),
	);
	const of =
		(group: DiffGroup) =>
		(line: Line): DiffLine => ({ group, ...line });
	const lines: DiffLine[] = general.map((d) => {
		count[d.kind] += 1;
		return of("differences")(differenceLine(d));
	});
	lines.push({
		group: "differences",
		count: true,
		text: `differences: ${general.length} · added ${count.added} · removed ${count.removed} · changed ${count.changed}`,
		tone: "label",
	});
	lines.push(...flowLines(output).map(of("flows")));
	const entries = output.differences
		.filter((d) => d.path[0] === "entryPoints")
		.flatMap(entryPointLines);
	if (entries.length > 0) {
		const signed = (sign: "+" | "-" | "~") =>
			entries.filter((line) => line.sign === sign).length;
		lines.push(
			{
				group: "entry points",
				count: true,
				text: `entry points: ${entries.length} · added ${signed("+")} · removed ${signed("-")} · changed ${signed("~")}`,
				tone: "label",
			},
			...entries.map(of("entry points")),
		);
	}
	lines.push(...templateLines(output.differences).map(of("templates")));
	lines.push(...portLines(output).map(of("ports")));
	const sightings = output.sightingDifferences;
	if (sightings !== undefined) {
		const moved = { added: 0, removed: 0 };
		for (const d of sightings) {
			moved[d.kind] += 1;
			lines.push(of("sightings")(sightingLine(d, output)));
		}
		const deviations = (side: DiffSide) =>
			side.check?.report.deviations.length ?? 0;
		lines.push({
			group: "sightings",
			count: true,
			text: `sightings: added ${moved.added} · removed ${moved.removed} · deviations ${deviations(output.a)} → ${deviations(output.b)}`,
			tone: "label",
		});
	}
	return lines;
}

export function renderDiffText(
	output: DiffOutput,
	{
		paint = PLAIN,
		clean = (text: string) => text,
	}: { paint?: Painter; clean?: (text: string) => string } = {},
): string {
	return `${diffLines(output)
		.map(({ indent, sign, text: built, tone }) => {
			const text = clean(built);
			const whole = sign === undefined ? text : `${sign} ${text}`;
			return `${indent ?? ""}${tone === undefined ? whole : paint(whole, tone)}`;
		})
		.join("\n")}\n`;
}

const MARKS = { "+": "added", "-": "removed", "~": "changed" } as const;

const CHECKED: ReadonlySet<SightingDifference["what"]> = new Set([
	"deviation",
	"excused",
]);

export function changeLines(diff: DiffOutput): ChangeLine[] {
	return diffLines(diff).flatMap((l) => {
		const path = l.path ?? l.difference?.path;
		return l.count === true ||
			l.sign === undefined ||
			(l.group === "sightings" &&
				(l.sighting === undefined || !CHECKED.has(l.sighting.what)))
			? []
			: [
					{
						mark: MARKS[l.sign],
						text: l.text,
						...(path === undefined ? {} : { path }),
					},
				];
	});
}

export function diffText(
	differs: DiffOutput,
	format: string,
	terminal: Terminal,
): string {
	if (format === "json") return serialiseDiffOutput(differs);
	const { paint, tty } = paintingOf(terminal);
	return renderDiffText(differs, {
		paint,
		...(tty ? { clean: (line: string) => clean(line) } : {}),
	});
}
