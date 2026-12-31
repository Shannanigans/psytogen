import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { fullProject, WITH_AUTH } from "./fixtures.support.js";
import {
	addBackup,
	addClient,
	addDeploy,
	addFiles,
	type NewProjectOptions,
	newProject,
} from "./index.js";
import { databasePort } from "./new-project.js";
import { leadOf } from "./write.js";

vi.setConfig({ testTimeout: 30_000 });

const TOPICS = join(import.meta.dirname, "../../cli/reference/topics");

const NEW_WORDS = 1400;

const FULL_WORDS = 2000;

const RUNTIME_LINE = 200;
const FILE_LINE = 500;

const ANCHOR = "<!-- psytogen:runtime -->";

const POINTING = [
	"- The database:",
	"- The schema:",
	"- Auth:",
	"- Modules and tables:",
	"- The server's security:",
	"- Policies:",
	"- The client `web`:",
	"- MCP:",
	"- Flows:",
	"- Read models:",
	"- Evals:",
	"- Commands:",
	"- Agents:",
	"- Agent types:",
	"- Retrieval:",
	"- SEO:",
];

const DETAIL = /^ {2}Detail: `pnpm psytogen (project(?:-[a-z-]+)?) --help`\.$/;

type Form = "spa" | "ssr";

const NEW_PROJECTS: readonly (readonly [
	string,
	NewProjectOptions,
	Form | undefined,
])[] = [
	["new, with auth", WITH_AUTH, undefined],
	["new --no-auth", { ...WITH_AUTH, auth: false }, undefined],
	["new --client spa", WITH_AUTH, "spa"],
	["new --client ssr", WITH_AUTH, "ssr"],
	["new --no-auth --client spa", { ...WITH_AUTH, auth: false }, "spa"],
	["new --no-auth --client ssr", { ...WITH_AUTH, auth: false }, "ssr"],
];

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function fresh(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-briefing-"));
	made.push(dir);
	return dir;
}

function projectOf(options: NewProjectOptions, form?: Form): string {
	const dir = fresh();
	newProject(dir, options);
	if (form !== undefined) addClient(dir, { client: "web", form, base: "/" });
	return dir;
}

const briefingAt = (dir: string): string =>
	readFileSync(join(dir, "CLAUDE.md"), "utf8");

const briefingOf = (options: NewProjectOptions, form?: Form): string =>
	briefingAt(projectOf(options, form));

const wordsOf = (text: string): number =>
	text.split(/\s+/).filter((word) => word !== "").length;

function runtimeOf(briefing: string): string[] {
	const lines = briefing.split("\n");
	const from = lines.indexOf("## Runtime");
	const to = lines.indexOf(ANCHOR);
	expect(from).toBeGreaterThanOrEqual(0);
	expect(to).toBeGreaterThan(from);
	return lines.slice(from + 1, to);
}

function bulletsOf(briefing: string): string[][] {
	const bullets: string[][] = [];
	for (const line of runtimeOf(briefing)) {
		if (line.startsWith("- ")) bullets.push([line]);
		else if (line.trim() !== "") bullets.at(-1)?.push(line);
	}
	return bullets;
}

function holdsTheLineRules(briefing: string): void {
	for (const line of runtimeOf(briefing)) {
		expect([...line].length, line).toBeLessThanOrEqual(RUNTIME_LINE);
	}
	for (const line of briefing.split("\n")) {
		expect([...line].length, line.slice(0, 60)).toBeLessThanOrEqual(FILE_LINE);
		expect(line).not.toContain("{{");
	}
	const bullets = bulletsOf(briefing);
	const leads = bullets.flatMap((bullet) => {
		const lead = leadOf(bullet[0] as string);
		return lead === undefined ? [] : [lead];
	});
	const SCRIPTS = "- `pnpm test:";
	expect(
		bullets
			.filter((bullet) => leadOf(bullet[0] as string) === SCRIPTS)
			.map((bullet) => (bullet[0] as string).split(" — ")[0]),
	).toEqual(["- `pnpm test:unit`", "- `pnpm test:integrated`"]);
	const others = leads.filter((lead) => lead !== SCRIPTS);
	expect(others).toEqual([...new Set(others)]);
	for (const bullet of bullets) {
		const lead = leadOf(bullet[0] as string);
		if (lead === undefined || !POINTING.includes(lead)) continue;
		const detail = DETAIL.exec(bullet.at(-1) as string);
		expect(detail, `${lead} ends with its Detail: line`).not.toBeNull();
		const topic = detail?.[1] as string;
		expect(existsSync(join(TOPICS, `${topic}.md`)), topic).toBe(true);
	}
}

describe("the briefing new writes is short", () => {
	for (const [name, options, form] of NEW_PROJECTS) {
		test(`${name}: at most ${NEW_WORDS} words, no Runtime line over ${RUNTIME_LINE} characters and none of the file over ${FILE_LINE}, each lead once, each part's bullet ending with its Detail: line naming a topic of the reference, no {{`, () => {
			const briefing = briefingOf(options, form);
			expect(wordsOf(briefing)).toBeLessThanOrEqual(NEW_WORDS);
			holdsTheLineRules(briefing);
			const leads = bulletsOf(briefing).map((bullet) =>
				leadOf(bullet[0] as string),
			);
			expect(leads).toContain("- The reference:");
			expect(leads).toContain("- The database:");
			expect(leads.includes("- Auth:")).toBe(options.auth !== false);
			expect(leads.includes("- The client `web`:")).toBe(form !== undefined);
		});

		test(`${name}: no line holds a port number, the compose database's or another; the Gates map row holds access unread and writes from unmanaged code`, () => {
			const briefing = briefingOf(options, form);
			expect(briefing).not.toContain(String(databasePort(options.name)));
			for (const line of briefing.split("\n")) {
				expect(line).not.toMatch(/\d{3,}/);
			}
			const row = briefing
				.split("\n")
				.find((line) => line.startsWith("| map |"));
			expect(row).toContain("`access unread: 0`");
			expect(row).toContain("`writes from unmanaged code: 0`");
		});
	}
});

describe("the briefing after every add is short", () => {
	for (const form of ["ssr", "spa"] as const) {
		test(`with auth, ${form}, every add${form === "spa" ? " but seo" : ""}: at most ${FULL_WORDS} words, no Runtime line over ${RUNTIME_LINE} characters and none of the file over ${FILE_LINE}, each lead once, each part's bullet ending with its Detail: line naming a topic of the reference, no {{`, () => {
			const dir = fullProject(fresh(), form);
			addFiles(dir);
			addBackup(dir, { flow: "link:/f", runtime: "link:/r" });
			addDeploy(dir, { target: "railway" });
			const briefing = briefingAt(dir);
			expect(wordsOf(briefing)).toBeLessThanOrEqual(FULL_WORDS);
			holdsTheLineRules(briefing);
			const leads = bulletsOf(briefing).map((bullet) =>
				leadOf(bullet[0] as string),
			);
			for (const lead of [
				"- The client `web`:",
				"- MCP:",
				"- Flows:",
				"- Read models:",
				"- Evals:",
				"- Commands:",
				"- Agents:",
				"- Agent types:",
				"- Retrieval:",
				"- Policies:",
			]) {
				expect(leads, lead).toContain(lead);
			}
			expect(leads.includes("- SEO:")).toBe(form === "ssr");
			expect(leads.includes("- The client `admin`:")).toBe(form === "ssr");
			expect(briefing.split("`waitFor(name, { fresh: true })`")).toHaveLength(
				2,
			);
		});
	}
});
