import { describe, expect, test } from "vitest";
import {
	type Client,
	type Entity,
	type Flow,
	isWaitAnswer,
	type Layer,
	type Module,
	type Page,
	READ_FIELDS,
	READ_MODEL_WAYS,
	type ReadModel,
	readFieldMessage,
	type Store,
	type Surface,
	type Table,
	tableKind,
	templateRootOf,
} from "./vocabulary.js";

test("a layer constructs with its minimum fields", () => {
	const layer: Layer = { kind: "layer", name: "modules", mayImport: [] };
	expect(layer.kind).toBe("layer");
});

test("a module constructs with its minimum fields", () => {
	const module: Module = {
		kind: "module",
		name: "Books",
		path: "src/modules/books",
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
	};
	expect(module.kind).toBe("module");
});

test("an entity constructs with its minimum fields", () => {
	const entity: Entity = {
		kind: "entity",
		name: "Book",
		module: "Books",
		history: false,
		facts: [],
		tables: [],
	};
	expect(entity.kind).toBe("entity");
});

test("a surface constructs with its minimum fields", () => {
	const surface: Surface = {
		kind: "surface",
		name: "books.list",
		module: "Books",
		writes: [],
	};
	expect(surface.kind).toBe("surface");
});

test("a page constructs with its minimum fields", () => {
	const page: Page = {
		kind: "page",
		name: "BookList",
		client: "web",
		path: "/books",
		reads: [],
		tools: [],
	};
	expect(page.kind).toBe("page");
});

test("a client constructs with its minimum fields", () => {
	const client: Client = {
		kind: "client",
		name: "web",
		path: "client",
		layer: "client",
		form: "spa",
	};
	expect(client.kind).toBe("client");
});

test("a store constructs with its minimum fields", () => {
	const store: Store = { kind: "store", name: "main", engine: "postgres" };
	expect(store.kind).toBe("store");
});

test("a table constructs with its minimum fields", () => {
	const table: Table = {
		kind: "table",
		name: "book_fact",
		store: "main",
		derived: false,
		relations: [],
	};
	expect(table.kind).toBe("table");
});

test("the types reject a wrong binding (compile-time)", () => {
	const surface: Surface = {
		kind: "surface",
		name: "books.list",
		module: "Books",
		// @ts-expect-error "grpc" is not a binding.
		binding: "grpc",
		writes: [],
	};
	expect(surface.binding).toBe("grpc");
});

test("the types reject a wrong cardinality (compile-time)", () => {
	const table: Table = {
		kind: "table",
		name: "book_fact",
		store: "main",
		derived: false,
		// @ts-expect-error "n-1" is not a cardinality.
		relations: [{ to: "book_view", cardinality: "n-1" }],
	};
	expect(table.relations[0]?.cardinality).toBe("n-1");
});

describe("read models", () => {
	test("tableKind reads the three kinds: facts, derived, stateful", () => {
		expect(tableKind({ derived: false })).toBe("facts");
		expect(tableKind({ derived: true })).toBe("derived");
		expect(tableKind({ derived: false, stateful: true })).toBe("stateful");
	});

	test("the ways a read model is kept, in declared order", () => {
		expect(READ_MODEL_WAYS).toEqual(["inline", "after", "on-read", "snapshot"]);
	});

	test("a read model constructs with its minimum fields", () => {
		const readModel: ReadModel = {
			kind: "readmodel",
			name: "Shelves",
			module: "Books",
			from: ["Book"],
			kept: ["inline", "after"],
			tables: ["Shelf"],
		};
		expect(readModel.kind).toBe("readmodel");
	});

	test("the types reject a way that is not one (compile-time)", () => {
		const readModel: ReadModel = {
			kind: "readmodel",
			name: "Shelves",
			module: "Books",
			from: ["Book"],
			// @ts-expect-error "live" is not a way a read model is kept.
			kept: ["live"],
			tables: [],
		};
		expect(readModel.kept).toEqual(["live"]);
	});

	test("a surface may say what it reads; a stateful table says so", () => {
		const surface: Surface = {
			kind: "surface",
			name: "books.list",
			module: "Books",
			writes: [],
			reads: ["Shelves"],
		};
		const table: Table = {
			kind: "table",
			name: "Visit",
			store: "main",
			derived: false,
			stateful: true,
			relations: [],
		};
		expect([surface.reads, table.stateful]).toEqual([["Shelves"], true]);
	});
});

describe("flows", () => {
	test("a flow constructs with its name and its module", () => {
		const flow: Flow = {
			kind: "flow",
			name: "Order.fulfil",
			module: "Order",
		};
		expect(flow.kind).toBe("flow");
	});

	test("the types reject an actor (compile-time): it cites no authority", () => {
		const flow: Flow = {
			kind: "flow",
			name: "Order.fulfil",
			module: "Order",
			// @ts-expect-error a flow has no actor.
			actor: "a person",
		};
		expect(flow.name).toBe("Order.fulfil");
	});
});

describe("the fields a reader reads", () => {
	test("READ_FIELDS: a surface's binding, shape, access, writes, reads, offers, approval, receives and file, a page's render, access, path, calls and files, a flow's version, input, marks, migrations, waits, asks, offers, approval, starts, on, standing, actsFor, memory, approvers, escalation, models, fallback, limits, reads and file, a module's imports, takes and gate, an entity's facts and file, an eval's points, changes and pass and a port's interface file, contract file, contract form, adapters, members, variable and gateways; readFieldMessage names the noun, its name and the field", () => {
		expect(READ_FIELDS).toEqual({
			surface: [
				"binding",
				"shape",
				"access",
				"writes",
				"reads",
				"offers",
				"approval",
				"receives",
				"file",
			],
			page: ["render", "access", "path", "calls", "files"],
			flow: [
				"version",
				"input",
				"marks",
				"migrations",
				"waits",
				"asks",
				"offers",
				"approval",
				"starts",
				"on",
				"standing",
				"actsFor",
				"memory",
				"approvers",
				"escalation",
				"models",
				"fallback",
				"limits",
				"reads",
				"file",
			],
			template: ["files", "hash", "slots", "importedBy"],
			module: ["imports", "takes", "gate"],
			entity: ["facts", "file"],
			eval: ["cases", "points", "changes", "pass"],
			port: ["file", "adapters", "members", "variable", "gateways"],
		});
		expect(readFieldMessage("surface", "orders.list", "access")).toBe(
			'surface "orders.list": access is read from the code, never declared; remove it',
		);
		expect(readFieldMessage("surface", "order.place", "writes")).toBe(
			'surface "order.place": writes is read from the code, never declared; remove it',
		);
		expect(readFieldMessage("module", "Order", "imports")).toBe(
			'module "Order": imports is read from the code, never declared; remove it',
		);
	});
});

describe("a module's templates root", () => {
	test("templateRootOf: <path>/templates (templates at the root); forward slashes, no leading ./, no trailing /", () => {
		expect(templateRootOf({ path: "backend/src/modules/Mail" })).toBe(
			"backend/src/modules/Mail/templates",
		);
		expect(templateRootOf({ path: "" })).toBe("templates");
		expect(templateRootOf({ path: "./backend\\Mail/" })).toBe(
			"backend/Mail/templates",
		);
	});
});

describe("who may answer a wait", () => {
	test("isWaitAnswer: true for flow and the four answers, false for Flow, flows and flow:", () => {
		for (const answer of ["starter", "anyone", "signed-in", "role:service"]) {
			expect(isWaitAnswer(answer), answer).toBe(true);
		}
		expect(isWaitAnswer("flow")).toBe(true);
		for (const answer of ["Flow", "flows", "flow:"]) {
			expect(isWaitAnswer(answer), answer).toBe(false);
		}
	});
});
