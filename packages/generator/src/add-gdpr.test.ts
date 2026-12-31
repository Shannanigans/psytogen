import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { addClient } from "./add-client.js";
import { addEntity } from "./add-entity.js";
import { addFiles } from "./add-files.js";
import { addFlow } from "./add-flow.js";
import { addGdpr } from "./add-gdpr.js";
import { addModule } from "./add-module.js";
import { addPage } from "./add-page.js";
import { addPolicies, POLICIES_FILE } from "./add-policies.js";
import { addTable } from "./add-table.js";
import { filesUnder, WITH_AUTH } from "./fixtures.support.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const SPECS = { flow: "link:/f", runtime: "link:/r" };

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const read = (dir: string, path: string) =>
	readFileSync(join(dir, path), "utf8");

const tree = (dir: string) =>
	Object.fromEntries(filesUnder(dir).map((path) => [path, read(dir, path)]));

function project(auth = true): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-gdpr-"));
	made.push(dir);
	newProject(dir, { ...WITH_AUTH, auth });
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	return dir;
}

for (const stated of [false, true]) {
	test(`add gdpr, the policies ${stated ? "there" : "absent"}, writes the acceptance${stated ? "" : " and the policies"}, says what to do next and, run again, writes nothing`, () => {
		const dir = project();
		if (stated) addPolicies(dir);
		const first = addGdpr(dir, SPECS);
		expect(first.insertions.map((i) => i.outcome)).not.toContain("absent");
		expect(first.written.includes(POLICIES_FILE)).toBe(!stated);
		expect(first.byHand.at(-2)).toContain("acceptance.owed");
		expect(first.byHand.at(-1)).toContain("out of reach");
		expect(read(dir, "backend/prisma/schema.prisma")).toContain(
			"model AcceptanceAnswers {",
		);
		const router = read(dir, "backend/src/modules/Acceptance/router.ts");
		for (const name of ["accept", "withdraw", "owed", "acceptancesList"]) {
			expect(router).toContain(`${name}: protectedProcedure`);
		}
		const erasure = read(dir, "backend/src/modules/Erasure/router.ts");
		for (const name of ["ask", "asked", "cancel", "requestsList"])
			expect(erasure).toContain(`${name}: protectedProcedure`);
		expect(erasure).not.toContain("walkStart");
		const registered = read(dir, "backend/src/modules/Erasure/registration.ts");
		expect(registered).toContain("erasureWalk(deps),");
		expect(registered).toContain('standing: ["Erasure.walk"],');
		const named = (module: string) =>
			read(dir, `backend/src/modules/${module}/registration.ts`);
		expect(registered).toContain("ungated: [ask, asked, cancel, exported],");
		expect(registered).not.toContain("gate,");
		expect(named("Acceptance")).toContain("ungated: [accept, owed, withdraw],");
		expect(named("Acceptance")).toContain("\tgate,\n");
		expect(named("Auth")).toContain("ungated: [me],");
		expect(named("Policies")).toContain("ungated: [read],");
		const before = tree(dir);
		const again = addGdpr(dir, SPECS);
		expect(again.written).toEqual([]);
		expect(again.byHand).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});
}

test("add gdpr refuses, nothing written, a project with no sign-in, one whose schema holds its table and an Acceptance module it did not write", () => {
	const refused = (dir: string, why: RegExp) => {
		const before = tree(dir);
		expect(() => addGdpr(dir, SPECS)).toThrow(why);
		expect(tree(dir)).toEqual(before);
	};
	refused(project(false), /no sign-in .* without --no-auth/);
	const mapped = project();
	addTable(mapped, { module: "Order", name: "acceptanceAnswers" });
	refused(mapped, /already holds .* acceptance_answers/);
	const theirs = project();
	addModule(theirs, { name: "Acceptance" });
	refused(theirs, /this command did not write it/);
});

test("add gdpr gives a project holding the acceptance alone what it lacks", () => {
	const dir = project();
	addGdpr(dir, SPECS);
	const paths = () =>
		Object.keys(tree(dir))
			.map((path) => path.replace(/\/\d{14}_/, "/"))
			.sort();
	const whole = paths();
	for (const path of Object.keys(tree(dir))) {
		if (/erasure/i.test(path)) rmSync(join(dir, path));
	}
	for (const [path, text] of Object.entries(tree(dir))) {
		if (path.endsWith(".md") || !/erasure/i.test(text)) continue;
		writeFileSync(
			join(dir, path),
			text
				.replace(/model ErasureRequest \{[^}]*\}\n\n?/, "")
				.replace(/^.*erasure.*\n/gim, ""),
		);
	}
	const again = addGdpr(dir, SPECS);
	expect(paths()).toEqual(whole);
	expect(again.written.filter((path) => !/erasure/i.test(path))).toEqual([]);
	const schema = read(dir, "backend/prisma/schema.prisma");
	expect(schema.match(/^model ErasureRequest /gm)).toHaveLength(1);
	expect(schema.match(/^model Acceptances /gm)).toHaveLength(1);
	expect(addGdpr(dir, SPECS).written).toEqual([]);
});

test("add gdpr gives a project whose registrations name no gate the gate and each module's open services, and the same files", () => {
	const dir = project();
	addGdpr(dir, SPECS);
	const whole = tree(dir);
	rmSync(join(dir, "backend/src/modules/Acceptance/gate.ts"));
	for (const module of ["Acceptance", "Erasure", "Auth", "Policies"]) {
		const path = `backend/src/modules/${module}/registration.ts`;
		writeFileSync(
			join(dir, path),
			read(dir, path)
				.replace(/^\t(ungated: .*|gate,)\n/gm, "")
				.replace(/^import .* from "\.\/(gate|services\/.*)\.ts";\n/gm, ""),
		);
	}
	addGdpr(dir, SPECS);
	expect(tree(dir)).toEqual(whole);
});

test("what is erased and handed over is listed whether the table or the files came before add gdpr or after it, once however often each is run, and a project without the command holds none of it", () => {
	const dir = project();
	const list = "backend/src/modules/Erasure/holdings.ts";
	const eraser = (name: string) =>
		`backend/src/modules/Order/${name}Erasure.ts`;
	addFlow(dir, {
		module: "Order",
		name: "triage",
		flow: "link:/f",
		runtime: "link:/r",
	});
	addTable(dir, { module: "Order", name: "note" });
	expect(tree(dir)).not.toHaveProperty([eraser("note")]);
	expect(
		Object.entries(tree(dir)).filter(
			([path, text]) =>
				path.endsWith("/gate.ts") ||
				(path.endsWith("/registration.ts") && /gate/.test(text)),
		),
	).toEqual([]);
	addGdpr(dir, SPECS);
	addTable(dir, { module: "Order", name: "memo" });
	addTable(dir, { module: "Order", name: "request" });
	addFiles(dir);
	const held = read(dir, list);
	expect(held).toContain("\trequest: {\n\t\terase: settleRequest,");
	expect(held).toContain(
		"\trequest_rows: { erase: eraseRequestRows, read: exportRequestRows },",
	);
	expect(held).toContain("note: { erase: eraseNote, read: exportNote },");
	expect(held).toContain("memo: { erase: eraseMemo, read: exportMemo },");
	expect(held).toContain("files: { erase: eraseFiles, read: exportFiles },");
	expect(read(dir, eraser("memo"))).toMatch(
		/DELETE FROM "memo"\s+WHERE "by" = ANY/,
	);
	addGdpr(dir, SPECS);
	addTable(dir, { module: "Order", name: "memo" });
	addFiles(dir);
	expect(read(dir, list)).toBe(held);
});

test("a table's eraser is written by the columns the map reads as naming a person, however the mark is wrapped, on the table its model maps; one whose person is inside a column, or whose marks are in no form, gets none and a line", () => {
	const dir = project();
	addTable(dir, { module: "Order", name: "note" });
	const table = "backend/src/modules/Order/tables/note.ts";
	const eraser = "backend/src/modules/Order/noteErasure.ts";
	const schema = "backend/prisma/schema.prisma";
	const written = read(dir, table);
	const put = (path: string, was: string, now: string) => {
		expect(read(dir, path)).toContain(was);
		writeFileSync(join(dir, path), read(dir, path).replace(was, now));
	};
	const BY = "by: Schema.NullOr(person(Schema.String)),";
	const byHand = (now: string) => {
		writeFileSync(join(dir, table), written);
		put(table, BY, now);
		const said = addGdpr(dir, SPECS).byHand.filter((l) => l.includes(table));
		expect(tree(dir)).not.toHaveProperty([eraser]);
		expect(read(dir, "backend/src/modules/Erasure/holdings.ts")).not.toContain(
			"note",
		);
		return said;
	};
	expect(byHand("told: Schema.Struct({ to: person(Schema.String) }),")).toEqual(
		[expect.stringContaining("told.to is not a column of its own")],
	);
	expect(byHand(`${BY}\n\tto: person(Schema.String),`)).toEqual([
		expect.stringContaining("a mark in that file is not in the form"),
	]);
	expect(
		byHand("by: Schema.NullOr(Schema.String), // person(Schema.String)"),
	).toEqual([]);
	writeFileSync(join(dir, table), written);
	put(
		table,
		BY,
		"writer: Schema.NullOr(\n\t\tperson(\n\t\t\tSchema.String,\n\t\t),\n\t),",
	);
	put(schema, '@@map("note")', '@@map("order_note")');
	expect(addGdpr(dir, SPECS).byHand.join("\n")).not.toContain(table);
	expect(read(dir, eraser)).toMatch(
		/DELETE FROM "order_note"\s+WHERE "writer" = ANY/,
	);
	expect(read(dir, "backend/src/modules/Erasure/holdings.ts")).toContain(
		"order_note: { erase: eraseNote, read: exportNote },",
	);
});

for (const form of ["spa", "ssr"] as const) {
	test(`whoever owes terms is asked for them in a ${form} client, the same files and lines whichever of add gdpr, add client and add page came first`, () => {
		const client = { client: "web", form, base: "/" };
		const page = {
			name: "terms",
			path: "/terms",
			policy: "terms",
			...(form === "ssr" ? { render: "server" } : {}),
		};
		const last = project();
		addClient(last, client);
		addPolicies(last);
		addPage(last, page);
		addGdpr(last, SPECS);
		const first = project();
		addGdpr(first, SPECS);
		addClient(first, client);
		addPage(first, page);
		const shown = (dir: string) =>
			Object.fromEntries(
				Object.entries(tree(dir)).filter(([path]) =>
					/^(clients|backend\/src\/(paths|providers\/pages))\//.test(path),
				),
			);
		expect(shown(first)).toEqual(shown(last));
		expect(read(last, "clients/web/src/policy-pages.ts")).toContain(
			"\tterms: urls.terms(),\n",
		);
		expect(read(last, "clients/web/src/trpc.ts")).toContain("\t\ttermsLink,");
		expect(read(last, "clients/web/src/auth.ts")).toContain(
			"\t\tonSuccess: askAnew,\n",
		);
		const home = "clients/web/src/pages/HomePage.tsx";
		expect(read(last, home)).toContain("<a href={urls.myData()}>My data</a>");
		const bare = project();
		addClient(bare, client);
		writeFileSync(join(bare, home), "export default () => null;\n");
		expect(addGdpr(bare, SPECS).byHand.join("\n")).toContain("urls.myData()");
		expect(read(bare, home)).toBe("export default () => null;\n");
		const signIns = "clients/web/src/auth.ts";
		writeFileSync(
			join(last, signIns),
			read(last, signIns).replace(
				"onSuccess: askAnew,",
				"onSuccess: (answer) => askAnew(answer),",
			),
		);
		const before = tree(last);
		expect(addGdpr(last, SPECS).written).toEqual([]);
		addClient(last, client);
		expect(tree(last)).toEqual(before);
	});
}

test("a client's own page at the path of one add gdpr writes refuses it, nothing written", () => {
	for (const path of ["/accept", "/my-data"]) {
		const dir = project();
		addClient(dir, { client: "web", form: "spa", base: "/" });
		addPage(dir, { name: "own", path });
		const before = tree(dir);
		expect(() => addGdpr(dir, SPECS)).toThrow(`at ${path}`);
		expect(tree(dir)).toEqual(before);
	}
});
