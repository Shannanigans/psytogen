import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addBackup } from "./add-backup.js";
import { addEntity } from "./add-entity.js";
import { addFiles } from "./add-files.js";
import { addFlow } from "./add-flow.js";
import { addGdpr } from "./add-gdpr.js";
import { addModule } from "./add-module.js";
import { WITH_AUTH } from "./fixtures.support.js";
import { newProject } from "./new-project.js";

const LINKED = { flow: "link:/f", runtime: "link:/r" };

let dir: string;
const made = () => {
	dir = mkdtempSync(join(tmpdir(), "add-backup-"));
	newProject(dir, WITH_AUTH);
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	addFlow(dir, { module: "Order", name: "fulfil", startOnly: true, ...LINKED });
};
beforeEach(made);
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = (path: string) => readFileSync(join(dir, path), "utf8");

test("a project that keeps no files is refused, nothing written", () => {
	expect(() => addBackup(dir, LINKED)).toThrow(/run psytogen add files first$/);
	expect(() => read("backend/src/modules/Backup/module.ts")).toThrow();
});

test("the schedule stands, the server's health asks after the copies, the server asks whether the adapter is ready, each command is listed and the key is named; again, nothing is written", () => {
	addFiles(dir);
	addBackup(dir, LINKED);
	expect(read("backend/src/modules/Backup/registration.ts")).toContain(
		'standing: ["Backup.schedule"]',
	);
	expect(read("backend/src/modules/Backup/registration.ts")).toContain(
		'health: { "Backup.copies": copiesLate }',
	);
	expect(read("backend/src/wiring/server/index.ts")).toContain(
		"await requireBackup();",
	);
	const commands = read("backend/src/modules/Backup/commands/index.ts");
	for (const name of ["take", "list", "restore"]) {
		expect(commands).toContain(`./${name}.ts`);
	}
	expect(read(".env.example")).toContain("BACKUP_KEY=");
	const again = addBackup(dir, LINKED);
	expect(again.written).toEqual([]);
	expect(again.byHand).toEqual([]);
	expect(again.insertions.filter((i) => i.outcome === "inserted")).toEqual([]);
});

test("with GDPR support, whichever is added first, an erasure is noted before all else, the round forgets it, a restore erases again, and a command offers that; without it, none is", () => {
	addFiles(dir);
	addBackup(dir, LINKED);
	const module = "backend/src/modules/";
	expect(read(`${module}Backup/restored.ts`)).not.toContain("erasure");
	expect(() => read(`${module}Backup/gateways/remembered.ts`)).toThrow();
	const held = () => {
		expect(read(`${module}Erasure/holdings.ts`)).toMatch(
			/holdings = \{\n\tcopies: \{\n\t\terase: rememberErased,/,
		);
		expect(read(`${module}Backup/gateways/backup.ts`)).toContain(
			"yield* forgetNotes(copies, now);",
		);
		for (const move of ["ask", "cancel"]) {
			expect(read(`${module}Erasure/services/${move}.ts`)).toContain(
				"yield* rememberRequest(",
			);
		}
		expect(read(`${module}Erasure/services/keep.ts`)).toContain(
			"yield* noteWaiting();",
		);
		expect(read(`${module}Backup/restored.ts`)).toContain(
			'"erasure.eraseAgain":',
		);
		expect(read(`${module}Erasure/commands/index.ts`)).toContain(
			"./eraseAgain.ts",
		);
	};
	addGdpr(dir, LINKED);
	held();
	rmSync(dir, { recursive: true, force: true });
	made();
	addFiles(dir);
	addGdpr(dir, LINKED);
	addBackup(dir, LINKED);
	held();
	const again = addBackup(dir, LINKED);
	expect(again.written).toEqual([]);
	expect(again.insertions.filter((i) => i.outcome === "inserted")).toEqual([]);
});
