import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { describeCaller } from "../check-output.js";
import { readService } from "./fastify-trpc.js";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0))
		rmSync(root, { recursive: true, force: true });
});

const SERVER = "backend/src";
const FORGED = `${SERVER}/wiring/server/forged.ts`;

const OFFERS = `${SERVER}/providers/offers/offers.ts`;

const GENERATED = `import type { Calling } from "@psytogen/flow";
export const callingOf = (
	source: "trpc" | "http" | "mcp" | "page",
	session: Session,
	address: Address,
): Calling => ({
	source,
	user:
		session === null
			? undefined
			: { id: session.user.id, role: session.user.role ?? null },
	address,
});
`;

function read(files: Record<string, string>): string[] {
	const root = mkdtempSync(join(tmpdir(), "psytogen-callers-"));
	roots.push(root);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return (readService(root).callers ?? []).map(
		(c) =>
			`${c.file.slice(SERVER.length + 1)}:${c.line}: ${describeCaller(c).split("; write")[0]}`,
	);
}

const WHO = '{ source: "command", user: { id: "x" } }';

test("a caller written whole is read wherever it is handed, over any lines: its source, and its user, agent and outside party as written; one naming none of them acts as nobody and is left out, and an object holding a key no caller holds, or a source that is none, is no caller", () => {
	expect(
		read({
			[FORGED]: `import { ran } from "../../providers/offers/offers.ts";
export const a = (id: string) => ran(mark, {}, { source: "http", user: { id }, address });
const b = {
	source: "agent",
	user: undefined,
	agent: {
		id: "a",
		acts: "itself",
	},
} as const;
export const c = f({ source: "command", user: undefined });
export const d = { source: "http", user: undefined, outside: party, address };
export const e = { source: "page", user: "x", clicked: true };
export const g = { source: "email", user: "x" };
`,
		}),
	).toEqual([
		"wiring/server/forged.ts:2: http as user { id }",
		'wiring/server/forged.ts:3: agent as agent { id: "a", acts: "itself" }',
		"wiring/server/forged.ts:12: http as outside party",
	]);
});

test("a caller in another form is one line, not read, at each place a caller is given or typed, and nowhere else", () => {
	expect(
		read({
			[FORGED]: `import { type Calling as Who, provideCaller, runService as run } from "@psytogen/flow";
export const a = (c: Who) => run(mark, {}, { ...c, user: { id: "x" } }, store);
export const b = provideCaller({ source: kind, user });
export const d: Who = { source: kind, user };
export const e = (): Who => ({ source: kind, user });
export function g(): Who {
	const inner = () => { return { source: kind, user }; };
	return admin ? { source: kind, user } : inner();
}
export const h = { source: kind, user } satisfies Who;
export const i = { source: kind, user };
export const j = (c: Who) => run(mark, { source: kind, user }, c, store);
`,
		}),
	).toEqual([
		'wiring/server/forged.ts:2: not read, { ...c, user: { id: "x" } }',
		...[3, 4, 5, 8, 10].map(
			(line) =>
				`wiring/server/forged.ts:${line}: not read, { source: kind, user }`,
		),
	]);
});

test("a test, a module's evals and the caller callingOf makes of its session as a project is generated with it are left out; another caller in that provider, a service's and one in a file of another script form are read", () => {
	const line = `export const who = ${WHO};\n`;
	expect(
		read({
			[`${SERVER}/modules/Order/mark.test.ts`]: line,
			[`${SERVER}/modules/Order/evals/mark/mark.eval.ts`]: line,
			[`${SERVER}/modules/Order/services/mark.ts`]: line,
			[`${SERVER}/wiring/server/job.mjs`]: line,
			"backend/test/callers.ts": line,
			[OFFERS]: `${GENERATED}export const other = ${WHO};\n`,
		}),
	).toEqual([
		'modules/Order/services/mark.ts:1: command as user { id: "x" }',
		`providers/offers/offers.ts:${GENERATED.split("\n").length}: command as user { id: "x" }`,
		'wiring/server/job.mjs:1: command as user { id: "x" }',
	]);
});

test("a callingOf naming its person any way but the session's own is a line: a role or an id of its own, a session given a default or made up in its body, a caller written whole beside the session's", () => {
	const lines = ([from, to]: readonly [string, string]) => {
		expect(GENERATED).toContain(from);
		return read({ [OFFERS]: GENERATED.replace(from, to) }).length;
	};
	const user = "session.user.id, role: session.user.role ?? null";
	const body = GENERATED.slice(GENERATED.indexOf("=> "));
	expect(
		(
			[
				[user, 'session.user.id, role: "admin"'],
				[user, "ANYONE, role: ADMIN"],
				["session: Session", "session: Session = FORGED"],
				[body, `=> { session = FORGED; return ${body.slice(3)} };\n`],
				["=> ({", `=> admin ? ${WHO} : ({`],
			] as const
		).map(lines),
	).toEqual([1, 1, 1, 1, 2]);
});
