import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import type { SchemaTable } from "../vocabulary.js";
import { readPrismaSchema } from "./prisma.js";

const FILE = "schema.prisma";

function tables(source: string): SchemaTable[] {
	return readPrismaSchema(source, FILE).tables;
}

function relationsOf(source: string): Record<string, string[]> {
	return Object.fromEntries(
		tables(source).map((t) => [
			t.name,
			t.relations.map((r) => `${r.cardinality} ${r.to}`),
		]),
	);
}

describe("cascades", () => {
	test("a relation field with `onDelete: Cascade` is a cascade write on the model holding it, once per table", () => {
		const read = readPrismaSchema(
			`
model Ledger {
  id      String  @id
  tallies Tally[]
  notes   Note[]
}
model Tally {
  id       String @id
  ledgerId String
  ledger   Ledger @relation(fields: [ledgerId], references: [id], onDelete: Cascade)
  otherId  String
  other    Ledger @relation("other", fields: [otherId], references: [id], onDelete: Cascade)
}
model Note {
  id       String @id
  ledgerId String
  ledger   Ledger @relation(fields: [ledgerId], references: [id], onDelete: SetNull)
}`,
			FILE,
		);
		expect(read.writes).toEqual([
			{ table: "Tally", op: "cascade", file: FILE },
		]);
	});

	test("no `onDelete: Cascade`, no write", () => {
		expect(
			readPrismaSchema(
				"model A {\n  id Int @id\n  bs B[]\n}\nmodel B {\n  id Int @id\n  aId Int\n  a A @relation(fields: [aId], references: [id])\n}\n",
				FILE,
			).writes,
		).toEqual([]);
	});
});

describe("readPrismaSchema", () => {
	test("the fixture's schema gives the tables its expected.json holds", () => {
		const root = new URL("../../fixtures/reader/ref-shaped/", import.meta.url);
		const source = readFileSync(
			fileURLToPath(new URL("backend/prisma/schema.prisma", root)),
			"utf8",
		);
		const expected = JSON.parse(
			readFileSync(fileURLToPath(new URL("expected.json", root)), "utf8"),
		) as { tables: SchemaTable[] };
		expect({ ...readPrismaSchema(source, FILE), models: undefined }).toEqual({
			tables: expected.tables,
			unresolved: [],
			writes: [{ table: "Profile", op: "cascade", file: FILE }],
		});
	});

	test("every model is a table in the db store, with no kind, in declaration order", () => {
		const read = tables(
			"model B {\n  id Int @id\n}\n\nmodel A {\n  id Int @id\n}\n",
		);
		expect(read).toEqual([
			{ kind: "table", name: "B", store: "db", relations: [] },
			{ kind: "table", name: "A", store: "db", relations: [] },
		]);
	});

	test("a list on one side and a keyed scalar on the other is 1-n from the list side", () => {
		expect(
			relationsOf(`
model User {
  id    Int    @id
  posts Post[]
}
model Post {
  id     Int  @id
  userId Int
  user   User @relation(fields: [userId], references: [id])
}`),
		).toEqual({ User: ["1-n Post"], Post: [] });
	});

	test("lists on both sides are n-n, recorded once, on the model declared first", () => {
		expect(
			relationsOf(`
model Tag {
  id    Int    @id
  posts Post[]
}
model Post {
  id   Int   @id
  tags Tag[]
}`),
		).toEqual({ Tag: ["n-n Post"], Post: [] });
	});

	test("scalars on both sides are 1-1, on the side without the keys", () => {
		expect(
			relationsOf(`
model Profile {
  id     Int  @id
  userId Int  @unique
  user   User @relation(fields: [userId], references: [id])
}
model User {
  id      Int      @id
  profile Profile?
}`),
		).toEqual({ Profile: [], User: ["1-1 Profile"] });
	});

	test("a named self-relation is 1-n from the model to itself", () => {
		expect(
			relationsOf(`
model Folder {
  id       Int      @id
  parentId Int?
  parent   Folder?  @relation("Tree", fields: [parentId], references: [id])
  children Folder[] @relation("Tree")
}`),
		).toEqual({ Folder: ["1-n Folder"] });
	});

	test("two named relations between the same models pair by name and record once", () => {
		const source = `
model Tag {
  id          Int           @id
  ancestors   TagAncestor[] @relation(name: "tag")
  descendants TagAncestor[] @relation("ancestor")
}
model TagAncestor {
  tagId      Int
  ancestorId Int
  tag        Tag @relation("tag", fields: [tagId], references: [id])
  ancestor   Tag @relation(name: "ancestor", fields: [ancestorId], references: [id])
}`;
		expect(relationsOf(source)).toEqual({
			Tag: ["1-n TagAncestor"],
			TagAncestor: [],
		});
		expect(readPrismaSchema(source, FILE).unresolved).toEqual([]);
	});

	test("Unsupported types with nested parentheses, block attributes, comments and enums read cleanly", () => {
		const read = readPrismaSchema(
			`generator client {
  provider = "prisma-client"
}
datasource db {
  provider = "postgresql"
}
enum Role {
  ADMIN
  USER
}
// a comment
/// a doc comment
model Card {
  id        Int                         @id
  role      Role
  embedding Unsupported("vector(768)")?
  search    Unsupported("tsvector")?

  @@index([role])
}`,
			FILE,
		);
		expect(read.tables.map((t) => t.name)).toEqual(["Card"]);
		expect(read.unresolved).toEqual([]);
	});

	test("unknown shapes go to unresolved with their line", () => {
		const read = readPrismaSchema(
			`view Totals {
  n Int
}
model Lonely {
  id    Int   @id
  ghost Other
  pair  Pair
}
model Other {
  id Int @id
}
model Pair {
  id     Int    @id
  lonely Lonely
}
model Open {
  id Int @id
  ? broken
`,
			FILE,
		);
		expect(read.unresolved).toEqual([
			{ file: FILE, text: "view Totals {" },
			{ file: FILE, text: "? broken" },
			{ file: FILE, text: "model Open {" },
			{ file: FILE, text: "ghost Other" },
			{ file: FILE, text: "pair  Pair" },
			{ file: FILE, text: "lonely Lonely" },
		]);
	});
});

describe("readPrismaSchema: the database's names and keys", () => {
	const MAPPED = `model User {
  id       String    @id
  sessions Session[]

  @@map("user")
}

model Session {
  id     String @id
  userId String @map("user_id")
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("session")
}`;

	test("a table is named by @@map, a column by @map; a relation's end and a cascade by the table's name; the model's name kept in models", () => {
		const read = readPrismaSchema(MAPPED, FILE);
		expect(read.tables.map((t) => [t.name, t.relations])).toEqual([
			["user", [{ to: "session", cardinality: "1-n" }]],
			["session", []],
		]);
		expect(read.writes).toEqual([
			{ table: "session", op: "cascade", file: FILE },
		]);
		expect(read.models.map((m) => [m.model, m.table])).toEqual([
			["User", "user"],
			["Session", "session"],
		]);
		expect(read.models[1]?.columns).toEqual([
			{
				field: "id",
				column: "id",
				type: "String",
				optional: false,
				list: false,
			},
			{
				field: "userId",
				column: "user_id",
				type: "String",
				optional: false,
				list: false,
			},
		]);
		expect(read.unresolved).toEqual([]);
	});

	test("@id, @@id, @unique, @@unique and @@index are read, each named by map:, else Prisma's default; a native type is kept", () => {
		const read = readPrismaSchema(
			`model Event {
  stream  String
  version Int      @map("ver")
  token   String   @unique
  code    String?  @unique(map: "event_code")
  at      DateTime @db.Timestamptz(6)
  tags    String[]

  @@id([stream, version])
  @@unique([token, stream], map: "event_token")
  @@index([version(sort: Desc)])
  @@index(fields: [at], map: "event_at")
}

model Row {
  id Int @id(map: "row_key") @default(autoincrement())
}`,
			FILE,
		);
		const [event, row] = read.models;
		expect(event?.primaryKey).toEqual({
			name: "Event_pkey",
			columns: ["stream", "ver"],
		});
		expect(event?.unique).toEqual([
			{ name: "Event_token_key", columns: ["token"] },
			{ name: "event_code", columns: ["code"] },
			{ name: "event_token", columns: ["token", "stream"] },
		]);
		expect(event?.indexes).toEqual([
			{ name: "Event_ver_idx", columns: ["ver"] },
			{ name: "event_at", columns: ["at"] },
		]);
		expect(event?.columns.find((c) => c.field === "at")).toEqual({
			field: "at",
			column: "at",
			type: "DateTime",
			native: "Timestamptz",
			optional: false,
			list: false,
		});
		expect(event?.columns.find((c) => c.field === "code")?.optional).toBe(true);
		expect(event?.columns.find((c) => c.field === "tags")?.list).toBe(true);
		expect(row?.primaryKey).toEqual({ name: "row_key", columns: ["id"] });
		expect(row?.unique).toEqual([]);
		expect(read.unresolved).toEqual([]);
	});

	test("an @@index or @@unique whose field list does not read is unresolved, with its line; any other @@ attribute is passed over", () => {
		const read = readPrismaSchema(
			`model A {
  id String @id

  @@index(raw("x"))
  @@unique(name: "y")
  @@schema("public")
  @@ignore
}`,
			FILE,
		);
		expect(read.unresolved).toEqual([
			{ file: FILE, text: '@@index(raw("x"))' },
			{ file: FILE, text: '@@unique(name: "y")' },
		]);
		expect(read.models[0]?.indexes).toEqual([]);
		expect(read.models[0]?.unique).toEqual([]);
		expect(read.tables.map((t) => t.name)).toEqual(["A"]);
	});
});

describe("readPrismaSchema: a table's store, and one table per name", () => {
	test("each table's store is the first datasource block's name, a second block's opening line unread; db with none; a second model of one table is its opening line unread and no second table", () => {
		const model = "model A {\n  id String @id\n}\n";
		expect(
			readPrismaSchema(
				`datasource main {\n  provider = "postgresql"\n}\n${model}`,
				FILE,
			).tables.map((t) => t.store),
		).toEqual(["main"]);
		const two = readPrismaSchema(
			`datasource main {\n  provider = "postgresql"\n}\ndatasource other {\n  provider = "sqlite"\n}\n${model}`,
			FILE,
		);
		expect(two.tables.map((t) => t.store)).toEqual(["main"]);
		expect(two.unresolved).toEqual([
			{ file: FILE, text: "datasource other {" },
		]);
		expect(readPrismaSchema(model, FILE).tables.map((t) => t.store)).toEqual([
			"db",
		]);
		const twice = readPrismaSchema(
			'model Note {\n  id String @id\n  @@map("note")\n}\nmodel note {\n  id String @id\n}\n',
			FILE,
		);
		expect(twice.tables.map((t) => t.name)).toEqual(["note"]);
		expect(twice.unresolved).toEqual([{ file: FILE, text: "model note {" }]);
		expect(twice.models.map((m) => m.model)).toEqual(["Note", "note"]);
	});
});

describe("readPrismaSchema: a model never closed", () => {
	test("a truncated block after a good schema: the good tables, its opening line one unread line, and no Broken: no table, no model, no relation to it", () => {
		const read = readPrismaSchema(
			[
				"model Order {",
				"  id    String @id",
				"  lines Line[]",
				'  @@map("orders")',
				"}",
				"model Line {",
				"  id      String @id",
				"  orderId String",
				"  order   Order  @relation(fields: [orderId], references: [id], onDelete: Cascade)",
				"}",
				"model Broken {",
				"  id    String @id",
				"  order Order",
			].join("\n"),
			FILE,
		);
		expect(read.tables.map((t) => [t.name, t.relations])).toEqual([
			["orders", [{ to: "Line", cardinality: "1-n" }]],
			["Line", []],
		]);
		expect(read.models.map((m) => m.model)).toEqual(["Order", "Line"]);
		expect(read.writes).toEqual([{ table: "Line", op: "cascade", file: FILE }]);
		expect(read.unresolved).toEqual([{ file: FILE, text: "model Broken {" }]);
	});
});

describe("readPrismaSchema: a relation a column holds alone", () => {
	const HELD = { cardinality: "1-n", held: "column" } as const;

	test("a note above a scalar column is a relation held by it, on the table it names, after that table's key-held relations; named by the model or by its table, a column with @map read the same", () => {
		const read = readPrismaSchema(
			`model User {
  id       String    @id
  sessions Session[]

  @@map("user")
}

model Session {
  id     String @id
  userId String
  user   User   @relation(fields: [userId], references: [id])

  @@map("session")
}

model Totals {
  id        String @id
  /// relation: User
  owner_id  String
  /// relation: user

  // The user who approved it, by its table's name.
  /// The approver.
  approver  String @map("approver_id")
  /// relation: Totals
  parent_id String?

  @@map("totals")
}`,
			FILE,
		);
		expect(read.tables.map((t) => [t.name, t.relations])).toEqual([
			[
				"user",
				[
					{ to: "session", cardinality: "1-n" },
					{ to: "totals", ...HELD },
				],
			],
			["session", []],
			["totals", [{ to: "totals", ...HELD }]],
		]);
		expect(read.unresolved).toEqual([]);
		expect(read.writes).toEqual([]);
		const plain = readPrismaSchema(
			`model Totals {\n  id String @id\n  owner_id String\n}`,
			FILE,
		);
		const noted = readPrismaSchema(
			`model Totals {\n  id String @id\n  /// relation: Totals\n  owner_id String\n}`,
			FILE,
		);
		expect(noted.models).toEqual(plain.models);
	});

	test("its cardinality read from the column's keys: 1-1 for @id and @unique, and for @@id and @@unique of the column alone; 1-n beside a composite @@unique; a note naming its own model is a relation to itself", () => {
		expect(
			relationsOf(`model User {
  id String @id
}
model Profile {
  /// relation: User
  user_id String @id
}
model Badge {
  id      String @id
  /// relation: User
  user_id String @unique
}
model Seat {
  id      String @id
  /// relation: User
  user_id String
  row     Int

  @@unique([user_id, row])
}
model Card {
  /// relation: User
  holder String @map("holder_id")

  @@id([holder])
}
model Pass {
  id      String @id
  /// relation: User
  user_id String

  @@unique([user_id], map: "pass_user")
}
model Folder {
  id        String  @id
  /// relation: Folder
  parent_id String?
}`),
		).toEqual({
			User: ["1-1 Profile", "1-1 Badge", "1-n Seat", "1-1 Card", "1-1 Pass"],
			Profile: [],
			Badge: [],
			Seat: [],
			Card: [],
			Pass: [],
			Folder: ["1-n Folder"],
		});
	});

	test("a note naming nothing, in another form, above a list field, a relation field, a field carrying @relation or a keyed column: one unread line each, its own, and no relation", () => {
		const read = readPrismaSchema(
			`model User {
  id     String @id
  /// relation: Post
  posts  Post[]
}
model Post {
  id     String   @id
  /// relation: Nobody
  a      String
  /// relation: User 1-1
  b      String
  /// relation: User n-n
  c      String
  /// relation:
  d      String
  /// relation: User.id
  e      String
  /// relation: User
  tags   String[]
  /// relation: User
  f      String   @relation("x")
  /// relation: User
  userId String
  /// relation: User
  user   User     @relation(fields: [userId], references: [id])
}`,
			FILE,
		);
		expect(read.tables.map((t) => [t.name, t.relations])).toEqual([
			["User", [{ to: "Post", cardinality: "1-n" }]],
			["Post", []],
		]);
		expect(read.unresolved).toEqual(
			[
				"/// relation: Post",
				"/// relation: Nobody",
				"/// relation: User 1-1",
				"/// relation: User n-n",
				"/// relation:",
				"/// relation: User.id",
				"/// relation: User",
				"/// relation: User",
				"/// relation: User",
				"/// relation: User",
			].map((text) => ({ file: FILE, text })),
		);
	});

	test("two notes above one column, a note with no field after it or outside a model, and a // note: one unread line each; a key-held and a column-held relation between the same two tables both recorded", () => {
		const read = readPrismaSchema(
			`/// relation: Agent
// relation: Agent
model Agent {
  id        String          @id
  /// relation: Agent
  /// relation: Agent
  twice     String
  // relation: Agent
  plain     String
  delegates AgentDelegate[]
  /// relation: Agent

  @@map("agents")
}

enum Role {
  /// relation: Agent
  ADMIN
}

model AgentDelegate {
  agent_id    String
  /// relation: Agent
  delegate_id String
  agent       Agent  @relation(fields: [agent_id], references: [id], onDelete: Cascade)
  /// relation: agents
  ???
  /// relation: Agent

  @@id([agent_id, delegate_id])
  @@map("agent_delegates")
}

model Open {
  id String @id
  /// relation: Agent`,
			FILE,
		);
		expect(read.tables.map((t) => [t.name, t.relations])).toEqual([
			[
				"agents",
				[
					{ to: "agent_delegates", cardinality: "1-n" },
					{ to: "agent_delegates", ...HELD },
				],
			],
			["agent_delegates", []],
		]);
		expect(read.unresolved.map((u) => u.text)).toEqual([
			"/// relation: Agent",
			"// relation: Agent",
			"// relation: Agent",
			"/// relation: Agent",
			"/// relation: Agent",
			"???",
			"/// relation: agents",
			"/// relation: Agent",
			"/// relation: Agent",
			"model Open {",
			"/// relation: Agent",
			"/// relation: Agent",
		]);
	});
});
