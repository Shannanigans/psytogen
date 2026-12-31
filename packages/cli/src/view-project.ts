import { spawn } from "node:child_process";
import { join } from "node:path";
import { COMMAND_RUNNER } from "@psytogen/generator";
import {
	AGENTS_A_PAGE,
	type AgentRow,
	type Answered,
	failedAs,
	type ProjectPage,
	readAs,
	STANDINGS,
	USERS_A_PAGE,
	type UserRow,
} from "@psytogen/observatory/model";
import { personIn } from "./resume.js";
import { firstLine, redact } from "./text.js";
import { CURSOR_MOST, readOnly } from "./view-running.js";
import type { Read, ReadAnswer } from "./view-server.js";

export const RUN_MS = 30_000;

export const OUTPUT_MOST = 1 << 20;

const SAID_MOST = 300;

export type Ran = {
	readonly code: number | null;
	readonly out: string;
	readonly err: string;
	readonly cut?: "time" | "size";
};

export type ProjectRunner = (
	argv: readonly string[],
	env: Readonly<Record<string, string>>,
) => Promise<Ran>;

export const runnerAt =
	(root: string): ProjectRunner =>
	(argv, env) =>
		new Promise((done) => {
			const child = spawn(
				process.execPath,
				[join(root, ...COMMAND_RUNNER.split("/"), "main.ts"), ...argv],
				{ cwd: root, env: { ...process.env, ...env }, stdio: "pipe" },
			);
			child.stdin.end();
			let out = "";
			let err = "";
			let bytes = 0;
			let cut: Ran["cut"];
			const stop = (why: NonNullable<Ran["cut"]>) => {
				cut ??= why;
				child.kill("SIGKILL");
			};
			const timer = setTimeout(() => stop("time"), RUN_MS);
			const taken = (text: string) => {
				bytes += Buffer.byteLength(text);
				if (bytes > OUTPUT_MOST) stop("size");
				return bytes <= OUTPUT_MOST;
			};
			child.stdout.setEncoding("utf8");
			child.stderr.setEncoding("utf8");
			child.stdout.on("data", (text: string) => {
				if (taken(text)) out += text;
			});
			child.stderr.on("data", (text: string) => {
				if (taken(text)) err += text;
			});
			const ended = (code: number | null) => {
				clearTimeout(timer);
				done(cut === undefined ? { code, out, err } : { code, out, err, cut });
			};
			child.on("close", ended);
			child.on("error", () => ended(null));
		});

const isControl = (char: string): boolean => {
	const code = char.codePointAt(0) ?? 0;
	return code < 0x20 || (code >= 0x7f && code <= 0x9f);
};

const isCursor = (text: string): boolean =>
	text !== "" && text.length <= CURSOR_MOST && ![...text].some(isControl);

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isWords = (value: unknown): value is string =>
	typeof value === "string" && ![...value].some(isControl);

const isWordsOrNull = (value: unknown): value is string | null =>
	value === null || isWords(value);

const isNames = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every(isWords);

export type ProjectRead<Row> = {
	readonly name: string;
	readonly command: string;
	readonly add: string;
	readonly lists: string;
	readonly limit: number;
	readonly rowOf: (item: Record<string, unknown>) => Row | undefined;
};

export const USERS_READ: ProjectRead<UserRow> = {
	name: "users",
	command: "auth.users",
	add: "psytogen add provisioning",
	lists: "users",
	limit: USERS_A_PAGE,
	rowOf: ({ id, role, joined }) =>
		typeof id === "string" &&
		isCursor(id) &&
		isWordsOrNull(role) &&
		typeof joined === "string" &&
		INSTANT.test(joined)
			? { id, role, joined }
			: undefined,
};

export const AGENTS_READ: ProjectRead<AgentRow> = {
	name: "agents",
	command: "agent.list",
	add: "psytogen add agent",
	lists: "agents",
	limit: AGENTS_A_PAGE,
	rowOf: ({ id, standing, model, role, tools, delegates, callers, by, seq }) =>
		typeof id === "string" &&
		isCursor(`agent:${id}`) &&
		isCursor(id) &&
		STANDINGS.some((each) => each === standing) &&
		isWords(model) &&
		isWordsOrNull(role) &&
		isNames(tools) &&
		isNames(delegates) &&
		isNames(callers) &&
		isWordsOrNull(by) &&
		typeof seq === "number" &&
		Number.isSafeInteger(seq) &&
		seq >= 1
			? {
					id,
					standing: standing as AgentRow["standing"],
					model,
					role,
					tools,
					delegates,
					callers,
					by,
					seq,
				}
			: undefined,
};

export function pageAsked(
	name: string,
	query: URLSearchParams,
): { readonly before?: string } | string {
	const keys = [...query.keys()];
	if (keys.some((key) => key !== "before")) return `${name} takes before`;
	const befores = query.getAll("before");
	if (befores.length > 1) return `${name} takes before once`;
	const [before] = befores;
	if (before === undefined) return {};
	if (!isCursor(before))
		return `before takes the next a page answered, 1 to ${CURSOR_MOST} characters, no control character`;
	return { before };
}

export function pageOf<Row>(
	read: ProjectRead<Row>,
	text: string,
): { readonly rows: Row[]; readonly next: string | null } | undefined {
	let answer: unknown;
	try {
		answer = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!isRecord(answer) || !Array.isArray(answer.items)) return undefined;
	if (answer.items.length > read.limit) return undefined;
	const rows: Row[] = [];
	for (const item of answer.items) {
		const row = isRecord(item) ? read.rowOf(item) : undefined;
		if (row === undefined) return undefined;
		rows.push(row);
	}
	const { next } = answer;
	if (next !== undefined && (typeof next !== "string" || !isCursor(next)))
		return undefined;
	return { rows, next: next ?? null };
}

const saidOf = (text: string, url: string, read: string): string => {
	const lines = text.split("\n").filter((line) => line.trim() !== "");
	const line = [...redact(redact(firstLine(lines.at(-1) ?? ""), read), url)]
		.map((char) => (isControl(char) ? "\ufffd" : char))
		.join("")
		.slice(0, SAID_MOST);
	return line === "" ? "it said nothing" : line;
};

export type ProjectReads = {
	readonly run: ProjectRunner;
	readonly url: string | undefined;
	readonly by: string | undefined;
	readonly commands: () => readonly string[];
};

export async function projectRead<Row>(
	how: ProjectReads,
	read: ProjectRead<Row>,
	query: URLSearchParams,
): Promise<Answered<ProjectPage<Row>> | string> {
	const asked = pageAsked(read.name, query);
	if (typeof asked === "string") return asked;
	const { command } = read;
	if (!how.commands().includes(command))
		return failedAs(`the project offers no ${command}: ${read.add} writes it`);
	if (how.url === undefined) return failedAs("no database is found");
	if (URL.parse(how.url) === null)
		return failedAs(
			"the database's URL is not one the read can make read-only, so nothing ran",
		);
	const as = how.by === undefined ? undefined : personIn(how.by);
	const ran = await how.run(
		[
			command,
			...(as === undefined ? [] : ["--as", as]),
			JSON.stringify({ ...asked, limit: read.limit }),
		],
		{ DATABASE_URL: readOnly(how.url) },
	);
	const who = as === undefined ? "nobody" : `user:${as}`;
	if (ran.cut === "time")
		return failedAs(`${command} ran past ${RUN_MS / 1000} s and was stopped`);
	if (ran.cut === "size")
		return failedAs(
			`${command} wrote more than ${OUTPUT_MOST} bytes and was stopped`,
		);
	if (ran.code !== 0)
		return failedAs(
			`${command} as ${who}, exit ${ran.code ?? "none"}: ${saidOf(ran.err, how.url, readOnly(how.url))}`,
		);
	const page = pageOf(read, ran.out.trim());
	return page === undefined
		? failedAs(`${command} answered no page of ${read.lists}`)
		: readAs({ ...page, as: as === undefined ? null : `user:${as}` });
}

const answered = <Row>(
	value: Answered<ProjectPage<Row>> | string,
): ReadAnswer =>
	typeof value === "string"
		? { kind: "refused", text: value }
		: { kind: "json", text: JSON.stringify(value) };

export const projectReads = (how: ProjectReads): Record<string, Read> => {
	const running = new Map<string, Promise<ReadAnswer>>();
	const served = <Row>(read: ProjectRead<Row>): Read => {
		return async (rest, query) => {
			if (rest.length > 0) return undefined;
			const key = `${read.name}?${query.toString()}`;
			let run = running.get(key);
			if (run === undefined) {
				run = projectRead(how, read, query)
					.then(answered)
					.finally(() => running.delete(key));
				running.set(key, run);
			}
			return run;
		};
	};
	return {
		[USERS_READ.name]: served(USERS_READ),
		[AGENTS_READ.name]: served(AGENTS_READ),
	};
};
