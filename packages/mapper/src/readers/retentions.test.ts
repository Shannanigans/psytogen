import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { readService } from "./fastify-trpc.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0))
		rmSync(each, { recursive: true, force: true });
});

const ERASURE = "backend/src/modules/Erasure";
const FILE = `${ERASURE}/retentions.ts`;
const IMPORT = 'import { retention } from "@psytogen/runtime";\n';

function read(text: string, more: Record<string, string> = {}) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-retentions-"));
	roots.push(root);
	const files = {
		"backend/src/wiring/server/app.ts": "export function buildApp() {}",
		"backend/src/modules/Files/gateways/drop.ts":
			'import { gateway } from "@psytogen/flow";\nexport const REACHES = "a store";\nexport const drop = gateway((id: string) => fetch(id));',
		"backend/src/modules/Order/repository.ts":
			'import { repository } from "@psytogen/flow";\nexport const look = repository((id: string) => id);',
		[`${ERASURE}/holdings.ts`]:
			'import { drop } from "../Files/gateways/drop.ts";\nimport { look } from "../Order/repository.ts";\nexport const holdings = { notes: { erase: look, read: look }, files: { erase: drop, read: look }, accounts: { erase: look, read: look, stays: "it stays" } } satisfies object;',
		[FILE]: text,
		...more,
	};
	for (const [path, written] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), written);
	}
	const { retentions, unresolved } = readService(root);
	return {
		retentions,
		lines: unresolved.filter((u) => u.form === "retention"),
	};
}

test("each period in the one form is read, beside the entries it may name, each with why it stays and the gateway erasing it", () => {
	expect(
		read(
			`${IMPORT}export const files = retention({ kind: "files", after: "365 days" });\nexport const chats = retention({ after: "1 days", kind: "Order.chat" });`,
		),
	).toEqual({
		retentions: {
			file: FILE,
			periods: [
				{ kind: "files", days: 365 },
				{ kind: "Order.chat", days: 1 },
			],
			whole: true,
			entries: [
				{ name: "notes" },
				{
					name: "files",
					gateway: {
						name: "drop",
						file: "backend/src/modules/Files/gateways/drop.ts",
					},
				},
				{ name: "accounts", stays: "it stays" },
			],
		},
		lines: [],
	});
	expect(read("/** None. */\nexport {};")).toMatchObject({
		retentions: { periods: [], whole: true },
		lines: [],
	});
});

test("a period outside the form is one line and is not read: computed, not exported, of another module, another word for a day, a field too many, exported from elsewhere", () => {
	for (const statement of [
		'export const files = retention({ kind: "fi" + "les", after: "30 days" });',
		'const files = retention({ kind: "files", after: "30 days" });',
		'export const files = made({ kind: "files", after: "30 days" });',
		'export const files = { kind: "files", days: 30 };',
		'export const files = retention({ kind: "files", after: "0 days" });',
		'export const files = retention({ kind: "files", after: "1 month" });',
		'export const files = retention({ kind: "files", after: "30 days", of: 1 });',
		"export const files = retention({ ...stated });",
		'export { files } from "./more.ts";',
		'export * from "./more.ts";',
		'export default retention({ kind: "files", after: "30 days" });',
	]) {
		const { retentions, lines } = read(`${IMPORT}${statement}`);
		expect(lines, statement).toEqual([
			{
				file: FILE,
				form: "retention",
				text: `retention: ${statement.slice(0, -1)}`,
			},
		]);
		expect(retentions, statement).toMatchObject({ periods: [], whole: false });
	}
});

test("a period stated in another file is one line there, called by its name or the package's; one in a test is none", () => {
	const other = `${ERASURE}/more.ts`;
	const call = 'retention({ kind: "files", after: "30 days" })';
	for (const [text, said] of [
		[`${IMPORT}export const files = ${call};`, call],
		[
			`import * as run from "@psytogen/runtime";\nexport const files = run.${call};`,
			`run.${call}`,
		],
	] as const)
		expect(read("export {};", { [other]: text }).lines, text).toEqual([
			{ file: other, form: "retention", text: `retention: ${said}` },
		]);
	expect(
		read("export {};", {
			[`${ERASURE}/keeping.test.ts`]: `${IMPORT}export const files = ${call};`,
		}).lines,
	).toEqual([]);
});
