import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describeFailure, postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import {
	REPLACED_WITHIN,
	serversOf,
	stayPaused,
	stepsNamed,
} from "./deploys.js";
import {
	endSteps,
	endWell,
	HELD_FOR,
	holdsMigration,
	IDLE_WITHIN,
	keepTurn,
	makeDeploys,
	moveDeploy,
	takeTurn,
	untilLearnt,
} from "./pause.js";

const DEPLOY = "PSYTOGEN_DEPLOY";

const OUTLINE = "PSYTOGEN_OUTLINE";

const STAY_PAUSED = "--stay-paused";

const say = (line: string) => process.stdout.write(`deploy: ${line}\n`);

export const stayedPaused = (
	{ by, without }: { readonly by: string; readonly without: string },
	stated: string | undefined,
): string =>
	`an earlier deploy (${by}) keeps paused any server whose code lacks the migration ${without}; this one states ${stated === undefined ? "nothing" : `${STAY_PAUSED} ${stated}`} in its place, which alone holds once it pauses the servers; next: nothing where every server left has that migration, else stop this deploy and state ${STAY_PAUSED} ${without} again`;

export const failedOver = (without: string | undefined): string =>
	without === undefined
		? "failed; the version before serves whole again, over the database as the steps above left it"
		: `failed; a server whose code has the migration ${without} serves whole again, over the database as the steps above left it, and one whose code lacks it stays paused; next: deploy again, or let that one write by node backend/deploy/pause.ts end`;

type Run = <A>(
	make: (sql: Parameters<typeof takeTurn>[0]) => Effect.Effect<A, unknown>,
) => Promise<A>;

const named = (url: string, id: string): string => {
	const address = new URL(url);
	address.searchParams.set("application_name", stepsNamed(id));
	return address.href;
};

const ended = (child: ChildProcess): Promise<number> =>
	new Promise((resolve) => {
		child.once("error", ({ message }) => {
			say(`the steps could not be run: ${message}`);
			resolve(1);
		});
		child.once("exit", (code) => resolve(code ?? 1));
	});

async function around(
	run: Run,
	asked: readonly string[],
	url: string,
	migrations: URL,
): Promise<number> {
	const stays = asked[0] === STAY_PAUSED;
	const without = stays ? (asked[1] ?? "") : undefined;
	const [program, ...args] = stays ? asked.slice(2) : asked;
	if (without !== undefined && !holdsMigration(migrations, without)) {
		say(
			`${STAY_PAUSED} ${JSON.stringify(without)}: this version has no such migration, so it would stay paused itself; next: name one of backend/prisma/migrations`,
		);
		return 2;
	}
	if (program === undefined) {
		say("run what? next: give the command after run");
		return 2;
	}
	if (program.startsWith("-") || holdsMigration(migrations, program)) {
		say(
			`${program}: not a command; next: leave stay in deploy/pre-deploy.sh empty, or give it ${STAY_PAUSED} and one migration`,
		);
		return 2;
	}
	const id = crypto.randomUUID();
	const by = `${hostname()}, ${new Date().toISOString()}`;
	await run(makeDeploys);
	for (let waited = 0; ; waited += 1) {
		const holder = await run((sql) => takeTurn(sql, id, by, without));
		if (holder === undefined) break;
		if (waited % 30 === 0) say(`waiting for the deploy before it (${holder})`);
		await sleep(1_000);
	}
	const before = await run((sql) => stayPaused(sql, () => true));
	if (before !== undefined && before.without !== without) {
		say(stayedPaused(before, without));
	}
	const directory = mkdtempSync(join(tmpdir(), "psytogen-deploy-"));
	const outlineFile = join(directory, "outline.json");
	const child = spawn(program, args, {
		stdio: "inherit",
		detached: true,
		env: {
			...process.env,
			[DEPLOY]: id,
			[OUTLINE]: outlineFile,
			DATABASE_URL: named(url, id),
		},
	});
	let over = false;
	let stopped = false;
	const stop = (why: string) => {
		if (over || stopped) return;
		stopped = true;
		say(`stopped: ${why}`);
		if (child.pid === undefined) return;
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch {}
	};
	process.on("SIGTERM", () => stop("told to"));
	process.on("SIGINT", () => stop("told to"));
	let kept = performance.now();
	const keeping = (async () => {
		while (!over) {
			await sleep(5_000, undefined, { ref: false });
			if (over) return;
			const asked = performance.now();
			const held = await Promise.race([
				run((sql) => keepTurn(sql, id)).catch(() => undefined),
				sleep(5_000, undefined, { ref: false }),
			]);
			if (held === true) kept = asked;
			if (held === false) stop("its turn was ended or lapsed");
			if (performance.now() - kept > HELD_FOR / 2)
				stop("the database did not answer, and its turn would lapse");
		}
	})();
	const code = await ended(child);
	over = true;
	void keeping;
	const outline =
		code === 0 && existsSync(outlineFile)
			? JSON.parse(readFileSync(outlineFile, "utf8"))
			: undefined;
	rmSync(directory, { recursive: true, force: true });
	if (code === 0 && !stopped) {
		const [done] = await run((sql) => endWell(sql, id, outline));
		if (done !== undefined) {
			say(
				`the steps are done; a server of the version before stays paused until it is replaced, ${REPLACED_WITHIN / 60_000} minutes at most${without === undefined ? "" : `, and one whose code lacks the migration ${without} for as long as it runs; next, where this version never starts: deploy one that does, or let that server write by node backend/deploy/pause.ts end`}`,
			);
			return 0;
		}
		say("the steps ended with no pause held, so this version does not go live");
	}
	const left = await run((sql) => endSteps(sql, id));
	if (left > 0) say("what the step still had at work in the database is ended");
	await run((sql) => moveDeploy(sql, "failed", id));
	const held = await run((sql) => stayPaused(sql, () => true));
	say(failedOver(held?.without));
	return 1;
}

async function pause(run: Run): Promise<number> {
	const id = process.env[DEPLOY];
	if (id !== undefined) await sleep(await run((sql) => untilLearnt(sql, id)));
	const [moved] =
		id === undefined ? [] : await run((sql) => moveDeploy(sql, "paused", id));
	if (id === undefined || moved === undefined) {
		say("only a deploy that has its turn pauses the servers");
		return 1;
	}
	const last = performance.now() + IDLE_WITHIN;
	for (;;) {
		const { heard, busy, silent } = await run((sql) => serversOf(sql, id));
		if (busy === 0) {
			if (silent > 0)
				say(
					`${silent} ${silent === 1 ? "server" : "servers"} heard of as this deploy began went silent and is not waited for; next: where it still runs, stop it, since it may write while the steps below change the database`,
				);
			say(
				heard === 0
					? "no server to pause was heard of; one older than the pause itself is not paused"
					: `${heard} ${heard === 1 ? "server is" : "servers are"} paused and idle`,
			);
			return 0;
		}
		if (performance.now() > last) {
			say(
				`${busy} of ${heard} servers not idle within ${IDLE_WITHIN / 1000} s; next: deploy again once the long request or step has ended`,
			);
			return 1;
		}
		await sleep(500);
	}
}

export async function deployCommand(
	args: readonly string[],
	url: string,
	migrations: URL,
): Promise<number> {
	const run: Run = (make) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.flatMap(postgresStore(url, { maxConnections: 1 }), (store) =>
					make(store.sql),
				),
			),
		);
	const [act, ...rest] = args;
	try {
		if (act === "run") return await around(run, rest, url, migrations);
		if (act === "pause") return await pause(run);
		if (act === "end") {
			await run(makeDeploys);
			const of = await run((sql) => moveDeploy(sql, "ended", undefined));
			await run((sql) => endSteps(sql, undefined));
			say(of.length === 0 ? "nothing to end" : `ended: ${of.join("; ")}`);
			return 0;
		}
		say(`one of: run [${STAY_PAUSED} <migration>] <command>, pause, end`);
		return 2;
	} catch (error) {
		say(`failed: ${describeFailure(error)}`);
		return 1;
	}
}
