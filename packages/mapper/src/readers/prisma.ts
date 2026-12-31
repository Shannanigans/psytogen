import type { FormName } from "../forms.js";
import type { FieldMarks } from "../marks.js";
import type { Cardinality, Relation, SchemaTable } from "../vocabulary.js";

export type UnreadText = { file: string; text: string; form?: FormName };

export const TABLE_WRITE_OPS = [
	"create",
	"update",
	"upsert",
	"delete",
	"cascade",
] as const;

export type TableWrite = {
	table: string;
	op: (typeof TABLE_WRITE_OPS)[number];
	file: string;
};

export type PrismaReading = {
	tables: SchemaTable[];
	unresolved: UnreadText[];
	writes: TableWrite[];
	models: SchemaModel[];
};

export type SchemaColumn = {
	field: string;
	column: string;
	type: string;
	native?: string;
	optional: boolean;
	list: boolean;
};

export type SchemaKey = { name: string; columns: string[] };

export type SchemaModel = {
	model: string;
	table: string;
	columns: SchemaColumn[];
	primaryKey?: SchemaKey;
	unique: SchemaKey[];
	indexes: SchemaKey[];
	marks?: FieldMarks;
	heldBy?: string;
};

type Field = {
	name: string;
	notes: string[];
	keys: string[];
	type: string;
	list: boolean;
	relationName: string;
	holdsKeys: boolean;
	cascades: boolean;
	line: string;
	optional: boolean;
	attributes: string;
};

type Model = {
	name: string;
	opening: string;
	fields: Field[];
	attributes: string[];
};

const BLOCK_OPEN = /^(\w+)\s+(\w+)\s*\{\s*$/;
const NOTE = /^\/\/\/\s*relation\s*:/;
const NOTE_NAME = /^\/\/\/\s*relation\s*:\s*(\w+)$/;
const PLAIN_NOTE = /^\/\/(?!\/)\s*relation\s*:/;
const FIELD =
	/^(\w+)\s+(\w+(?:\((?:[^()]|\([^()]*\))*\))?)(\[\])?(\?)?(?:\s+(.*))?$/;
const SKIPPED_BLOCKS: readonly string[] = ["generator", "datasource", "enum"];

function relationArguments(attributes: string): string | undefined {
	const at = attributes.indexOf("@relation");
	if (at === -1) return undefined;
	const open = at + "@relation".length;
	if (attributes[open] !== "(") return "";
	let depth = 0;
	for (let i = open; i < attributes.length; i++) {
		if (attributes[i] === "(") depth++;
		if (attributes[i] === ")") depth--;
		if (depth === 0) return attributes.slice(open + 1, i);
	}
	return attributes.slice(open + 1);
}

function readField(line: string): Field | undefined {
	const match = FIELD.exec(line);
	if (match === null) return undefined;
	const [, name = "", type = "", list, optional, attributes = ""] = match;
	const args = relationArguments(attributes) ?? "";
	const named =
		/^\s*"([^"]*)"/.exec(args) ?? /\bname\s*:\s*"([^"]*)"/.exec(args);
	const keys = /\bfields\s*:\s*\[([^\]]*)\]/.exec(args)?.[1] ?? "";
	return {
		name,
		notes: [],
		keys: keys
			.split(",")
			.map((k) => k.trim())
			.filter((k) => k !== ""),
		type,
		list: list !== undefined,
		relationName: named?.[1] ?? "",
		holdsKeys: /\bfields\s*:/.test(args),
		cascades: /\bonDelete\s*:\s*Cascade\b/.test(args),
		line,
		optional: optional !== undefined,
		attributes,
	};
}

function attributeArguments(text: string, name: string): string | undefined {
	for (
		let at = text.indexOf(name);
		at !== -1;
		at = text.indexOf(name, at + 1)
	) {
		const before = text[at - 1];
		const after = text[at + name.length];
		if (before === "@" || (after !== undefined && /[\w.]/.test(after))) {
			continue;
		}
		const open = at + name.length;
		if (text[open] !== "(") return "";
		let depth = 0;
		for (let i = open; i < text.length; i++) {
			if (text[i] === "(") depth++;
			if (text[i] === ")") depth--;
			if (depth === 0) return text.slice(open + 1, i);
		}
		return undefined;
	}
	return undefined;
}

function stringArgument(args: string, key?: string): string | undefined {
	const pattern =
		key === undefined
			? /^\s*"([^"]*)"/
			: new RegExp(`\\b${key}\\s*:\\s*"([^"]*)"`);
	return pattern.exec(args)?.[1];
}

function keyFields(args: string): string[] | undefined {
	const list = /^\s*(?:fields\s*:\s*)?\[([^\]]*)\]/.exec(args);
	if (list === null) return undefined;
	const fields = (list[1] ?? "")
		.split(",")
		.map((f) => /^\s*(\w+)/.exec(f)?.[1]);
	return fields.every((f) => f !== undefined) && fields.length > 0
		? (fields as string[])
		: undefined;
}

const BLOCK_KEYS = [
	{ name: "@@id", kind: "primary", suffix: "pkey" },
	{ name: "@@unique", kind: "unique", suffix: "key" },
	{ name: "@@index", kind: "index", suffix: "idx" },
] as const;

function schemaModel(
	model: Model,
	isModel: (type: string) => boolean,
	unread: (text: string) => void,
): SchemaModel {
	const mapped = model.attributes
		.map((line) => attributeArguments(line, "@@map"))
		.find((args) => args !== undefined);
	const table =
		(mapped === undefined ? undefined : stringArgument(mapped)) ?? model.name;
	const scalars = model.fields.filter((f) => !isModel(f.type));
	const columns: SchemaColumn[] = scalars.map((f) => {
		const map = attributeArguments(f.attributes, "@map");
		const native = /@db\.(\w+)/.exec(f.attributes)?.[1];
		return {
			field: f.name,
			column: (map === undefined ? undefined : stringArgument(map)) ?? f.name,
			type: f.type,
			...(native === undefined ? {} : { native }),
			optional: f.optional,
			list: f.list,
		};
	});
	const columnOf = (field: string) =>
		columns.find((c) => c.field === field)?.column ?? field;
	const key = (args: string, of: string[], suffix: string): SchemaKey => ({
		name:
			stringArgument(args, "map") ??
			(suffix === "pkey"
				? `${table}_pkey`
				: `${table}_${of.join("_")}_${suffix}`),
		columns: of,
	});
	let primaryKey: SchemaKey | undefined;
	const unique: SchemaKey[] = [];
	const indexes: SchemaKey[] = [];
	for (const [i, f] of scalars.entries()) {
		const column = [columns[i]?.column ?? f.name];
		const id = attributeArguments(f.attributes, "@id");
		if (id !== undefined) primaryKey = key(id, column, "pkey");
		const one = attributeArguments(f.attributes, "@unique");
		if (one !== undefined) unique.push(key(one, column, "key"));
	}
	for (const line of model.attributes) {
		for (const block of BLOCK_KEYS) {
			const args = attributeArguments(line, block.name);
			if (args === undefined) continue;
			const fields = keyFields(args);
			if (fields === undefined) {
				unread(line);
				continue;
			}
			const read = key(args, fields.map(columnOf), block.suffix);
			if (block.kind === "primary") primaryKey = read;
			else if (block.kind === "unique") unique.push(read);
			else indexes.push(read);
		}
	}
	return {
		model: model.name,
		table,
		columns,
		...(primaryKey === undefined ? {} : { primaryKey }),
		unique,
		indexes,
	};
}

export function readPrismaSchema(source: string, file: string): PrismaReading {
	const models: Model[] = [];
	const unresolved: UnreadText[] = [];
	const unread = (text: string) => unresolved.push({ file, text });

	let block: { opening: string; model?: Model } | undefined;
	let datasource: string | undefined;
	let waiting: string[] = [];
	const unwait = () => {
		for (const note of waiting) unread(note);
		waiting = [];
	};
	for (const raw of source.split(/\r?\n/)) {
		const line = raw.trim();
		if (NOTE.test(line)) {
			if (block?.model === undefined) unread(line);
			else waiting.push(line);
			continue;
		}
		if (PLAIN_NOTE.test(line)) {
			unread(line);
			continue;
		}
		if (line === "" || line.startsWith("//")) continue;
		if (block === undefined) {
			const open = BLOCK_OPEN.exec(line);
			if (open === null) {
				unread(line);
				continue;
			}
			const [, keyword = "", name = ""] = open;
			if (keyword === "model") {
				const model: Model = {
					name,
					opening: line,
					fields: [],
					attributes: [],
				};
				models.push(model);
				block = { opening: line, model };
			} else {
				if (!SKIPPED_BLOCKS.includes(keyword)) unread(line);
				else if (keyword === "datasource") {
					if (datasource === undefined) datasource = name;
					else unread(line);
				}
				block = { opening: line };
			}
			continue;
		}
		if (line === "}") {
			unwait();
			block = undefined;
			continue;
		}
		if (block.model === undefined) continue;
		if (line.startsWith("@@")) {
			unwait();
			block.model.attributes.push(line);
			continue;
		}
		const field = readField(line);
		if (field === undefined) {
			unread(line);
			unwait();
		} else {
			field.notes = waiting;
			waiting = [];
			block.model.fields.push(field);
		}
	}
	unwait();
	if (block !== undefined) {
		unread(block.opening);
		if (block.model !== undefined) models.pop();
	}

	const byName = new Map(models.map((m, index) => [m.name, { m, index }]));
	const shapes = models.map((m) =>
		schemaModel(m, (type) => byName.has(type), unread),
	);
	const tableOf = new Map(shapes.map((s) => [s.model, s.table]));
	const tableName = (model: string) => tableOf.get(model) ?? model;
	const held = new Set<string>();
	const owning = models.filter((model) => {
		const name = tableName(model.name);
		if (!held.has(name)) {
			held.add(name);
			return true;
		}
		unread(model.opening);
		return false;
	});
	const tables: SchemaTable[] = owning.map((model) => {
		const relations: Relation[] = [];
		const add = (model: string, cardinality: Cardinality) => {
			const to = tableName(model);
			if (
				!relations.some((r) => r.to === to && r.cardinality === cardinality)
			) {
				relations.push({ to, cardinality });
			}
		};
		const self = byName.get(model.name);
		for (const field of model.fields) {
			const other = byName.get(field.type);
			if (other === undefined || self === undefined) continue;
			const counterparts = other.m.fields.filter(
				(f) =>
					f !== field &&
					f.type === model.name &&
					f.relationName === field.relationName,
			);
			const back = counterparts[0];
			if (back === undefined || counterparts.length > 1) {
				unread(field.line);
				continue;
			}
			if (field.list && !back.list) {
				add(other.m.name, "1-n");
			} else if (field.list && back.list) {
				const first =
					self.index !== other.index
						? self.index < other.index
						: model.fields.indexOf(field) < model.fields.indexOf(back);
				if (first) add(other.m.name, "n-n");
			} else if (!field.list && !back.list) {
				if (field.holdsKeys === back.holdsKeys) unread(field.line);
				else if (!field.holdsKeys) add(other.m.name, "1-1");
			}
		}
		return {
			kind: "table",
			name: tableName(model.name),
			store: datasource ?? "db",
			relations,
		};
	});
	const byTable = new Map(tables.map((t) => [t.name, t]));
	const shapeOf = new Map(shapes.map((s) => [s.model, s]));
	const target = (name: string): SchemaTable | undefined =>
		byTable.get(
			byName.has(name)
				? tableName(name)
				: (shapes.find((s) => s.table === name)?.table ?? ""),
		);
	for (const model of models) {
		const keyed = new Set(model.fields.flatMap((f) => f.keys));
		const shape = shapeOf.get(model.name);
		for (const field of model.fields) {
			const [note, ...more] = field.notes;
			if (note === undefined) continue;
			const name = NOTE_NAME.exec(note)?.[1];
			const on =
				more.length > 0 || name === undefined ? undefined : target(name);
			if (
				on === undefined ||
				field.list ||
				byName.has(field.type) ||
				field.attributes.includes("@relation") ||
				keyed.has(field.name)
			) {
				for (const each of field.notes) unread(each);
				continue;
			}
			const column =
				shape?.columns.find((c) => c.field === field.name)?.column ??
				field.name;
			const alone = [
				...(shape?.primaryKey === undefined ? [] : [shape.primaryKey]),
				...(shape?.unique ?? []),
			].some((k) => k.columns.length === 1 && k.columns[0] === column);
			const held: Relation = {
				to: tableName(model.name),
				cardinality: alone ? "1-1" : "1-n",
				held: "column",
			};
			if (
				!on.relations.some(
					(r) =>
						r.held === held.held &&
						r.to === held.to &&
						r.cardinality === held.cardinality,
				)
			) {
				on.relations.push(held);
			}
		}
	}
	const writes: TableWrite[] = models
		.filter((model) =>
			model.fields.some((f) => f.cascades && byName.has(f.type)),
		)
		.map((model) => ({ table: tableName(model.name), op: "cascade", file }));
	return { tables, unresolved, writes, models: shapes };
}
