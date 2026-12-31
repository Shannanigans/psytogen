import { expect, test } from "vitest";
import { MarkReader, readTableMarks } from "./marks.js";
import type { UnreadText } from "./prisma.js";
import { parseText } from "./syntax.js";

const IMPORTS = `import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Schema } from "effect";
`;

const files = (given: Record<string, string>) => ({
	known: (file: string) => Object.hasOwn(given, file),
	parseFile: (file: string) => parseText(file, given[file] ?? ""),
});

const ROW = "modules/Order/tables/note.ts";

function read(text: string, others: Record<string, string> = {}, row = "Note") {
	const { known, parseFile } = files({ ...others, [ROW]: text });
	const unread: UnreadText[] = [];
	const [model] = readTableMarks(
		[ROW],
		[{ model: row, table: "note", columns: [], unique: [], indexes: [] }],
		known,
		parseFile,
		unread,
	);
	expect(unread.every((l) => l.form === "mark" && l.file === ROW)).toBe(true);
	return { marks: model?.marks, lines: unread.map((l) => l.text) };
}

const note = (fields: string, before = "") =>
	`${IMPORTS}${before}export const Note = Schema.Struct({ ${fields} });
export const marks = marksOf(Note);
`;

test("a field is whose the nearest struct around it names, a list's items and an optional or nullable field among them, else the first person its facts name", () => {
	expect(
		read(
			note(`by: Schema.NullOr(person(Schema.String)),
				text: personal(Schema.String),
				lines: Schema.optional(Schema.Array(Schema.Struct({ said: personal(Schema.String) }))),
				replies: Schema.Array(Schema.Struct({ from: person(Schema.String), said: personal(Schema.String) })),`),
		),
	).toEqual({
		marks: {
			by: { mark: "person" },
			text: { mark: "personal", whose: { named: "by" } },
			"lines[].said": { mark: "personal", whose: { named: "by" } },
			"replies[].from": { mark: "person" },
			"replies[].said": {
				mark: "personal",
				whose: { named: "replies[].from" },
			},
		},
		lines: [],
	});
	expect(
		read(
			note(
				"text: personal(Schema.String), of: Schema.Struct({ by: person(Schema.String) })",
			),
		),
	).toEqual({
		marks: {
			text: { mark: "personal", whose: { of: "first-named" } },
			"of.by": { mark: "person" },
		},
		lines: [],
	});
	expect(read(note("text: Schema.String"))).toEqual({ lines: [] });
});

test.each<[string, string, string]>([
	[
		"in a const of the file",
		note("by: By", "const By = person(Schema.String);\n"),
		"By = person(Schema.String)",
	],
	[
		"piped",
		note("by: Schema.String.pipe(person)"),
		"by: Schema.String.pipe(person)",
	],
	[
		"in a union",
		note("text: Schema.Union([personal(Schema.String), Schema.Null])"),
		"text: Schema.Union([personal(Schema.String), Schema.Null])",
	],
	[
		"inside a mark",
		note("text: personal(Schema.NullOr(personal(Schema.String)))"),
		"text: personal(Schema.NullOr(personal(Schema.String)))",
	],
	[
		"imported whole",
		`${note("by: P.person(Schema.String)")}import * as P from "@psytogen/flow/personal";`,
		"by: P.person(Schema.String)",
	],
	[
		"spread from another file's struct",
		note(
			"id: Schema.String, ...Base.fields",
			'import { Base } from "../by.ts";\n',
		),
		"...Base.fields",
	],
	[
		"in another file's const, by a const of it",
		note("by: By", 'import { By } from "../by.ts";\n'),
		"by: By",
	],
	[
		"in a const naming another file's",
		note("by: Mine", 'import { By } from "../by.ts";\nconst Mine = By;\n'),
		"by: Mine",
	],
	[
		"given by another file's function",
		note("by: whom()", 'import { whom } from "../by.ts";\n'),
		"by: whom()",
	],
	[
		"exported again by another file",
		note("by: who(Schema.String)", 'import { who } from "../by.ts";\n'),
		"by: who(Schema.String)",
	],
	[
		"in another file taken whole",
		note("by: All.By", 'import * as All from "../by.ts";\n'),
		"by: All.By",
	],
	[
		"in a row of another file",
		`${IMPORTS}import { Base } from "../by.ts";\nexport const marks = marksOf(Base);`,
		"Base",
	],
	[
		"of a second person",
		note("by: person(Schema.String), to: person(Schema.String)"),
		"to: person(Schema.String)",
	],
	[
		"of nobody",
		note("text: personal(Schema.String)"),
		"text: personal(Schema.String)",
	],
])("a mark %s is one line of the form", (_where, text, line) => {
	expect(
		read(text, {
			"modules/Order/by.ts": `${IMPORTS}const Id = person(Schema.String);\nexport const By = Schema.optional(Id);\nexport const Base = Schema.Struct({ by: Id });\nexport function whom() { return By; }\nexport { person as who } from "@psytogen/flow/personal";`,
		}).lines,
	).toEqual([line]);
});

test("a mark renamed on import, and a field that names another file's const holding none, are read", () => {
	const text = note("by: who(Schema.String), to: Plain, at: whole.Plain")
		.replace("person,", "person as who,")
		.concat(
			'import { Plain } from "../plain.ts";\nimport * as whole from "../plain.ts";',
		);
	expect(
		read(text, {
			"modules/Order/plain.ts": "export const Plain = Schema.String;",
		}),
	).toEqual({ marks: { by: { mark: "person" } }, lines: [] });
});

test("a table's row is the const marksOf is given, named as its model", () => {
	expect(read(note("by: person(Schema.String)"), {}, "Remark")).toEqual({
		lines: ["by: person(Schema.String)"],
	});
});

test("a payload is marked whole or by its fields, and the file's text is left without the marks read", () => {
	const text = `${IMPORTS}const Whole = personal(Schema.String);`;
	const { known, parseFile } = files({});
	const reader = new MarkReader(parseText("x.ts", text), known, parseFile);
	const whole = reader.source.program.body[2] as unknown as {
		declarations: [{ init: unknown }];
	};
	expect(reader.read(whole.declarations[0].init, { of: "sender" })).toEqual({
		"*": { mark: "personal", whose: { of: "sender" } },
	});
	expect(reader.unread).toEqual([]);
	expect(reader.plain.text).toBe(
		text.replace("personal(Schema.String)", "         Schema.String "),
	);
});
