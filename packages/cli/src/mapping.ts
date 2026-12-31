import {
	type CheckOutput,
	type CheckReport,
	canonicalJson,
	describeAccessUnread,
	describeCaller,
	describeDatabaseTaker,
	describeDeviation,
	describeUnaccepted,
	describeUnmanagedWrite,
	describeUnread,
	describeUnrecorded,
	describeUnwritten,
	type Manifest,
	type Marks,
	type Painter,
	PLAIN,
	type ReaderName,
	renderText,
	serialiseCheckOutput,
	serialiseManifest,
} from "@psytogen/mapper";
import {
	CONNECTOR_KINDS,
	type MapModel,
	type Slice,
} from "@psytogen/observatory/model";
import { clean, painterFor, TTY_MARKS } from "./ansi.js";
import type { Terminal } from "./inputs.js";
import { siteMap } from "./site-map.js";
import { siteMapText } from "./site-map-text.js";
import { firstLine } from "./text.js";

export function paintingOf(terminal: Terminal): {
	paint: Painter;
	marks: Marks | undefined;
	tty: boolean;
} {
	const paint = painterFor(terminal);
	const tty = paint !== PLAIN;
	return { paint, marks: tty ? TTY_MARKS : undefined, tty };
}

export function renderCheck(
	report: CheckReport,
	coverage: CheckOutput["coverage"],
	reading: CheckOutput["reading"],
	{
		paint = PLAIN,
		marks,
		reader,
	}: {
		paint?: Painter;
		marks?: Marks;
		reader: ReaderName;
	},
): string {
	const unread = reading?.unresolved ?? [];
	const share = (files: number): string =>
		(coverage.total === 0 ? 0 : files / coverage.total).toFixed(4);
	const read = coverage.managed - coverage.optedOut;
	const count = (label: string, value: number): string =>
		`${paint(`${label}:`, "label")} ${value === 0 ? "0" : paint(String(value), "bright")}`;
	const failing = marks === undefined ? "" : `${marks.fails} `;
	const n = report.deviations.length;
	const lines = [
		`${paint("reader:", "label")} ${reader === "none" ? "none · imports and layers checked, no other code read" : reader}`,
		n === 0
			? `${marks === undefined ? "" : `${paint(marks.holds, "holds")} `}${paint("deviations:", "label")} 0`
			: paint(`${failing}deviations: ${n}`, "fails"),
		...report.deviations.map(
			(d) => `  ${paint(`${failing}${describeDeviation(d)}`, "fails")}`,
		),
		count("unresolved", report.unresolved.length),
		...report.unresolved.map((u) => `  ${u.file} -> ${u.specifier}`),
		count("unread text", unread.length),
		...unread.map((u) => `  ${describeUnread(u)}`),
		count("undeclared in unmanaged code", report.undeclaredInUnmanaged.length),
		count("access unread", (report.accessUnread ?? []).length),
		...(report.accessUnread ?? []).map((a) => `  ${describeAccessUnread(a)}`),
		count("imports into unmanaged code", report.importsIntoUnmanaged.length),
		count("excused writes", report.excused.length),
		count("writes from unmanaged code", (report.unmanagedWrites ?? []).length),
		...(report.unmanagedWrites ?? []).map(
			(w) => `  ${describeUnmanagedWrite(w)}`,
		),
		count("callers written in code", (report.callers ?? []).length),
		...(report.callers ?? []).map(
			(c) => `  ${c.file}:${c.line}: ${describeCaller(c)}`,
		),
		count(
			"files taking the database client",
			(report.databaseTakers ?? []).length,
		),
		...(report.databaseTakers ?? []).map(
			(t) => `  ${t.file}: ${describeDatabaseTaker(t)}`,
		),
		count("read models unwritten", report.unwritten.length),
		...report.unwritten.map((u) => `  ${describeUnwritten(u)}`),
		...(report.unaccepted === undefined
			? []
			: [
					count("evals with no accepted result", report.unaccepted.length),
					...report.unaccepted.map(
						(e) => `  ${describeUnaccepted(e, { accept: true })}`,
					),
				]),
		...(report.unrecorded === undefined
			? []
			: [
					count("fact versions unrecorded", report.unrecorded.length),
					...report.unrecorded.map((u) => `  ${describeUnrecorded(u)}`),
				]),
		`${paint("coverage:", "label")} ${coverage.managed}/${coverage.total} = ${share(coverage.managed)}`,
		`${paint("coverage, opted-out files not counted:", "label")} ${read}/${coverage.total} = ${share(read)}`,
	];
	return `${lines.join("\n")}\n`;
}

export function cleaned<T>(value: T): T {
	if (typeof value === "string") return clean(value) as T;
	if (Array.isArray(value)) return value.map(cleaned) as T;
	if (typeof value === "object" && value !== null) {
		const prototype = Object.getPrototypeOf(value);
		if (prototype !== Object.prototype && prototype !== null) return value;
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value))
			out[clean(key)] = cleaned(entry);
		return out as T;
	}
	return value;
}

// Each unread text is cut to its first line before `cleaned` turns its line feeds into U+FFFD.
export function shownOn(output: CheckOutput): CheckOutput {
	const { reading } = output;
	return cleaned(
		reading === null
			? output
			: {
					...output,
					reading: {
						...reading,
						unresolved: reading.unresolved.map((u) => ({
							...u,
							text: firstLine(u.text),
						})),
					},
				},
	);
}

export function checkText(
	output: CheckOutput,
	format: string,
	terminal: Terminal,
): string {
	if (format === "json") return serialiseCheckOutput(output);
	const { paint, marks, tty } = paintingOf(terminal);
	const shown = tty ? shownOn(output) : output;
	return renderCheck(shown.report, shown.coverage, shown.reading, {
		paint,
		...(marks === undefined ? {} : { marks }),
		reader: output.options.reader,
	});
}

export function mapText(
	manifest: Manifest,
	output: CheckOutput,
	format: string,
	terminal: Terminal,
): string {
	if (format === "json") return serialiseManifest(manifest);
	const { paint, marks, tty } = paintingOf(terminal);
	const drawn = tty ? cleaned(manifest) : manifest;
	const shown = tty ? shownOn(output) : output;
	const sites = siteMapText(siteMap(drawn, shown), { paint });
	const text = renderText(drawn, shown.report, shown.evals ?? [], {
		paint,
		...(marks === undefined ? {} : { marks }),
	});
	return sites === "" ? text : `${text}\n${sites}`;
}

export function aroundText(
	slice: Slice,
	model: MapModel,
	tests: readonly string[],
	format: string,
	terminal: Terminal,
): string {
	if (format === "json") return canonicalJson({ ...slice, tests });
	const card = model.cards.find((c) => c.id === slice.around);
	const platform = card?.kind === "provider" || card?.kind === "wiring";
	const lines = [
		slice.around,
		...(card?.facts ?? []).map(
			(f) =>
				`  ${platform && f.name === "description" ? "purpose" : f.name}: ${f.value}`,
		),
		...slice.connectors.map(
			(c) =>
				`${c.from} ${CONNECTOR_KINDS[c.kind].title} ${c.to}${c.held === undefined ? "" : " by a column, no key"}`,
		),
		...(slice.files.length === 0 ? ["files: none"] : ["files"]),
		...slice.files.map((file) => `  ${file}`),
		...(tests.length === 0 ? ["tests: none"] : ["tests"]),
		...tests.map((test) => `  ${test}`),
	];
	return `${(paintingOf(terminal).tty ? cleaned(lines) : lines).join("\n")}\n`;
}
