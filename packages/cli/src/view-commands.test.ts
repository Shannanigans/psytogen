import type { Manifest } from "@psytogen/mapper";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Child, ChildAsked, Ran } from "./child.js";
import { refoldData } from "./refold.js";
import type { Act } from "./view-acts.js";
import { type Acting, type Commands, commandsOf } from "./view-commands.js";
import { serveView, type ViewServer } from "./view-server.js";

const URL_GIVEN = "postgres://ada:not-a-real-secret@db.invalid:5432/shop";

const ran = (data: unknown, over: Partial<Ran> = {}): Ran => ({
	code: 0,
	out: `a word of the project's own\n${JSON.stringify(data, null, 2)}\nanother\n`,
	err: "",
	...over,
});

const migrated = (count: number, applied: boolean) => ({
	applied,
	flows: [
		{
			flow: "Order.fulfil",
			version: "2",
			migrated: Array.from({ length: count }, (_, n) => ({ id: `o${n}` })),
			refused: [],
			failed: [],
		},
	],
});

type Started = ChildAsked & { readonly end: (ran: Ran) => void };

let children: Started[];
let said: string[];
let view: ViewServer;
let commands: Commands;
let counted: (held: number) => void;

const started = (asked: ChildAsked): Child => {
	const { promise, resolve } = Promise.withResolvers<Ran>();
	children.push({ ...asked, end: resolve });
	return {
		ended: promise,
		stop: () => resolve({ code: null, out: "", err: "", cut: "stop" }),
	};
};

const answer = async (path: string, body?: object) => {
	const at = `http://127.0.0.1:${view.port}`;
	const got = await fetch(`${at}/api/shop/${path}`, {
		headers: {
			cookie: `psytogen-view-${view.port}=t`,
			...(body === undefined
				? {}
				: {
						"content-type": "application/json",
						origin: at,
						"sec-fetch-site": "same-origin",
					}),
		},
		...(body === undefined
			? {}
			: { method: "POST", body: JSON.stringify(body) }),
	});
	const text = await got.text();
	return [got.status, got.ok || body ? JSON.parse(text) : text] as const;
};

const acting = async () => (await answer("acting"))[1] as Acting;

const child = async (n: number): Promise<Started> => {
	await expect.poll(() => children.length).toBe(n);
	return children[n - 1] as Started;
};

const until = (state: Acting["state"]) =>
	expect.poll(async () => (await acting()).state).toBe(state);

beforeEach(async () => {
	children = [];
	said = [];
	commands = commandsOf({
		root: "/shop",
		manifest: () =>
			({
				service: { path: "backend" },
				modules: [
					{
						flows: [
							{ name: "Order.fulfil", version: "2", steps: [] },
							{
								name: "Support.helper",
								steps: [{ kind: "ask", name: "turn-*" }],
							},
						],
					},
				],
			}) as unknown as Manifest,
		url: URL_GIVEN,
		held: () =>
			new Promise((resolve) => {
				counted = resolve;
			}),
		said: (line) => said.push(line),
		told: () => {},
		start: started,
	});
	const end: Act = async () => ({ status: 200, line: "ended" });
	const stop: Act = async (body) =>
		commands.stopAct((JSON.parse(body) as { act: string }).act);
	view = await serveView({
		key: "shop",
		page: "/nonexistent",
		reads: commands.reads,
		acts: { ...commands.acts, end, stop },
		by: "user:ada",
		port: 0,
		token: "t",
	});
});

afterEach(() => view.close());

const ORDER = { target: "Order.fulfil", shown: "2" };

test("an act on many is answered as it begins and holds its lane alone until it is over: an end runs beside it, another on the journal does not, its count is read as it is told, and a stop ends it with what was told", async () => {
	expect(await answer("act/migrate", ORDER)).toEqual([
		202,
		{ line: "migrate Order.fulfil has begun" },
	]);
	const dry = await child(1);
	expect((await answer("act/end", {}))[0]).toBe(200);
	expect((await answer("act/refold", { shown: "1" }))[0]).toBe(409);
	dry.end(ran(migrated(2, false)));
	const writing = await child(2);
	writing.told?.({ done: 1, refused: 0 });
	expect(await acting()).toMatchObject({
		act: "migrate",
		by: "user:ada",
		shown: 2,
		state: "writing",
		done: 1,
	});
	expect((await answer("act/refold", { shown: "1" }))[0]).toBe(409);
	expect((await answer("act/stop", { act: "refold" }))[0]).toBe(409);
	expect((await answer("act/stop", { act: "migrate" }))[0]).toBe(200);
	await until("stopped");
	expect((await acting()).line).toBe(
		"migrate Order.fulfil was stopped; 1 done and 0 refused before it, as last told",
	);
	expect((await answer("act/refold", { shown: "1" }))[0]).toBe(202);
});

test("it counts on a connection that can write nothing, writes nothing where more than the page showed would be touched, and else hands the command its caller; no secret is an argument or in a line", async () => {
	await answer("act/migrate", ORDER);
	(await child(1)).end(ran(migrated(3, false)));
	await until("refused");
	expect(children).toHaveLength(1);
	await answer("act/migrate", ORDER);
	(await child(2)).end(ran(migrated(2, false)));
	(await child(3)).end(ran(migrated(2, true)));
	await until("ended");
	const [, dry, apply] = children;
	expect(dry?.env?.DATABASE_URL).toContain("default_transaction_read_only");
	expect(apply?.env?.DATABASE_URL).toBe(URL_GIVEN);
	expect(apply?.cwd).toBe("/shop/backend");
	expect(apply?.argv.slice(1)).toEqual([
		...["migrate", "Order.fulfil", "--apply"],
		...["--by=user:ada", "--format=json"],
	]);
	expect(said.at(-1)).toBe(
		"migrate Order.fulfil: 2 done, 0 refused, asked by user:ada",
	);
	await answer("act/migrate", ORDER);
	(await child(4)).end({
		code: 2,
		out: "",
		err: `psytogen: migrate: ${URL_GIVEN} is away\n`,
	});
	await until("failed");
	expect(children.flatMap(({ argv }) => argv).join(" ")).not.toContain(
		"secret",
	);
	expect((await acting()).line).toBe(
		"migrate: <DATABASE_URL> is away; nothing written",
	);
});

test("an agent type's held instances are resumed in the caller's name, and only where no more are held than the page showed", async () => {
	const asked = { agentType: "Support.helper", shown: "2" };
	expect((await answer("act/resumeHeld", asked))[0]).toBe(202);
	counted(3);
	await until("refused");
	expect(children).toEqual([]);
	await answer("act/resumeHeld", { ...asked, shown: "3" });
	counted(3);
	const resuming = await child(1);
	expect(resuming.argv.slice(1)).toEqual([
		...["resume", "Support.helper", "--by=user:ada", "--format=json"],
	]);
	resuming.end(ran({ resumed: [{}, {}], refused: [{}] }, { code: 1 }));
	await until("ended");
	expect(await acting()).toMatchObject({ done: 2, refused: 1 });
});

test("a refold that finds cost rows alone wrong has them to write, and a correction of costs is made in the caller's name", async () => {
	const costs = { read: 4, wrong: 2 };
	const folded = (applied: boolean) =>
		ran(refoldData({ read: 3, wrong: [], costs }, applied));
	await answer("act/refold", { shown: "2" });
	(await child(1)).end(folded(false));
	(await child(2)).end(folded(true));
	await until("ended");
	expect(await acting()).toMatchObject({ done: 2, refused: 0 });
	const priced = { applied: false, moved: 1, corrected: 0, priceless: 0 };
	await answer("act/reprice", { shown: "1", reason: "a new price" });
	(await child(3)).end(ran(priced));
	expect((await child(4)).argv.slice(1)).toEqual([
		...["reprice", "--apply", "--reason=a new price"],
		...["--by=user:ada", "--format=json"],
	]);
	children[3]?.end(ran({ ...priced, applied: true, corrected: 1 }));
	await until("ended");
});

test("the page's server closing while an act still counts ends it stopped, and no command that writes is begun", async () => {
	await answer("act/resumeHeld", { agentType: "Support.helper", shown: "3" });
	const closed = commands.close();
	counted(3);
	await closed;
	expect((await acting()).state).toBe("stopped");
	expect(children).toEqual([]);
});

test("a body or a query no command line should be made of starts nothing", async () => {
	for (const [act, body] of [
		["migrate", { target: "Order.fulfil" }],
		["migrate", { shown: "1" }],
		["migrate", { target: "--every", shown: "1" }],
		["migrate", { ...ORDER, by: "user:eve" }],
		["reprice", { shown: "1" }],
		["reprice", { shown: "1", reason: "a\nb" }],
		["resumeHeld", { agentType: "Order.fulfil", shown: "1" }],
	] as const)
		expect([body, (await answer(`act/${act}`, body))[0]]).toEqual([body, 400]);
	for (const path of ["migrate", "migrate?target=--every", "refold?apply=1"])
		expect([path, (await answer(path))[0]]).toEqual([path, 400]);
	expect(children).toEqual([]);
});
