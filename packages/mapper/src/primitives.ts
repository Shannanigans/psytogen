import type {
	Client,
	Entity,
	Eval,
	Flow,
	Layer,
	Module,
	Page,
	ReadModel,
	Store,
	Surface,
} from "./vocabulary.js";
import { READ_FIELDS, readFieldMessage } from "./vocabulary.js";

export type Fields<T> = {
	[K in keyof T as Exclude<K, "kind">]: Exclude<
		T[K],
		undefined
	> extends (infer U)[]
		? readonly U[]
		: T[K];
};

export type DeclaredSurface = Fields<
	Omit<Surface, (typeof READ_FIELDS.surface)[number]>
>;
export type DeclaredPage = Fields<
	Omit<Page, (typeof READ_FIELDS.page)[number]>
>;
export type DeclaredFlow = Fields<
	Omit<Flow, (typeof READ_FIELDS.flow)[number]>
>;
export type DeclaredModule = Fields<
	Omit<Module, (typeof READ_FIELDS.module)[number]>
>;
export type DeclaredEntity = Fields<
	Omit<Entity, (typeof READ_FIELDS.entity)[number]>
>;
export type DeclaredEval = Fields<
	Omit<Eval, (typeof READ_FIELDS.eval)[number]>
>;

export class DeclarationError extends Error {
	override name = "DeclarationError";
}

function refuseRead(kind: keyof typeof READ_FIELDS, fields: object): void {
	for (const field of READ_FIELDS[kind]) {
		if ((fields as Record<string, unknown>)[field] !== undefined) {
			throw new DeclarationError(
				readFieldMessage(kind, (fields as { name?: unknown }).name, field),
			);
		}
	}
}

function list<T>(items: readonly T[]): T[] {
	return Object.freeze([...items]) as T[];
}

export function defineLayer(fields: Fields<Layer>): Layer {
	return Object.freeze({
		kind: "layer",
		name: fields.name,
		mayImport: list(fields.mayImport),
	});
}

export function defineClient(fields: Fields<Client>): Client {
	return Object.freeze({
		kind: "client",
		name: fields.name,
		path: fields.path,
		layer: fields.layer,
		form: fields.form,
	});
}

export function defineStore(fields: Fields<Store>): Store {
	return Object.freeze({
		kind: "store",
		name: fields.name,
		engine: fields.engine,
	});
}

export function defineModule(fields: DeclaredModule): Module {
	refuseRead("module", fields);
	return Object.freeze({
		kind: "module",
		name: fields.name,
		path: fields.path,
		layer: fields.layer,
		...(fields.purpose === undefined ? {} : { purpose: fields.purpose }),
		pages: list(fields.pages),
		tables: list(fields.tables),
	});
}

export function defineEntity(fields: DeclaredEntity): Entity {
	refuseRead("entity", fields);
	return Object.freeze({
		kind: "entity",
		name: fields.name,
		module: fields.module,
		history: fields.history,
		tables: list(fields.tables),
	});
}

export function defineSurface(fields: DeclaredSurface): Surface {
	refuseRead("surface", fields);
	return Object.freeze({
		kind: "surface",
		name: fields.name,
		module: fields.module,
	});
}

export function definePage(fields: DeclaredPage): Page {
	refuseRead("page", fields);
	return Object.freeze({
		kind: "page",
		name: fields.name,
		client: fields.client,
		reads: list(fields.reads),
		tools: list(fields.tools),
		...(fields.streams === undefined || fields.streams.length === 0
			? {}
			: { streams: list(fields.streams) }),
	});
}

export function defineReadModel(
	fields: Fields<Omit<ReadModel, "file">>,
): ReadModel {
	return Object.freeze({
		kind: "readmodel",
		name: fields.name,
		module: fields.module,
		from: list(fields.from),
		kept: list(fields.kept),
		tables: list(fields.tables),
		...(fields.rebuild === undefined ? {} : { rebuild: fields.rebuild }),
		...(fields.also === undefined ? {} : { also: fields.also }),
		...(fields.grants === undefined ? {} : { grants: fields.grants }),
		...(fields.after === undefined ? {} : { after: fields.after }),
	});
}

export function defineFlow(fields: DeclaredFlow): Flow {
	refuseRead("flow", fields);
	return Object.freeze({
		kind: "flow",
		name: fields.name,
		module: fields.module,
	});
}

export function defineEval(fields: DeclaredEval): Eval {
	refuseRead("eval", fields);
	return Object.freeze({
		kind: "eval",
		name: fields.name,
		module: fields.module,
		flow: fields.flow,
	});
}
