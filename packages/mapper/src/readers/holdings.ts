import { BACKEND_LAYOUT } from "../layout.js";
import type { RepositorySighting, TableWrite } from "../reading.js";
import type { HeldEntry } from "../retentions.js";
import type { SchemaModel } from "./prisma.js";
import type { Registry } from "./services.js";
import type { ParseFile, Reading } from "./shapes.js";
import {
	type AnyNode,
	asObject,
	constsOf,
	isFile,
	keyName,
	stringValue,
	unwrap,
} from "./syntax.js";
import { firstLineOf } from "./walk.js";

const NAME = "holdings";
const TAKES: ReadonlySet<TableWrite["op"]> = new Set(["delete", "update"]);

export type Holdings = {
	file?: string;
	tables: ReadonlyMap<string, string>;
	entries: readonly HeldEntry[];
};

function staysOf(written: AnyNode | undefined): ReadonlyMap<string, string> {
	const valued = (node: unknown) =>
		(asObject(unwrap(node))?.properties ?? []).flatMap((p) =>
			p.type === "Property" ? [[keyName(p) ?? "", p.value] as const] : [],
		);
	return new Map(
		valued(written).flatMap(([name, entry]) =>
			valued(entry).flatMap(([key, value]) => {
				const words = stringValue(unwrap(value));
				return key === "stays" && words !== undefined
					? [[name, words] as const]
					: [];
			}),
		),
	);
}

export function readHoldings(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
	given: {
		registry: (file: string, name: string) => Registry | undefined;
		repositories: readonly RepositorySighting[];
	},
): Holdings | undefined {
	const file = `${server}/${BACKEND_LAYOUT.holdings}`;
	if (!isFile(root, file)) return undefined;
	const registry = given.registry(file, NAME);
	const source = parseFile(file);
	const written = constsOf(source).get(NAME) as AnyNode | undefined;
	const entries = [...(registry ?? [])];
	if (
		registry === undefined ||
		!entries.every(([, held]) => held.has("erase") && held.has("read"))
	) {
		const why =
			written === undefined ? `no const ${NAME}` : firstLineOf(source, written);
		reading.unresolved.push({ file, text: `${NAME}: ${why}`, form: NAME });
		return undefined;
	}
	const tables = new Map<string, string>();
	let whole = true;
	for (const [entry, held] of entries) {
		const erase = held.get("erase");
		const found = given.repositories.find(
			(r) => r.name === erase?.name && r.file === erase.file,
		);
		if (
			erase?.kind === "repository" &&
			(found === undefined || found.stops !== undefined)
		) {
			whole = false;
			reading.unresolved.push({
				file,
				text: `${NAME}: the erase of ${entry}, ${erase.name}, is not read whole, so no table is checked`,
				form: NAME,
			});
		}
		for (const w of found?.writes ?? [])
			if ("table" in w && TAKES.has(w.op) && !tables.has(w.table))
				tables.set(w.table, entry);
	}
	const stays = staysOf(written);
	return {
		...(whole ? { file } : {}),
		tables,
		entries: entries.map(([name, held]) => {
			const why = stays.get(name);
			const erase = held.get("erase");
			return {
				name,
				...(why === undefined ? {} : { stays: why }),
				...(erase?.kind === "gateway"
					? { gateway: { name: erase.name, file: erase.file } }
					: {}),
			};
		}),
	};
}

export const heldModels = (
	models: readonly SchemaModel[],
	holdings: Holdings | undefined,
): SchemaModel[] =>
	models.map((m) => {
		const heldBy = holdings?.tables.get(m.table);
		return heldBy === undefined ? m : { ...m, heldBy };
	});
