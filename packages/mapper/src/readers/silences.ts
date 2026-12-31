import type { CallExpression, TaggedTemplateExpression } from "oxc-parser";
import { engineOf, FLOW_PACKAGE } from "./flow-calls.js";
import { DELIVERY_FORM, GATEWAY_FILE_FORM } from "./services.js";
import { type ParseFile, type Reading, TEST_FILE } from "./shapes.js";
import {
	QUERY_FORM,
	readsTable,
	STAGE_FORM,
	type StatementReader,
	startsAsWrite,
} from "./sql.js";
import {
	type AnyNode,
	identifierName,
	listFiles,
	type Source,
	unwrap,
	walk,
} from "./syntax.js";

const REACTION_FORM =
	'a reaction is its flow\'s on, flow(NAME, (input) => Effect.gen(function* () { … }), { version, input: ReactionInput, waits, on: ["<kind>"] }) in modules/<Module>/flows/<name>.ts';

export function readSilences(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
	given: {
		statements: StatementReader;
		others: readonly string[];
		tables: ReadonlySet<string>;
	},
): void {
	const engine = engineOf(FLOW_PACKAGE);
	const scripts = listFiles(root, server, ["**/*.ts", "**/*.tsx"]).filter(
		(file) => !TEST_FILE.test(file),
	);
	const others = new Set(given.others);
	for (const file of [...scripts, ...given.others]) {
		const other = others.has(file);
		let source: Source;
		try {
			source = parseFile(file);
		} catch (error) {
			if (!other) throw error;
			const message = error instanceof Error ? error.message : String(error);
			reading.unresolved.push({
				file,
				text: (message.split("\n")[0] ?? "").replace(`${file}: `, ""),
			});
			continue;
		}
		const sent = new Set<string>();
		const line = (node: AnyNode, form?: string) => {
			const key = `${node.start}:${node.end}`;
			if (sent.has(key)) return;
			sent.add(key);
			reading.unread(source, node, form);
		};
		const flows =
			!other && file.endsWith(".ts")
				? new Set<string>()
				: engine.locals(source, "flow");
		const gateways = other
			? engine.locals(source, "gateway")
			: new Set<string>();
		const deliveries = other
			? engine.locals(source, "deliveryFlow")
			: new Set<string>();
		const feeds = new Set([
			...engine.locals(source, "runFeeder"),
			...engine.locals(source, "reactionsOf"),
		]);
		walk(source.program, (node) => {
			if (node.type === "TaggedTemplateExpression") {
				const tagged = node as unknown as TaggedTemplateExpression;
				if (!other && given.statements.tag(source, tagged)) return;
				const form = startsAsWrite(tagged)
					? `a write is staged in a repository function, ${STAGE_FORM}`
					: readsTable(tagged, given.tables)
						? `a read is made in a repository function, ${QUERY_FORM}`
						: undefined;
				if (form !== undefined) line(node, form);
				return;
			}
			if (node.type !== "CallExpression") return;
			const call = node as unknown as CallExpression;
			const name = identifierName(unwrap(call.callee));
			if (name === undefined) return;
			if (flows.has(name)) line(node);
			else if (gateways.has(name)) line(node, GATEWAY_FILE_FORM);
			else if (deliveries.has(name)) line(node, DELIVERY_FORM);
			else if (feeds.has(name)) line(node, REACTION_FORM);
		});
	}
}
