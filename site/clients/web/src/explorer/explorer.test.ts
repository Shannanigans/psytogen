import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { type Block, blocksOf, slugOf } from "./blocks.ts";
import {
	commandsOf,
	entriesOf,
	FILES,
	marksOf,
	openAbove,
	openFor,
	printedOf,
} from "./files.ts";
import { anchorOf, COMMANDS } from "./groups.ts";

const ROOT = new URL("../../../../", import.meta.url);

const reference = (from: string) =>
	Object.fromEntries(
		COMMANDS.map((command) => [
			command,
			readFileSync(new URL(`${from}/${anchorOf(command)}.md`, ROOT), "utf8"),
		]),
	);

const PRINTED = reference("clients/web/src/printed/reference");

test("each command's reference is the installed command line's own file, and every file of it is a command listed", () => {
	const installed = "node_modules/@psytogen/cli/reference/commands";
	expect(PRINTED).toEqual(reference(installed));
	expect(readdirSync(new URL(installed, ROOT)).toSorted()).toEqual(
		COMMANDS.map((command) => `${anchorOf(command)}.md`).toSorted(),
	);
});

const textOf = (block: Block): string => {
	switch (block.kind) {
		case "heading":
		case "code":
			return block.text;
		case "paragraph":
			return block.inlines.map(({ text }) => text).join("");
		case "list":
			return block.items
				.map((item) => item.map(({ text }) => text).join(""))
				.join(" ");
	}
};

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "");

test("no word of any reference is lost", () => {
	for (const command of COMMANDS) {
		const [title = "", ...rest] = (PRINTED[command] ?? "").split("\n");
		expect(title, command).toMatch(/^# /);
		const source = rest
			.join("\n")
			.replace(/^```\w*$/gm, "")
			.replace(/\]\((?:\.\.\/|#|[a-z-]+\.md)[^)\s]*\)/g, "]");
		expect(
			letters(
				blocksOf(PRINTED[command] ?? "")
					.map(textOf)
					.join(" "),
			),
			command,
		).toBe(letters(source));
	}
});

test("each link inside a reference names a heading of it, or a command listed", () => {
	for (const command of COMMANDS) {
		const blocks = blocksOf(PRINTED[command] ?? "");
		const places = [
			...COMMANDS.map(anchorOf),
			...blocks.flatMap((block) =>
				block.kind === "heading" ? [slugOf(block.text)] : [],
			),
		];
		for (const { to } of blocks.flatMap((block) =>
			(block.kind === "paragraph"
				? block.inlines
				: block.kind === "list"
					? block.items.flat()
					: []
			).filter((part) => part.kind === "link"),
		))
			if (to.startsWith("#")) expect(places, command).toContain(to.slice(1));
	}
});

test("every command that adds to a project, and new, shows the files it writes", () => {
	for (const command of COMMANDS.filter((each) => /^(new|add )/.test(each)))
		expect(printedOf(command).writes.length, command).toBeGreaterThan(0);
});

test("a file lights the commands that touch it, and a directory those of every file under it", () => {
	for (const command of COMMANDS)
		for (const file of [...marksOf(command).keys()].slice(0, 3)) {
			expect([...commandsOf(file).keys()]).toContain(command);
			expect([...commandsOf(file.split("/")[0] ?? "").keys()]).toContain(
				command,
			);
		}
	expect(FILES).toContain("backend/src/modules/Order/entities.ts");
});

test("opening what is above a file shows its row, whichever command's files were open", () => {
	const open = openFor("add gdpr");
	for (const file of FILES)
		expect(entriesOf(openAbove(file, open)).map(({ path }) => path)).toContain(
			file,
		);
});
