import type { Changes } from "./changes.js";
import type { MapModel } from "./kinds.js";
import { isArrangement, isConnectorStyle, mapAnswers } from "./map-answers.js";
import { type Answered, failedAs } from "./reading.js";
import type { EvalsRead } from "./reads.js";

export const WRITTEN_PAGE = "dist/one-file";
export const WRITTEN_SCRIPT = "written.js";
export const WRITTEN_SHEET = "written.css";
export const WRITTEN_DATA = "psytogen-written";

export type WrittenBy = "map" | "diff";

export type Written = {
	readonly by: WrittenBy;
	readonly project: string;
	readonly model: MapModel;
	readonly changed?: {
		readonly model: MapModel;
		readonly changes: Answered<Changes>;
	};
	readonly reads: Readonly<Record<string, unknown>>;
};

export type Held = (
	rest: readonly [string, ...string[]],
	query: string,
) => unknown;

const NO_CHANGES = failedAs(
	"a page psytogen map wrote holds no changes; psytogen diff --format html writes them",
);

export function heldKey(parts: readonly string[], query: string): string {
	const pairs = query
		.split("&")
		.filter((pair) => pair !== "")
		.sort();
	return pairs.length === 0
		? parts.join("/")
		: `${parts.join("/")}?${pairs.join("&")}`;
}

const evalPage = (reads: Written["reads"], held: unknown) => {
	if (
		typeof held !== "object" ||
		held === null ||
		!("history" in held) ||
		!("name" in held)
	)
		return held;
	const entry = (reads.evals as EvalsRead | undefined)?.evals?.find(
		(e) => e.name === held.name,
	);
	return entry === undefined ? held : { ...entry, ...held };
};

export function heldBy(written: Written): Held {
	const map = mapAnswers(written.model, 1);
	const changed =
		written.changed === undefined
			? undefined
			: {
					answers: mapAnswers(written.changed.model, 1),
					changes: written.changed.changes,
				};
	return ([name, ...rest], query) => {
		if (name !== "map" && name !== "changes") {
			const held = written.reads[heldKey([name, ...rest], query)];
			return name === "eval" ? evalPage(written.reads, held) : held;
		}
		if (query !== "") return undefined;
		if (name === "changes" && changed === undefined) return NO_CHANGES;
		const [arrangement, style, ...more] = rest;
		if (name === "changes" && arrangement === undefined)
			return changed?.changes;
		if (
			!isArrangement(arrangement) ||
			more.length > 0 ||
			(style !== undefined && !isConnectorStyle(style))
		)
			return undefined;
		const answers =
			changed === undefined || name === "map" ? map : changed.answers;
		if (style !== undefined) return answers.routed(arrangement, style);
		const placed = answers.placed(arrangement);
		return changed === undefined || name === "map"
			? placed
			: { ...placed, changes: changed.changes };
	};
}

const ESCAPES: Readonly<Record<string, string>> = {
	"<": "\\u003c",
	">": "\\u003e",
	"&": "\\u0026",
	"\u2028": "\\u2028",
	"\u2029": "\\u2029",
};

export const scriptJson = (value: unknown): string =>
	JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => ESCAPES[c] ?? c);

const escapeText = (text: string): string =>
	text.replace(/[&<>"'\u2028\u2029]/g, (c) => `&#${c.codePointAt(0)};`);

export const WRITTEN_POLICY =
	"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' blob:; img-src data: blob:; base-uri 'none'; form-action 'none'";

export function writtenPage(
	built: { readonly script: string; readonly sheet: string },
	written: Written,
): string {
	if (/<\/script|<!--/i.test(built.script) || /<\/style/i.test(built.sheet))
		throw new Error("the built page holds text that would close its element");
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${WRITTEN_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Psytogen observatory · ${escapeText(written.project)}</title>
<style>${built.sheet}</style>
<script type="application/json" id="${WRITTEN_DATA}">${scriptJson(written)}</script>
</head>
<body>
<div id="root"></div>
<script type="module">${built.script}</script>
</body>
</html>
`;
}

export function writtenIn(page: string): Written | undefined {
	const held = new RegExp(
		`<script type="application/json" id="${WRITTEN_DATA}">([^<]*)</script>`,
	).exec(page)?.[1];
	return held === undefined ? undefined : (JSON.parse(held) as Written);
}
