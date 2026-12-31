import { BACKEND_LAYOUT } from "../layout.js";
import type { StatedPeriod } from "../retentions.js";
import type { ParseFile, Reading } from "./shapes.js";
import { TEST_FILE } from "./shapes.js";
import {
	type AnyNode,
	asObject,
	identifierName,
	isFile,
	keyName,
	listFiles,
	RUNTIME,
	stringValue,
} from "./syntax.js";
import {
	eachExportCall,
	exportOf,
	type FileBindings,
	fileBindings,
	firstLineOf,
	namespaceCalls,
} from "./walk.js";

const NAME = "retention";
const PERIOD = /^([1-9]\d{0,4}) days$/;

export type Periods = {
	file: string;
	periods: StatedPeriod[];
	whole: boolean;
};

// biome-ignore lint/suspicious/noExplicitAny: a node of the parsed file, narrowed by its type
type N = any;

function periodOf(node: N, b: FileBindings): StatedPeriod | undefined {
	if (
		node?.type !== "CallExpression" ||
		exportOf(b, identifierName(node.callee), RUNTIME) !== NAME ||
		node.arguments.length !== 1
	)
		return undefined;
	const properties = asObject(node.arguments[0])?.properties ?? [];
	const stated = new Map(
		properties.flatMap((p) =>
			p.type === "Property" && !p.computed
				? [[keyName(p), stringValue(p.value)] as const]
				: [],
		),
	);
	const kind = stated.get("kind");
	const days = PERIOD.exec(stated.get("after") ?? "")?.[1];
	return properties.length !== 2 || kind === undefined || days === undefined
		? undefined
		: { kind, days: Number(days) };
}

function statedBy(st: N, b: FileBindings): StatedPeriod[] | undefined {
	if (st.type === "ImportDeclaration") return [];
	if (st.type !== "ExportNamedDeclaration") return undefined;
	if (st.declaration === null)
		return st.specifiers.length === 0 && st.source === null ? [] : undefined;
	if (
		st.declaration.type !== "VariableDeclaration" ||
		st.declaration.kind !== "const"
	)
		return undefined;
	const read = st.declaration.declarations.map((d: N) => periodOf(d.init, b));
	return read.includes(undefined) ? undefined : read;
}

export function readRetentions(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
): Periods {
	const place = `${server}/${BACKEND_LAYOUT.retentions}`;
	const periods: StatedPeriod[] = [];
	let whole = true;
	const stray = (file: string, node: AnyNode) => {
		whole = false;
		reading.unresolved.push({
			file,
			text: `${NAME}: ${firstLineOf(parseFile(file), node).replace(/;$/, "")}`,
			form: NAME,
		});
	};
	if (isFile(root, place)) {
		const source = parseFile(place);
		const b = fileBindings(source);
		for (const st of source.program.body) {
			const read = statedBy(st, b);
			if (read === undefined) stray(place, st);
			else periods.push(...read);
		}
	}
	for (const file of listFiles(root, server, ["**/*.ts", "**/*.tsx"])) {
		if (file === place || TEST_FILE.test(file)) continue;
		const source = parseFile(file);
		if (!source.text.includes(NAME)) continue;
		const b = fileBindings(source);
		eachExportCall(source, b, RUNTIME, (call, name) => {
			if (name === NAME) stray(file, call);
		});
		for (const call of namespaceCalls(source.program, b, RUNTIME, NAME))
			stray(file, call);
	}
	return { file: place, periods, whole };
}
