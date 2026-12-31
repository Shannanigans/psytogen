import { type CheckOutput, describeDeviation } from "./check-output.js";
import { checkVerdict } from "./checker.js";
import { canonical, type Manifest } from "./manifest.js";
import { compareText } from "./tree.js";
import {
	type Adapter,
	type AdapterRate,
	type AdapterState,
	adapterState,
	type PolicyVersion,
	type Port,
	ratesText,
} from "./vocabulary.js";

export type Difference = {
	path: string[];
	kind: "added" | "removed" | "changed";
	before?: unknown;
	after?: unknown;
};

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const NEEDS_BRACKETS = /[.[\]"]/;

export function formatPath(path: readonly string[]): string {
	let out = "";
	path.forEach((segment, i) => {
		if (NEEDS_BRACKETS.test(segment)) out += `[${JSON.stringify(segment)}]`;
		else out += i === 0 ? segment : `.${segment}`;
	});
	return out;
}

export function comparePaths(
	a: readonly string[],
	b: readonly string[],
): number {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++) {
		const c = compareText(a[i] as string, b[i] as string);
		if (c !== 0) return c;
	}
	return a.length - b.length;
}

function byName(items: readonly unknown[]): Map<string, unknown> | undefined {
	const out = new Map<string, unknown>();
	for (const item of items) {
		if (!isObject(item) || typeof item.name !== "string") return undefined;
		if (out.has(item.name)) return undefined;
		out.set(item.name, item);
	}
	return out;
}

function byValue(items: readonly unknown[]): Map<string, unknown> | undefined {
	const out = new Map<string, unknown>();
	for (const item of items) {
		if (typeof item !== "string" || out.has(item)) return undefined;
		out.set(item, item);
	}
	return out;
}

const byModel = (rates: readonly AdapterRate[]) =>
	new Map(rates.map((rate) => [rate.model, rate]));

function walkKeyed(
	a: ReadonlyMap<string, unknown>,
	b: ReadonlyMap<string, unknown>,
	path: readonly string[],
	out: Difference[],
): void {
	for (const [key, before] of a) {
		const at = [...path, key];
		if (b.has(key)) walk(before, b.get(key), at, out);
		else out.push({ path: at, kind: "removed", before });
	}
	for (const [key, after] of b) {
		if (!a.has(key)) out.push({ path: [...path, key], kind: "added", after });
	}
}

type StepLine = { path: string[]; key: string; own: Record<string, unknown> };

function stepLinesOf(
	steps: readonly unknown[],
	path: readonly string[],
	depth: number,
	arm: string,
	out: StepLine[],
	unkeyed: readonly string[] = [],
): StepLine[] {
	steps.forEach((step, i) => {
		const at = [...path, String(i)];
		const own: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(isObject(step) ? step : {})) {
			if (k !== "else" && k !== "steps") own[k] = v;
		}
		const keyed = Object.fromEntries(
			Object.entries(own).filter(([k]) => !unkeyed.includes(k)),
		);
		out.push({
			path: at,
			key: JSON.stringify(canonical([depth, arm, keyed])),
			own,
		});
		if (!isObject(step)) return;
		for (const under of ["steps", "else"] as const) {
			const list = step[under];
			if (Array.isArray(list))
				stepLinesOf(list, [...at, under], depth + 1, under, out, unkeyed);
		}
	});
	return out;
}

function walkSteps(
	a: readonly unknown[],
	b: readonly unknown[],
	path: readonly string[],
	out: Difference[],
	unkeyed: readonly string[] = [],
): void {
	const x = stepLinesOf(a, path, 0, "", [], unkeyed);
	const y = stepLinesOf(b, path, 0, "", [], unkeyed);
	const lcs: number[][] = Array.from({ length: x.length + 1 }, () =>
		new Array<number>(y.length + 1).fill(0),
	);
	const at = (i: number, j: number): number => lcs[i]?.[j] ?? 0;
	for (let i = x.length - 1; i >= 0; i--)
		for (let j = y.length - 1; j >= 0; j--)
			(lcs[i] as number[])[j] =
				x[i]?.key === y[j]?.key
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
	let i = 0;
	let j = 0;
	while (i < x.length || j < y.length) {
		const left = x[i];
		const right = y[j];
		if (left !== undefined && right !== undefined && left.key === right.key) {
			const whose = ({ own }: StepLine) =>
				new Map(own.whose === undefined ? [] : [["whose", own.whose]]);
			if (left.own.whose === undefined || right.own.whose === undefined)
				walkKeyed(whose(left), whose(right), right.path, out);
			else
				compareWhole(
					left.own.whose,
					right.own.whose,
					[...right.path, "whose"],
					out,
				);
			i++;
			j++;
		} else if (
			left !== undefined &&
			(right === undefined || at(i + 1, j) >= at(i, j + 1))
		) {
			out.push({ path: left.path, kind: "removed", before: left.own });
			i++;
		} else if (right !== undefined) {
			out.push({ path: right.path, kind: "added", after: right.own });
			j++;
		}
	}
}

function isStepsPath(path: readonly string[]): boolean {
	return (
		path.length === 5 &&
		path[0] === "modules" &&
		(path[2] === "services" || path[2] === "flows") &&
		path[4] === "steps"
	);
}

const BY_LINE = new Set(["requestStack", "callers", "databaseTakers"]);

const isMark = (value: unknown): boolean =>
	isObject(value) &&
	(value.mark === "person" ||
		(value.mark === "personal" && isObject(value.whose)));

const areMarks = (value: unknown): boolean =>
	isObject(value) && Object.values(value).every(isMark);

function compareWhole(
	a: unknown,
	b: unknown,
	path: readonly string[],
	out: Difference[],
): void {
	if (JSON.stringify(canonical(a)) !== JSON.stringify(canonical(b)))
		out.push({ path: [...path], kind: "changed", before: a, after: b });
}

function walk(
	a: unknown,
	b: unknown,
	path: readonly string[],
	out: Difference[],
): void {
	if (Array.isArray(a) && Array.isArray(b) && isStepsPath(path)) {
		walkSteps(a, b, path, out, ["whose"]);
		return;
	}
	if (Array.isArray(a) && Array.isArray(b) && BY_LINE.has(path.join())) {
		walkSteps(a, b, path, out, ["line"]);
		return;
	}
	if (
		Array.isArray(a) &&
		Array.isArray(b) &&
		(path.at(-2) === "fallback" || path.at(-2) === "escalation")
	) {
		const index = (items: readonly unknown[]) =>
			new Map(items.map((item, i) => [String(i), item]));
		walkKeyed(index(a), index(b), path, out);
		return;
	}
	if (
		Array.isArray(a) &&
		Array.isArray(b) &&
		path[0] === "policies" &&
		path[2] === "versions"
	) {
		const byNumber = (versions: readonly unknown[]) =>
			new Map(versions.map((v) => [String((v as PolicyVersion).version), v]));
		walkKeyed(byNumber(a), byNumber(b), path, out);
		return;
	}
	if (
		Array.isArray(a) &&
		Array.isArray(b) &&
		path[2] === "ports" &&
		path.at(-1) === "rates"
	) {
		walkKeyed(byModel(a), byModel(b), path, out);
		return;
	}
	if (Array.isArray(a) && Array.isArray(b)) {
		const na = byName(a);
		const nb = byName(b);
		const va = byValue(a);
		const vb = byValue(b);
		if (na !== undefined && nb !== undefined) {
			walkKeyed(na, nb, path, out);
		} else if (va !== undefined && vb !== undefined) {
			walkKeyed(va, vb, path, out);
		} else {
			const index = (items: readonly unknown[]) =>
				new Map(items.map((item, i) => [String(i), item]));
			walkKeyed(index(a), index(b), path, out);
		}
		return;
	}
	if (isObject(a) && isObject(b) && !isMark(a)) {
		const marked = areMarks(a.marks) || areMarks(b.marks);
		const entries = (side: Obj) =>
			new Map(
				Object.entries(
					marked && side.marks === undefined ? { ...side, marks: {} } : side,
				),
			);
		walkKeyed(entries(a), entries(b), path, out);
		return;
	}
	compareWhole(a, b, path, out);
}

export function diffManifests(a: Manifest, b: Manifest): Difference[] {
	const out: Difference[] = [];
	const lists = (
		["callers", "databaseTakers", "policies", "retentions"] as const
	).filter((key) => a[key] !== undefined || b[key] !== undefined);
	const listed = (m: Manifest) => ({
		...m,
		...Object.fromEntries(lists.map((key) => [key, m[key] ?? []])),
	});
	walk(listed(a), listed(b), [], out);
	return out.sort((x, y) => comparePaths(x.path, y.path));
}

export const SIGHTING_WHATS = [
	"surface",
	"command",
	"page",
	"table",
	"write",
	"excused",
	"deviation",
	"unresolved",
	"import",
] as const;

export type SightingDifference = {
	kind: "added" | "removed";
	what: (typeof SIGHTING_WHATS)[number];
	key: string;
	file?: string;
};

type Keyed = {
	what: SightingDifference["what"];
	key: string;
	file: string | undefined;
	content: string;
};

function itemsOf(output: CheckOutput): Keyed[][] {
	const item = (
		what: SightingDifference["what"],
		key: string,
		file: string | undefined,
		value: unknown,
	): Keyed => ({
		what,
		key,
		file,
		content: JSON.stringify(canonical(value)),
	});
	const reading = output.reading;
	return [
		output.sightings.map((s) =>
			item("surface", `${s.name}\u0000${s.binding}`, s.file, s),
		),
		(reading?.commands ?? []).map((c) =>
			item("command", `${c.name}\u0000${c.file}`, c.file, c),
		),
		(reading?.pages ?? []).map((p) =>
			item("page", `${p.client}\u0000${p.name}`, undefined, p),
		),
		(reading?.tables ?? []).map((t) => item("table", t.name, undefined, t)),
		(reading?.writes ?? []).map((w) =>
			item(
				"write",
				`${w.table}\u0000${w.op}\u0000${w.file}${w.inline === true ? "\u0000inline" : ""}`,
				w.file,
				w,
			),
		),
		output.report.excused.map((e) =>
			item("excused", `${e.table}\u0000${e.op}\u0000${e.file}`, e.file, e),
		),
		output.report.deviations.map((d) =>
			item("deviation", describeDeviation(d), d.file, d),
		),
		output.report.unresolved.map((u) =>
			item("unresolved", `${u.file}\u0000${u.specifier}`, u.file, u),
		),
		(reading?.unresolved ?? []).map((u) =>
			item("unresolved", `${u.file}\u0000${u.text}`, u.file, u),
		),
		output.report.importsIntoUnmanaged.map((i) =>
			item("import", `${i.file}\u0000${i.specifier}`, i.file, i),
		),
	];
}

function onlyIn(from: readonly Keyed[], other: readonly Keyed[]): Keyed[] {
	const held = new Set(other.map((k) => `${k.key}\u0000${k.content}`));
	const seen = new Set<string>();
	return from.filter((k) => {
		const id = `${k.key}\u0000${k.content}`;
		if (held.has(id) || seen.has(id)) return false;
		seen.add(id);
		return true;
	});
}

export function diffReadings(
	a: CheckOutput,
	b: CheckOutput,
): SightingDifference[] {
	const fromA = itemsOf(a);
	const fromB = itemsOf(b);
	const out: { difference: SightingDifference; content: string }[] = [];
	fromA.forEach((itemsA, i) => {
		const itemsB = fromB[i] ?? [];
		for (const [kind, items] of [
			["removed", onlyIn(itemsA, itemsB)],
			["added", onlyIn(itemsB, itemsA)],
		] as const) {
			for (const k of items) {
				out.push({
					difference: {
						kind,
						what: k.what,
						key: k.key,
						...(k.file === undefined ? {} : { file: k.file }),
					},
					content: k.content,
				});
			}
		}
	});
	const order = (what: SightingDifference["what"]) =>
		SIGHTING_WHATS.indexOf(what);
	const rank = (kind: SightingDifference["kind"]) =>
		kind === "removed" ? 0 : 1;
	return out
		.sort(
			(x, y) =>
				order(x.difference.what) - order(y.difference.what) ||
				compareText(x.difference.key, y.difference.key) ||
				rank(x.difference.kind) - rank(y.difference.kind) ||
				compareText(x.difference.file ?? "", y.difference.file ?? "") ||
				compareText(x.content, y.content),
		)
		.map((x) => x.difference);
}

export type PortDifference = { port: string; module: string } & (
	| { kind: "port-added" | "port-removed" }
	| { kind: "interface"; before: string; after: string }
	| { kind: "contract"; before: string; after: string }
	| { kind: "binding"; before: string; after: string }
	| {
			kind: "adapter-added";
			adapter: string;
			adapterModule: string;
			status: AdapterState;
	  }
	| { kind: "adapter-removed"; adapter: string; adapterModule: string }
	| {
			kind: "adapter-moved";
			adapter: string;
			adapterModule: string;
			before: AdapterState;
			after: AdapterState;
	  }
	| {
			kind: "adapter-rates";
			adapter: string;
			adapterModule: string;
			model?: string;
			before: string;
			after: string;
	  }
	| { kind: "check"; before: "✓" | "✗"; after: "✓" | "✗" }
);

function portsOf(m: Manifest): Map<string, Port> {
	return new Map(
		m.modules.flatMap((mod) =>
			(mod.ports ?? []).map((p) => [`${mod.name}\u0000${p.name}`, p] as const),
		),
	);
}

function bindingText(p: Port): string {
	return p.variable === undefined
		? "-"
		: `${p.variable} · ${(p.gateways ?? []).join(", ")}`;
}

function markOf(check: CheckOutput, port: string): "✓" | "✗" | undefined {
	const failing = check.report.deviations.some(
		(d) => d.kind === "adapter-uncontracted" && d.port === port,
	);
	const verdict = checkVerdict(check.report, "ports-contracted", failing);
	return verdict === "fails" ? "✗" : verdict === "holds" ? "✓" : undefined;
}

type RateMoved = { model?: string; before: string; after: string };

function movedRates(a: Adapter["rates"], b: Adapter["rates"]): RateMoved[] {
	const moved: RateMoved[] = [];
	if (Array.isArray(a) && Array.isArray(b)) {
		const was = byModel(a);
		const is = byModel(b);
		for (const model of new Set([...was.keys(), ...is.keys()]))
			moved.push({
				model,
				before: was.get(model)?.price ?? "none",
				after: is.get(model)?.price ?? "none",
			});
	} else moved.push({ before: ratesText(a ?? []), after: ratesText(b ?? []) });
	return moved.filter(({ before, after }) => before !== after);
}

export function diffPorts(
	a: Manifest,
	b: Manifest,
	checks?: { a?: CheckOutput | undefined; b?: CheckOutput | undefined },
): PortDifference[] {
	const before = portsOf(a);
	const after = portsOf(b);
	const keys = [...new Set([...before.keys(), ...after.keys()])].sort(
		compareText,
	);
	const out: PortDifference[] = [];
	for (const key of keys) {
		const [module = "", port = ""] = key.split("\u0000");
		const at = { port, module };
		const x = before.get(key);
		const y = after.get(key);
		const adapters = (from: Port | undefined) =>
			new Map(
				from === undefined
					? []
					: from.adapters.map(
							(ad) =>
								[
									`${ad.module}\u0000${ad.name}`,
									{ ...ad, state: adapterState(ad) },
								] as const,
						),
			);
		const lines: PortDifference[] = [];
		const compareAdapters = (p: Port | undefined, q: Port | undefined) => {
			const ap = adapters(p);
			const aq = adapters(q);
			const names = [...new Set([...ap.keys(), ...aq.keys()])].sort(
				compareText,
			);
			for (const name of names) {
				const was = ap.get(name);
				const is = aq.get(name);
				if (was === undefined && is !== undefined) {
					lines.push({
						...at,
						kind: "adapter-added",
						adapter: is.name,
						adapterModule: is.module,
						status: is.state,
					});
				} else if (was !== undefined && is === undefined) {
					lines.push({
						...at,
						kind: "adapter-removed",
						adapter: was.name,
						adapterModule: was.module,
					});
				}
				if (was !== undefined && is !== undefined) {
					for (const moved of movedRates(was.rates, is.rates))
						lines.push({
							...at,
							kind: "adapter-rates",
							adapter: is.name,
							adapterModule: is.module,
							...moved,
						});
				}
				if (was !== undefined && is !== undefined && was.state !== is.state) {
					lines.push({
						...at,
						kind: "adapter-moved",
						adapter: is.name,
						adapterModule: is.module,
						before: was.state,
						after: is.state,
					});
				}
			}
		};
		if (x === undefined || y === undefined) {
			lines.push({
				...at,
				kind: x === undefined ? "port-added" : "port-removed",
			});
			compareAdapters(x, y);
		} else {
			if (x.file !== y.file) {
				lines.push({
					...at,
					kind: "interface",
					before: x.file,
					after: y.file,
				});
			}
			if (x.contract !== y.contract) {
				lines.push({
					...at,
					kind: "contract",
					before: x.contract,
					after: y.contract,
				});
			}
			if (bindingText(x) !== bindingText(y)) {
				lines.push({
					...at,
					kind: "binding",
					before: bindingText(x),
					after: bindingText(y),
				});
			}
			compareAdapters(x, y);
		}
		const checkA = checks?.a;
		const checkB = checks?.b;
		if (checkA !== undefined && checkB !== undefined) {
			const was = markOf(checkA, port);
			const is = markOf(checkB, port);
			if (was !== undefined && is !== undefined && was !== is)
				lines.push({ ...at, kind: "check", before: was, after: is });
		}
		out.push(...lines);
	}
	return out;
}

export function describePortDifference(d: PortDifference): string {
	switch (d.kind) {
		case "port-added":
			return "+ port";
		case "port-removed":
			return "- port";
		case "interface":
			return `~ interface ${d.before} -> ${d.after}`;
		case "contract":
			return `~ contract ${d.before} -> ${d.after}`;
		case "binding":
			return `~ binding ${d.before} -> ${d.after}`;
		case "adapter-added":
			return `+ adapter ${d.adapter} (${d.adapterModule}): ${d.status}`;
		case "adapter-removed":
			return `- adapter ${d.adapter} (${d.adapterModule})`;
		case "adapter-moved":
			return `~ adapter ${d.adapter} (${d.adapterModule}): ${d.before} -> ${d.after}`;
		case "adapter-rates":
			return `~ adapter ${d.adapter} (${d.adapterModule}) rates: ${d.model === undefined ? "" : `${d.model} `}${d.before} -> ${d.after}`;
		case "check":
			return `ports-contracted ${d.before} -> ${d.after}`;
	}
}
