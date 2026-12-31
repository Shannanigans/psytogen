import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addEntity } from "./add-entity.js";
import {
	addEval,
	EVALS_CONFIG,
	evalBullet,
	evalDeclaration,
	evalFiles,
} from "./add-eval.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import { readTemplates, templateDirectory } from "./templates.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-eval");

const EVAL = "backend/src/modules/Order/evals/fulfil/fulfil.eval.ts";

const EVALS = "backend/src/modules/Order/evals.ts";

const DECLARATION = [
	"export const fulfilEval = defineEval({",
	'\tname: "fulfil",',
	'\tmodule: "Order",',
	'\tflow: "Order.fulfil",',
	"});",
];

const BULLET = [
	"- Evals: each in `backend/src/modules/<Module>/evals/<flow>/`, written by `psytogen add eval",
	"  <Module>.<flow>` and declared in the module's `evals.ts`. `pnpm evals [<name>]` runs them,",
	"  only when asked; `pnpm psytogen eval <Module>.<flow> --accept` writes the result, `<flow>.json`,",
	"  to review and commit. CI never accepts.",
	"  Detail: `pnpm psytogen project-evals --help`.",
];

const OLDER_BULLETS: readonly (readonly string[])[] = [
	[
		"- Evals: each in `backend/src/modules/<Module>/evals/<flow>/`, written by `psytogen add eval",
		"  <Module>.<flow>`: the flow's recorded history (`<flow>.history.json`, recorded by the first",
		"  run from the flow's own run on the memory store), cut at a point, run forward under a",
		"  change, its waits answered by a person and graded by a judge, both through `Model`",
		"  (scripted until a model is given); the result, `<flow>.json`, written beside it for",
		"  version control. `pnpm evals [<name>]` runs them when asked; `pnpm test:unit` and",
		"  `pnpm test:integrated` never collect them. `evaluate` refuses a run of the agent under",
		"  test on a model cheaper than the recorded run's. A step that reads another entity's facts,",
		"  an agent's configuration among them, names each by its id in its answer's `reads`, so the",
		"  history holds them and the run forward reads them as they stood at the cut.",
	],
	[
		"- Running an eval: `pnpm psytogen eval <Module>.<flow>[:<point>] [--change <name>] [--accept]`",
		"  runs one eval's points (`after` a step or wait, optionally `until` a later one) under its",
		"  changes (`none`, the flow as recorded), each verdict by its `pass` rule (`{ differing: 0 }` by",
		"  default). Each run writes a run file under `.psytogen/evals/`, which git ignores, and never the",
		"  result: a case agrees when its verdict is the committed one in `<flow>.json` (`pass` when none",
		"  is committed), and one that differs fails, naming the `--accept` that takes it. `--accept`",
		"  writes the cases run into `<flow>.json`, to review and commit; CI runs `pnpm evals` and never",
		"  accepts. Exit 0 every case agrees, 1 one differs, 2 a case that did not finish.",
	],
	[
		"- Evals on the map: declare each eval in its module's `evals.ts` as `psytogen add eval` writes it,",
		"  `defineEval({ name, module, flow })`; its points, changes and `pass` rule are read from its",
		"  `<flow>.eval.ts`, never declared, and stating one is refused. `psytogen check` reports an eval",
		"  file no declaration names (`undeclared-eval`), a declaration with no file (`eval-file-missing`)",
		"  or naming a flow no module declares (`eval-flow-unknown`). A declared eval with no committed",
		"  `<flow>.json` is counted in `evals never run: N`, a warning that leaves the exit code alone,",
		"  each named with the accept that gives it a result, `psytogen eval <Module>.<flow> --accept`.",
	],
];

const insertion = (outcome: string, declared = outcome) => [
	{ file: "CLAUDE.md", anchor: "runtime", lines: BULLET, outcome },
	{ file: EVALS, anchor: "evals", lines: DECLARATION, outcome: declared },
];

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-eval-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	addFlow(dir, {
		module: "Order",
		name: "fulfil",
		flow: "link:/f",
		runtime: "link:/r",
	});
	return dir;
}

const fulfil = { module: "Order", flow: "fulfil" };

describe("addEval: the fixture", () => {
	test("on a project psytogen new wrote: the eval and evals.ts written, the config skipped, the bullet and the declaration inserted, nothing by hand", () => {
		const dir = project();
		expect(addEval(dir, fulfil)).toEqual({
			written: [EVAL, EVALS].sort(),
			skipped: [EVALS_CONFIG],
			insertions: insertion("inserted"),
			byHand: [],
		});
	});

	test("the eval is byte-equal to fixtures/add-eval/, the briefing to its CLAUDE.md", () => {
		const dir = project();
		addEval(dir, fulfil);
		const expected = fixtureTree(FIXTURE, dir);
		expect(Object.keys(expected)).toEqual(["CLAUDE.md", EVALS, EVAL].sort());
		for (const [path, text] of Object.entries(expected)) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("evalBullet is the fixture's bullet, the last of its Runtime list, its last line the Detail: line naming the topic project-evals", () => {
		expect(evalBullet()).toEqual(BULLET);
		expect(BULLET.at(-1)).toBe(
			"  Detail: `pnpm psytogen project-evals --help`.",
		);
		expect(read(FIXTURE, "CLAUDE.md")).toContain(
			`${BULLET.join("\n")}\n<!-- psytogen:runtime -->\n`,
		);
	});

	test("a briefing holding the three bullets an older add eval inserted: the next eval replaces the evals bullet where it stands and leaves the other two byte for byte", () => {
		const dir = project();
		addEval(dir, fulfil);
		const today = read(dir, "CLAUDE.md");
		const evals = `${BULLET.join("\n")}\n`;
		const older = today.replace(
			evals,
			`${OLDER_BULLETS.map((bullet) => bullet.join("\n")).join("\n")}\n`,
		);
		writeFileSync(join(dir, "CLAUDE.md"), older);
		expect(addEval(dir, fulfil).insertions).toEqual(
			insertion("replaced", "present"),
		);
		expect(read(dir, "CLAUDE.md")).toBe(
			older.replace(`${(OLDER_BULLETS[0] as string[]).join("\n")}\n`, evals),
		);
		expect(addEval(dir, fulfil).insertions).toEqual(insertion("present"));
	});

	test("evalFiles substitutes Module and flow into the eval's template, under the module's evals/<flow>/, beside the evals.ts skeleton", () => {
		const files = evalFiles("Invoice", "settle");
		expect(Object.keys(files)).toEqual([
			"backend/src/modules/Invoice/evals/settle/settle.eval.ts",
			"backend/src/modules/Invoice/evals.ts",
		]);
		expect(files["backend/src/modules/Invoice/evals.ts"]).toBe(
			readTemplates(templateDirectory("eval"))["evals.ts"],
		);
		const text = Object.values(files)[0] as string;
		expect(text).toContain('const MODULE = "Invoice";\n');
		expect(text).toContain('const EVAL = "settle";\n');
		expect(text).toContain(
			'import { definition, NAME } from "../../flows/settle.ts";\n',
		);
		expect(text).not.toContain("{{");
	});

	test("the config it writes while absent is the text new writes, read from templates/project/", () => {
		const dir = project();
		const config = read(dir, EVALS_CONFIG);
		rmSync(join(dir, EVALS_CONFIG));
		const result = addEval(dir, fulfil);
		expect(result.written).toEqual([EVAL, EVALS, EVALS_CONFIG].sort());
		expect(read(dir, EVALS_CONFIG)).toBe(config);
		expect(config).toBe(
			readTemplates(templateDirectory("project"))[EVALS_CONFIG],
		);
	});
});

describe("addEval: never overwriting", () => {
	test("a repeat writes nothing: every file skipped, the bullet present, no byte changed, a hand change kept", () => {
		const dir = project();
		addEval(dir, fulfil);
		const changed = `${read(dir, EVAL)}// changed by hand\n`;
		writeFileSync(join(dir, ...EVAL.split("/")), changed);
		const before = tree(dir);
		expect(addEval(dir, fulfil)).toEqual({
			written: [],
			skipped: [EVALS_CONFIG, EVAL, EVALS].sort(),
			insertions: insertion("present"),
			byHand: [],
		});
		expect(read(dir, EVAL)).toBe(changed);
		expect(tree(dir)).toEqual(before);
		const briefing = read(dir, "CLAUDE.md").split("\n");
		expect(briefing.filter((line) => line === BULLET[0])).toHaveLength(1);
	});
});

describe("addEval: a briefing without the anchor", () => {
	test("a briefing without the anchor: the bullet absent, the files written", () => {
		const dir = project();
		const briefing = read(dir, "CLAUDE.md").replace(
			"<!-- psytogen:runtime -->\n",
			"",
		);
		writeFileSync(join(dir, "CLAUDE.md"), briefing);
		const result = addEval(dir, fulfil);
		expect(result.insertions).toEqual(insertion("absent", "inserted"));
		expect(result.written).toEqual([EVAL, EVALS].sort());
		expect(read(dir, "CLAUDE.md")).toBe(briefing);
	});
});

describe("addEval: the declaration", () => {
	test("a second eval in the module: its declaration after the first, at the anchor; the skeleton skipped", () => {
		const dir = project();
		addEval(dir, fulfil);
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
		const result = addEval(dir, { module: "Order", flow: "ship" });
		expect(result.skipped).toContain(EVALS);
		const text = read(dir, EVALS);
		expect(text.indexOf("export const fulfilEval")).toBeLessThan(
			text.indexOf("export const shipEval"),
		);
		expect(text).toContain('\tflow: "Order.ship",\n');
		expect(text.endsWith("});\n// psytogen:evals\n")).toBe(true);
	});

	test("an evals.ts without the anchor: refused, naming it, nothing written", () => {
		const dir = project();
		const held = "export const kept = 1;\n";
		writeFileSync(join(dir, ...EVALS.split("/")), held);
		const briefing = read(dir, "CLAUDE.md");
		expect(() => addEval(dir, fulfil)).toThrow(
			`add eval is refused, nothing written: ${EVALS} holds no single // psytogen:evals`,
		);
		expect(read(dir, EVALS)).toBe(held);
		expect(read(dir, "CLAUDE.md")).toBe(briefing);
		expect(existsSync(join(dir, ...EVAL.split("/")))).toBe(false);
	});

	test("an evals.ts declaring fulfilEval with no evals/fulfil/fulfil.eval.ts: another's, refused, nothing written", () => {
		const dir = project();
		writeFileSync(
			join(dir, ...EVALS.split("/")),
			'export const fulfilEval = defineEval({\n\tname: "other",\n});\n// psytogen:evals\n',
		);
		const before = tree(dir);
		expect(() => addEval(dir, fulfil)).toThrow(
			`the eval "fulfil" is refused: ${EVALS} already holds fulfilEval, and there is no ${EVAL}; add eval did not write it`,
		);
		expect(tree(dir)).toEqual(before);
	});

	test("with the eval's file there, a declaration naming another thing is refused naming both, nothing written", () => {
		const dir = project();
		addEval(dir, fulfil);
		writeFileSync(
			join(dir, ...EVALS.split("/")),
			read(dir, EVALS).replace('\tname: "fulfil",\n', '\tname: "other",\n'),
		);
		const before = tree(dir);
		expect(() => addEval(dir, fulfil)).toThrow(
			`the eval "fulfil" is refused: ${EVALS} declares fulfilEval with the name "other", not "fulfil"`,
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration the engineer reformatted (one line, a comment above it) is the eval's: the same eval again writes nothing", () => {
		const dir = project();
		addEval(dir, fulfil);
		const text = read(dir, EVALS);
		const edited = text.replace(
			'export const fulfilEval = defineEval({\n\tname: "fulfil",\n\tmodule: "Order",\n\tflow: "Order.fulfil",\n});',
			'// mine\nexport const fulfilEval = defineEval({ name: "fulfil", module: "Order", flow: "Order.fulfil" });',
		);
		expect(edited).not.toBe(text);
		writeFileSync(join(dir, ...EVALS.split("/")), edited);
		const before = tree(dir);
		const again = addEval(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("an evals.ts declaring fulfilEval in the older form, its points, changes and pass stated: refused, nothing written", () => {
		const dir = project();
		addEval(dir, fulfil);
		writeFileSync(
			join(dir, ...EVALS.split("/")),
			[
				'import { defineEval } from "@psytogen/mapper/declare";',
				"",
				"export const fulfilEval = defineEval({",
				'\tname: "fulfil",',
				'\tmodule: "Order",',
				'\tflow: "Order.fulfil",',
				'\tpoints: [{ name: "after-start" }, { name: "until-pause", until: "pause" }],',
				'\tchanges: ["none", "pause-2ms"],',
				"\tpass: { differing: 0 },",
				"});",
				"// psytogen:evals",
				"",
			].join("\n"),
		);
		const before = tree(dir);
		expect(() => addEval(dir, fulfil)).toThrow(
			`the eval "fulfil" is refused: ${EVALS} declares fulfilEval stating points, changes, pass, which the map reads from the code and no declaration states: remove those lines from the declaration by hand`,
		);
		expect(tree(dir)).toEqual(before);
	});

	test("the longest names (a module of 16, a flow of 26) print every line within 80 columns, a tab two", () => {
		const lines = evalDeclaration(
			"Abcdefghijklmnop",
			"abcdefghijklmnopqrstuvwxyz",
		);
		const widths = lines.map((line) => line.replace(/\t/g, "  ").length);
		expect(Math.max(...widths)).toBeLessThanOrEqual(80);
	});
});

describe("addEval: refused before anything is written", () => {
	const refused: [
		string,
		() => string,
		{ module: string; flow: string },
		string,
	][] = [
		[
			"a refused module name",
			project,
			{ module: "order", flow: "fulfil" },
			'the module name "order" must start with an upper-case letter',
		],
		[
			"a refused flow name",
			project,
			{ module: "Order", flow: "Fulfil" },
			'the flow name "Fulfil" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"no backend/psytogen.ts",
			() => {
				const dir = project();
				rmSync(join(dir, "backend", "psytogen.ts"));
				return dir;
			},
			fulfil,
			"add eval needs backend/psytogen.ts under the root, as psytogen new writes it",
		],
		[
			"the module absent",
			project,
			{ module: "Invoice", flow: "fulfil" },
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
		[
			"the flow absent, by its file",
			project,
			{ module: "Order", flow: "ship" },
			'the flow "ship" is not in module Order: no backend/src/modules/Order/flows/ship.ts (add it with psytogen add flow Order.ship)',
		],
		[
			"the flow declared in flows.ts but its file gone",
			() => {
				const dir = project();
				rmSync(join(dir, "backend/src/modules/Order/flows/fulfil.ts"));
				return dir;
			},
			fulfil,
			'the flow "fulfil" is not in module Order: no backend/src/modules/Order/flows/fulfil.ts (add it with psytogen add flow Order.fulfil)',
		],
	];
	for (const [name, make, options, says] of refused) {
		test(name, () => {
			const dir = make();
			const before = tree(dir);
			expect(() => addEval(dir, options)).toThrow(says);
			expect(tree(dir)).toEqual(before);
			expect(existsSync(join(dir, "backend/src/modules/Order/evals"))).toBe(
				false,
			);
		});
	}
});

describe("addEval: the names where the project's formatter runs", () => {
	test("formatted: the eval of a flow of 40 characters in a module of 25 is written; where no formatter runs, refused naming the install, nothing written", () => {
		const dir = project();
		const module = "AVeryLongModuleNameIndeed";
		const flow = `f${"x".repeat(39)}`;
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		addFlow(dir, {
			module,
			name: flow,
			flow: "link:/f",
			runtime: "link:/r",
			formatted: true,
		});
		const before = tree(dir);
		expect(() => addEval(dir, { module, flow })).toThrow(
			new Error(
				`the module name "${module}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
			),
		);
		expect(() => addEval(dir, { module: "Order", flow })).toThrow(
			new Error(
				`the flow name "${flow}" is longer than 26 characters: its follow procedure "${flow}Follow" would pass the surface name's 32; run pnpm install first and the name is taken`,
			),
		);
		expect(tree(dir)).toEqual(before);
		const result = addEval(dir, { module, flow, formatted: true });
		expect(result.written).toContain(
			`backend/src/modules/${module}/evals/${flow}/${flow}.eval.ts`,
		);
	});
});

describe("an eval of a flow the template does not fit says what is left to state", () => {
	const FLOW = "backend/src/modules/Order/flows/fulfil.ts";
	const INPUT_LINE = `by hand: ${EVAL} states no input for its recorded run: the Input of ${FLOW} requires title and customer beside id, which add eval does not fill; write the input in place of input() there; pnpm evals fails, saying so, until then`;
	const PERSON_LINE = `by hand: ${EVAL} answers no person: ${FLOW} lists the wait approve, which a person answers; send its signal in the file's record and give scriptedPerson its answer; pnpm evals stops at the first such wait its run reaches until then`;
	const NO_PERSON = "The flow waits for no person";
	const AS_WRITTEN = "The person answers nothing as written";
	const TO_STATE = [
		"/**",
		" * The input the recorded run starts the flow with, to be stated: the flow's",
		" * `Input` asks more than an id, and `psytogen add eval` fills none of it.",
		" * Write it where `record` calls this function, and delete the function.",
		" */",
		"const input = (): never => {",
		"\tthrow new Error(",
		'\t\t"fulfil.eval.ts states no input: write the one its recorded run starts Order.fulfil with, in place of input()",',
		"\t);",
		"};",
		"",
		"",
	].join("\n");
	const fixture = () => read(FIXTURE, EVAL);

	const edit = (dir: string, from: string, to: string) => {
		const text = read(dir, FLOW);
		expect(text, from).toContain(from);
		writeFileSync(join(dir, ...FLOW.split("/")), text.replace(from, to));
	};
	const widened = (dir: string) =>
		edit(
			dir,
			"Schema.Struct({ id: Schema.String })",
			"Schema.Struct({ id: Schema.String, title: Schema.String, customer: Schema.String, note: Schema.optional(Schema.String) })",
		);
	const waiting = (dir: string, wait: string) =>
		edit(dir, "waits: { retry:", `waits: { ${wait}, retry:`);

	test("an Input that requires more than an id: the recorded run's input is left to be stated by a function typed never, and one line says so; the header is the template's, and with the function gone and the input put back the file is the fixture", () => {
		const dir = project();
		widened(dir);
		expect(addEval(dir, fulfil).byHand).toEqual([INPUT_LINE]);
		const text = read(dir, EVAL);
		expect(text).toContain(
			`${TO_STATE}/** The flow's own run on the memory store, its wait a millisecond; then its history. */\n`,
		);
		expect(text).toContain("\t\t\tinput: input(),\n");
		expect(text).not.toContain("input: { id: ENTITY }");
		expect(text).toContain(NO_PERSON);
		expect(
			text
				.replace(TO_STATE, "")
				.replace("input: input(),", "input: { id: ENTITY },"),
		).toBe(fixture());
	});

	test("a flow that lists a wait a person answers: one line names it, the header no longer says the flow waits for no person, the input is the template's; a wait answered by a flow is no person's, nor is retry", () => {
		const dir = project();
		waiting(dir, 'approve: { answer: "starter" }, report: { answer: "flow" }');
		expect(addEval(dir, fulfil).byHand).toEqual([PERSON_LINE]);
		const text = read(dir, EVAL);
		expect(text).not.toContain(NO_PERSON);
		expect(text).toContain(AS_WRITTEN);
		expect(text).toContain("\t\t\tinput: { id: ENTITY },\n");

		const reported = project();
		waiting(reported, 'report: { answer: "flow" }');
		expect(addEval(reported, fulfil).byHand).toEqual([]);
		expect(read(reported, EVAL)).toBe(fixture());
	});

	test("both: the input's line, then the person's, naming two waits; the same command again says neither", () => {
		const dir = project();
		widened(dir);
		waiting(
			dir,
			'approve: { answer: "starter" }, confirm: { answer: "anyone" }',
		);
		expect(addEval(dir, fulfil).byHand).toEqual([
			INPUT_LINE,
			PERSON_LINE.replace(
				"lists the wait approve, which a person answers; send its signal in the file's record and give scriptedPerson its answer",
				"lists the waits approve and confirm, which a person answers; send their signals in the file's record and give scriptedPerson their answers",
			),
		]);
		expect(addEval(dir, fulfil).byHand).toEqual([]);
	});

	test("what is not read for certain is not judged: an Input that spreads another's fields is given { id } and no line; waits given by a name, and a file that does not parse, the header that claims nothing of the flow, the template's input and no line", () => {
		const extended = project();
		edit(
			extended,
			"Schema.Struct({ id: Schema.String })",
			"Schema.Struct({ ...Base.fields, id: Schema.String })",
		);
		expect(addEval(extended, fulfil).byHand).toEqual([]);
		expect(read(extended, EVAL)).toBe(fixture());

		const named = project();
		const listed = /waits: \{ retry: \{ answer: "[^"]*" \} \}/.exec(
			read(named, FLOW),
		)?.[0];
		expect(listed).toBeDefined();
		edit(named, listed as string, "waits: WAITS");
		const broken = project();
		edit(broken, "export const Input =", "export const Input = {{");
		for (const dir of [named, broken]) {
			expect(addEval(dir, fulfil).byHand).toEqual([]);
			const text = read(dir, EVAL);
			expect(text).not.toContain(NO_PERSON);
			expect(text).toContain(AS_WRITTEN);
			expect(text).toContain("\t\t\tinput: { id: ENTITY },\n");
			expect(text).not.toContain("input()");
		}
	});

	test("a module whose Deps states no pause: the eval cuts after the start alone and runs the flow as recorded alone, naming no pause, so it typechecks against the module's testDeps; a Deps not read for certain, the template's", () => {
		const DEPS = "backend/src/modules/Order/deps.ts";
		const unpaused = (dir: string, to: string) => {
			const text = read(dir, DEPS);
			const from = "\treadonly pause: Duration.Input;\n";
			expect(text).toContain(from);
			writeFileSync(join(dir, ...DEPS.split("/")), text.replace(from, to));
		};
		const dir = project();
		unpaused(dir, "");
		expect(addEval(dir, fulfil).byHand).toEqual([]);
		const text = read(dir, EVAL);
		expect(text).not.toContain("pause");
		expect(text).toContain(
			'export const points = {\n\t"after-start": {},\n} satisfies EvalPoints;\n',
		);
		expect(text).toContain(
			"export const changes = {\n\tnone: () => definition(testDeps()),\n} satisfies EvalChanges<ReturnType<typeof definition>>;\n",
		);

		const unread = project();
		writeFileSync(
			join(unread, ...DEPS.split("/")),
			read(unread, DEPS).replace(
				"export interface Deps {",
				"export interface Deps {{",
			),
		);
		addEval(unread, fulfil);
		expect(read(unread, EVAL)).toBe(fixture());
	});

	describe("a reaction", () => {
		const NOTED = "backend/src/modules/Order/flows/noted.ts";
		const noted = { module: "Order", flow: "noted" };
		const reacting = () => {
			const dir = project();
			addFlow(dir, {
				module: "Order",
				name: "noted",
				flow: "link:/f",
				runtime: "link:/r",
				on: ["OrderCreated", "message_received"],
			});
			return dir;
		};

		test("the recorded run starts on a fact of the first kind it lists, appended to the store it runs on, cut after its start alone, with no line by hand, an Input its file declares beside it aside", () => {
			const dir = reacting();
			writeFileSync(
				join(dir, ...NOTED.split("/")),
				`${read(dir, NOTED)}\ninterface Input { readonly entityId: string }\n`,
			);
			expect(addEval(dir, noted).byHand).toEqual([]);
			const text = read(
				dir,
				"backend/src/modules/Order/evals/noted/noted.eval.ts",
			);
			expect(text).toContain('const KIND = "OrderCreated";\n');
			expect(text).toContain(
				"\t\tyield* store.append([{ entityId: ENTITY, facts: [{ type: KIND }] }]);\n",
			);
			expect(text).toContain(
				"\t\t\tinput: { entityId: ENTITY, seq: 1, kind: KIND },\n",
			);
			expect(text).not.toContain("pause");
		});

		test.each([
			["on given by a name", /on: \[.*\]/, "on: KINDS"],
			["a kind given by a name", '"message_received"', "MESSAGE"],
			[
				"its options given by a name",
				/\{\n\t\t\tversion[\s\S]*\]?,\n\t\t\}/,
				"OPTIONS",
			],
		])(
			"%s: refused, naming the form to write, nothing written",
			(_, from, to) => {
				const dir = reacting();
				const text = read(dir, NOTED);
				const edited = text.replace(from, to);
				expect(edited).not.toBe(text);
				writeFileSync(join(dir, ...NOTED.split("/")), edited);
				const before = tree(dir);
				expect(() => addEval(dir, noted)).toThrow(
					`the eval "noted" is refused: ${NOTED} is a reaction whose kinds are not read; list them in the options of its one call of flow, on: ["<kind>", …]`,
				);
				expect(tree(dir)).toEqual(before);
			},
		);
	});

	test("an Input that states no id: the input's line says so", () => {
		const dir = project();
		edit(
			dir,
			"Schema.Struct({ id: Schema.String })",
			"Schema.Struct({ ticket: Schema.String })",
		);
		expect(addEval(dir, fulfil).byHand).toEqual([
			INPUT_LINE.replace(
				"requires title and customer beside id",
				"states no id",
			),
		]);
		expect(read(dir, EVAL)).toContain("\t\t\tinput: input(),\n");
	});
});
