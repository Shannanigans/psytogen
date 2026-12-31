import { createHash } from "node:crypto";
import type { Manifest } from "./manifest.js";
import { codeOf } from "./readers/steps.js";
import { parse } from "./readers/syntax.js";
import { describeStep, isGate, type Step } from "./steps.js";
import type { Flow } from "./vocabulary.js";

/** Raised with any change to what a line of an outline says of the same code: outlines of two forms are never compared. */
export const OUTLINE_FORM = 1;

export type Outline = {
	readonly form: typeof OUTLINE_FORM;
	readonly flows: Readonly<
		Record<
			string,
			{ readonly version: string; readonly lines: readonly string[] }
		>
	>;
	readonly projections: Readonly<Record<string, string>>;
};

const line = (step: Step): string => {
	switch (step.kind) {
		case "step":
		case "guard":
		case "ask":
		case "deliver":
			return `${step.kind} ${step.name}`;
		case "timer":
		case "wait":
		case "branch":
		case "each":
			return describeStep(step);
		default:
			return step.kind;
	}
};

const linesOf = (steps: readonly Step[], depth = ""): string[] =>
	steps.flatMap((step) => {
		if (isGate(step)) return [];
		const own = `${depth}${line(step)}`;
		const under = `${depth}  `;
		if (step.kind === "branch")
			return [
				own,
				...linesOf(step.steps, under),
				...(step.else === undefined
					? []
					: [`${depth}else`, ...linesOf(step.else, under)]),
			];
		return step.kind === "each" ? [own, ...linesOf(step.steps, under)] : [own];
	});

const flowLines = ({ input, waits, steps }: Flow): string[] => [
	...(input === undefined
		? []
		: typeof input === "string"
			? [`input ${input}`]
			: Object.entries(input)
					.map(([name, schema]) => `input ${name}: ${schema}`)
					.sort()),
	...Object.entries(waits ?? {})
		.map(
			([name, { answer, payload }]) =>
				`waits: ${name} answered by ${answer}${payload === undefined ? "" : `, ${payload}`}`,
		)
		.sort(),
	...linesOf(steps ?? []),
];

export const flowOutlines = (manifest: Manifest): Outline["flows"] =>
	Object.fromEntries(
		manifest.modules.flatMap((m) =>
			(m.flows ?? []).flatMap((flow) =>
				flow.version === undefined
					? []
					: [
							[
								flow.name,
								{ version: flow.version, lines: flowLines(flow) },
							] as const,
						],
			),
		),
	);

export const outlineOf = (root: string, manifest: Manifest): Outline => ({
	form: OUTLINE_FORM,
	flows: flowOutlines(manifest),
	projections: Object.fromEntries(
		manifest.modules.flatMap((m) =>
			(m.readModels ?? []).flatMap(({ name, file, tables }) =>
				file === undefined || tables.length === 0
					? []
					: [
							[
								`${m.name}.${name}`,
								createHash("sha256")
									.update(codeOf(parse(root, file)))
									.digest("hex"),
							] as const,
						],
			),
		),
	),
});
