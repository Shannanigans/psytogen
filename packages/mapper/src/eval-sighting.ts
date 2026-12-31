import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ObjectExpression } from "oxc-parser";
import { parseSync } from "oxc-parser";
import { EVALS_DIR, placeUnder } from "./layout.js";
import type { Manifest } from "./manifest.js";
import {
	asArray,
	asObject,
	exportedConstants,
	isNode,
	keyName,
	stringValue,
	unwrap,
} from "./readers/syntax.js";
import { compareText, normalisePath } from "./tree.js";
import type { EvalPass, EvalPoint } from "./vocabulary.js";

export function evalFile(modulePath: string, name: string): string {
	const dir = normalisePath(modulePath);
	return `${dir === "" ? "" : `${dir}/`}${placeUnder("eval", "module", { flow: name })}`;
}

export function evalResultFile(modulePath: string, name: string): string {
	return `${evalDirectory(modulePath, name)}/${name}.json`;
}

export function evalDirectory(modulePath: string, name: string): string {
	const dir = normalisePath(modulePath);
	return `${dir === "" ? "" : `${dir}/`}${placeUnder("evalDirectory", "module", { flow: name })}`;
}

export type SpendRead = {
	readonly calls: number;
	readonly unpriced: number;
	readonly credits: number;
	readonly input: number;
	readonly output: number;
};

export type EvalSpendRead = {
	readonly recorded: SpendRead;
	readonly replayed: SpendRead;
	readonly person: SpendRead;
	readonly judge: SpendRead;
};

export type EvalResultRead = {
	readonly case: string;
	readonly point: string;
	readonly change: string;
	readonly cutAt: number;
	readonly until?: number;
	readonly verdict: "pass" | "fail";
	readonly by?: "outcome";
	readonly score: number;
	readonly reason: string;
	readonly person?:
		| { readonly model: true; readonly sight: "informed" | "blind" }
		| { readonly model: false };
	readonly spend: EvalSpendRead;
	readonly differing: readonly {
		readonly seq: number;
		readonly recorded: string | null;
		readonly replayed: string | null;
	}[];
};

export type EvalResultsRead = {
	readonly file: string;
	readonly eval: string;
	readonly flow: string;
	readonly results: readonly EvalResultRead[];
};

export type ReadEvalResults = (
	root: string,
	file: string,
) => null | "unreadable" | EvalResultsRead;

export type ReadEvalCases = (
	dir: string,
	shown: string,
) => {
	readonly cases: readonly string[];
	readonly refused?: string;
};

export type EvalSighting = {
	name: string;
	module: string;
	file: string;
	cases: string[];
	refused?: string;
	points?: EvalPoint[];
	changes?: string[];
	pass?: EvalPass;
	result: null | "unreadable" | EvalResultsRead;
};

function exportedObject(
	consts: readonly { name: string; init: unknown }[],
	name: string,
): ObjectExpression | undefined {
	const found = consts.find((c) => c.name === name);
	return found === undefined ? undefined : asObject(found.init);
}

function plainProperties(
	o: ObjectExpression,
): { key: string; value: unknown }[] | undefined {
	const out: { key: string; value: unknown }[] = [];
	for (const p of o.properties) {
		if (p.type !== "Property" || p.kind !== "init" || p.method)
			return undefined;
		const key = keyName(p);
		if (key === undefined) return undefined;
		out.push({ key, value: p.value });
	}
	return out;
}

function numberValue(node: unknown): number | undefined {
	const n = unwrap(node);
	if (isNode(n) && n.type === "Literal") {
		const value = (n as unknown as { value: unknown }).value;
		if (typeof value === "number") return value;
	}
	return undefined;
}

function readPoints(o: ObjectExpression | undefined): EvalPoint[] | undefined {
	if (o === undefined) return undefined;
	const properties = plainProperties(o);
	if (properties === undefined) return undefined;
	const points: EvalPoint[] = [];
	for (const { key, value } of properties) {
		const fields = asObject(value);
		const inner = fields === undefined ? undefined : plainProperties(fields);
		if (inner === undefined) return undefined;
		const point: EvalPoint = { name: key };
		for (const { key: field, value: v } of inner) {
			if (field === "person") {
				const names = asArray(v)?.elements.map(stringValue);
				if (names === undefined || names.some((n) => n === undefined)) {
					return undefined;
				}
				point.person = names as string[];
				continue;
			}
			const text = stringValue(v);
			if ((field !== "after" && field !== "until") || text === undefined) {
				return undefined;
			}
			point[field] = text;
		}
		points.push(point);
	}
	return points;
}

function readChanges(o: ObjectExpression | undefined): string[] | undefined {
	if (o === undefined) return undefined;
	return plainProperties(o)?.map((p) => p.key);
}

function readPass(o: ObjectExpression | undefined): EvalPass | undefined {
	if (o === undefined) return undefined;
	const properties = plainProperties(o);
	if (properties === undefined) return undefined;
	const pass: EvalPass = {};
	for (const { key, value } of properties) {
		const n = numberValue(value);
		if ((key !== "score" && key !== "differing") || n === undefined) {
			return undefined;
		}
		pass[key] = n;
	}
	return pass;
}

function sightEval(
	root: string,
	module: string,
	modulePath: string,
	name: string,
	results: ReadEvalResults,
	cases: ReadEvalCases,
): EvalSighting {
	const file = evalFile(modulePath, name);
	const text = readFileSync(join(root, file), "utf8");
	const parsed = parseSync(file, text);
	const consts =
		parsed.errors.length > 0 ? [] : exportedConstants(parsed.program);
	const points = readPoints(exportedObject(consts, "points"));
	const changes = readChanges(exportedObject(consts, "changes"));
	const pass = readPass(exportedObject(consts, "pass"));
	const dir = evalDirectory(modulePath, name);
	const listed = cases(join(root, dir), dir);
	return {
		name,
		module,
		file,
		cases: [...listed.cases],
		...(listed.refused === undefined ? {} : { refused: listed.refused }),
		...(points === undefined ? {} : { points }),
		...(changes === undefined ? {} : { changes }),
		...(pass === undefined ? {} : { pass }),
		result: results(root, evalResultFile(modulePath, name)),
	};
}

export function sightEvals(
	root: string,
	manifest: Manifest,
	results: ReadEvalResults,
	cases: ReadEvalCases,
): EvalSighting[] {
	const out: EvalSighting[] = [];
	const modules = [...manifest.modules].sort((a, b) =>
		compareText(normalisePath(a.path), normalisePath(b.path)),
	);
	for (const m of modules) {
		const path = normalisePath(m.path);
		const dir = join(root, path, EVALS_DIR);
		if (!existsSync(dir)) continue;
		const names = readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isDirectory())
			.map((e) => e.name)
			.filter((name) => existsSync(join(root, evalFile(path, name))))
			.sort(compareText);
		for (const name of names)
			out.push(sightEval(root, m.name, path, name, results, cases));
	}
	return out;
}
