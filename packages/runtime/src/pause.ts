import { existsSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { describeFailure, type PostgresStore } from "@psytogen/flow";
import { Cause, Effect, type Scope } from "effect";
import { countRefusal } from "./metrics.js";
import { isTyped } from "./requests.js";
import { type Trouble, troubleOf } from "./trouble.js";

type Sql = PostgresStore["sql"];

export const REPLACED_WITHIN = 300_000;

export const IDLE_WITHIN = 75_000;

export const STEPS_WITHIN = 57_000;

export const HELD_FOR = 30_000;

const ASKED_EVERY = 1_000;

/** A server that found no tables of a pause when it last asked has found them by then. */
const LEARNT_WITHIN = 2 * ASKED_EVERY;

const STAYS_TOLD_EVERY = 600_000;

const SEEN_WITHIN = 20_000;

export type DeployState = "planning" | "paused" | "done" | "failed" | "ended";

const FROM: Readonly<
	Record<Exclude<DeployState, "planning">, readonly DeployState[]>
> = {
	paused: ["planning"],
	done: ["paused"],
	failed: ["planning", "paused"],
	ended: ["planning", "paused", "done", "failed"],
};

const seconds = (ms: number) => ms / 1000;

const atWork = (
	sql: Sql,
) => sql`(d.paused IS NOT NULL AND d.state <> 'done' AND EXISTS (
	SELECT FROM pg_stat_activity WHERE datname = current_database()
		AND application_name = ${stepsNamed("")} || d.id))`;

export const makeDeploys = (sql: Sql) =>
	sql.withTransaction(
		Effect.gen(function* () {
			yield* sql`SELECT pg_advisory_xact_lock(hashtext('psytogen_deploy'))`;
			yield* sql`CREATE SCHEMA IF NOT EXISTS psytogen_deploy`;
			yield* sql`CREATE TABLE IF NOT EXISTS psytogen_deploy.deploys (
				id uuid PRIMARY KEY, by text NOT NULL, state text NOT NULL,
				began timestamptz NOT NULL,
				paused timestamptz, moved timestamptz NOT NULL,
				until timestamptz NOT NULL)`;
			yield* sql`ALTER TABLE psytogen_deploy.deploys ADD COLUMN IF NOT EXISTS stay_paused text,
				ADD COLUMN IF NOT EXISTS outline jsonb`;
			yield* sql`CREATE TABLE IF NOT EXISTS psytogen_deploy.servers (
				id uuid PRIMARY KEY, seen timestamptz NOT NULL, idle_for uuid)`;
		}),
	);

export const stepsNamed = (id: string) => `psytogen_deploy_${id}`;

export const endSteps = (sql: Sql, id: string | undefined) =>
	Effect.map(
		sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
			WHERE datname = current_database() AND pid <> pg_backend_pid()
				AND starts_with(application_name, ${stepsNamed(id ?? "")})`,
		(rows) => rows.length,
	);

export const takeTurn = (
	sql: Sql,
	id: string,
	by: string,
	stayPaused?: string,
) =>
	sql.withTransaction(
		Effect.gen(function* () {
			yield* sql`SELECT pg_advisory_xact_lock(hashtext('psytogen_deploy'))`;
			const [held] = yield* sql<{ readonly by: string }>`
				SELECT by FROM psytogen_deploy.deploys d
				WHERE (state IN ('planning', 'paused') AND until > clock_timestamp()) OR ${atWork(sql)}`;
			if (held !== undefined) return held.by;
			yield* sql`UPDATE psytogen_deploy.deploys SET state = 'failed', moved = clock_timestamp()
				WHERE state IN ${sql.in(FROM.failed)}`;
			yield* sql`DELETE FROM psytogen_deploy.servers WHERE seen < clock_timestamp() - interval '1 hour'`;
			yield* sql`INSERT INTO psytogen_deploy.deploys (id, by, state, began, moved, until, stay_paused)
				VALUES (${id}::uuid, ${by}, 'planning', clock_timestamp(), clock_timestamp(), clock_timestamp() + ${seconds(HELD_FOR)} * interval '1 second', ${stayPaused ?? null})`;
			return undefined;
		}),
	);

export const keepTurn = (sql: Sql, id: string) =>
	Effect.map(
		sql`UPDATE psytogen_deploy.deploys
			SET until = clock_timestamp() + ${seconds(HELD_FOR)} * interval '1 second'
			WHERE id = ${id}::uuid AND state IN ('planning', 'paused') AND until > clock_timestamp()
			RETURNING id`,
		(rows) => rows.length > 0,
	);

export const untilLearnt = (sql: Sql, id: string) =>
	Effect.map(
		sql<{ readonly since: number }>`
			SELECT (extract(epoch FROM clock_timestamp() - began) * 1000)::float8 AS since
			FROM psytogen_deploy.deploys WHERE id = ${id}::uuid`,
		([row]) => (row === undefined ? 0 : Math.max(0, LEARNT_WITHIN - row.since)),
	);

export const moveDeploy = (
	sql: Sql,
	to: keyof typeof FROM,
	id: string | undefined,
) =>
	Effect.map(
		sql<{ readonly by: string }>`UPDATE psytogen_deploy.deploys
			SET state = ${to}, moved = clock_timestamp(),
				paused = CASE WHEN ${to} = 'paused' THEN clock_timestamp() ELSE paused END,
				until = CASE ${to} WHEN 'paused' THEN until
					WHEN 'done' THEN clock_timestamp() + ${seconds(REPLACED_WITHIN)} * interval '1 second'
					ELSE clock_timestamp() END
			WHERE (${id ?? null}::uuid IS NULL OR id = ${id ?? null}::uuid)
				AND state IN ${sql.in(FROM[to])} AND (${to} = 'failed' OR until > clock_timestamp()
					OR (${to} = 'ended' AND stay_paused IS NOT NULL
						AND paused = (SELECT max(paused) FROM psytogen_deploy.deploys)))
			RETURNING by`,
		(rows) => rows.map(({ by }) => by),
	);

export const endWell = (sql: Sql, id: string, outline: object | undefined) =>
	sql.withTransaction(
		Effect.gen(function* () {
			const moved = yield* moveDeploy(sql, "done", id);
			if (moved.length > 0 && outline !== undefined)
				yield* sql`UPDATE psytogen_deploy.deploys SET outline = ${sql.json(outline)}
					WHERE id = ${id}::uuid`;
			return moved;
		}),
	);

export const serversOf = (sql: Sql, id: string) =>
	Effect.map(
		sql<{
			readonly heard: number;
			readonly busy: number;
			readonly silent: number;
		}>`
			SELECT count(*) FILTER (WHERE late)::int AS heard,
				count(*) FILTER (WHERE late AND NOT idle)::int AS busy,
				count(*) FILTER (WHERE NOT late AND NOT idle)::int AS silent
			FROM (SELECT seen > clock_timestamp() - ${seconds(SEEN_WITHIN)} * interval '1 second' AS late,
					idle_for IS NOT DISTINCT FROM ${id}::uuid AS idle
				FROM psytogen_deploy.servers
				WHERE seen > (SELECT began FROM psytogen_deploy.deploys WHERE id = ${id}::uuid)
					- ${seconds(SEEN_WITHIN)} * interval '1 second') AS s`,
		([row]) => row ?? { heard: 0, busy: 0, silent: 0 },
	);

export type Pause = {
	readonly id: string;
	readonly by: string;
	readonly since: Date;
	readonly without?: string;
};

export const holdsMigration = (migrations: URL, name: string): boolean =>
	/^\w[\w.-]*$/.test(name) &&
	existsSync(new URL(`${name}/migration.sql`, migrations));

export const stayPaused = (
	sql: Sql,
	lacks: (migration: string) => boolean,
): Effect.Effect<(Pause & { readonly without: string }) | undefined, unknown> =>
	Effect.gen(function* () {
		const [last] = yield* sql<Pause & { readonly without: string }>`
			SELECT id, by, since, without FROM (
				SELECT id, by, state, paused AS since, stay_paused AS without
				FROM psytogen_deploy.deploys WHERE paused IS NOT NULL
				ORDER BY paused DESC LIMIT 1) AS last
			WHERE without IS NOT NULL AND state <> 'ended'`;
		if (last === undefined || !lacks(last.without)) return undefined;
		const [migrated] = yield* sql<{ readonly made: boolean }>`
			SELECT to_regclass('_prisma_migrations') IS NOT NULL AS made`;
		if (migrated?.made !== true) return undefined;
		const applied = yield* sql`SELECT FROM _prisma_migrations
			WHERE migration_name = ${last.without}
				AND finished_at IS NOT NULL AND rolled_back_at IS NULL`;
		return applied.length > 0 ? last : undefined;
	});

export interface PauseSource {
	readonly ask: (
		idleFor: string | undefined,
	) => Effect.Effect<Pause | undefined, unknown>;
	readonly leave: Effect.Effect<void, unknown>;
}

export const databasePause = (sql: Sql, migrations: URL): PauseSource => {
	const server = crypto.randomUUID();
	const made = Effect.map(
		sql<{ readonly made: boolean }>`
			SELECT EXISTS (SELECT FROM pg_attribute WHERE attname = 'stay_paused'
				AND attrelid = to_regclass('psytogen_deploy.deploys')) AS made`,
		([row]) => row?.made === true,
	);
	return {
		ask: (idleFor) =>
			Effect.gen(function* () {
				if (!(yield* made)) return undefined;
				yield* sql`INSERT INTO psytogen_deploy.servers AS s (id, seen, idle_for)
					VALUES (${server}::uuid, clock_timestamp(), ${idleFor ?? null}::uuid)
					ON CONFLICT (id) DO UPDATE SET seen = excluded.seen, idle_for = excluded.idle_for
					WHERE s.idle_for IS DISTINCT FROM excluded.idle_for
						OR s.seen < excluded.seen - interval '5 seconds'`;
				const [pause] = yield* sql<Pause>`
					SELECT id, by, paused AS since FROM psytogen_deploy.deploys d
					WHERE (until > clock_timestamp() AND (state = 'paused' OR (state = 'done'
						AND moved > clock_timestamp() - ${process.uptime()} * interval '1 second')))
						OR ${atWork(sql)}
					ORDER BY paused DESC LIMIT 1`;
				return (
					pause ??
					(yield* stayPaused(sql, (name) => !holdsMigration(migrations, name)))
				);
			}),
		leave: Effect.gen(function* () {
			if (yield* made)
				yield* sql`DELETE FROM psytogen_deploy.servers WHERE id = ${server}::uuid`;
		}),
	};
};

let current: Pause | undefined;
let telling: Trouble | undefined;
let working = false;
let writing = 0;

export const pausedSince = (): Date | undefined => current?.since;

export const workerWrites = (writes: boolean): void => {
	working = writes;
};

const until = (holds: () => boolean) =>
	Effect.gen(function* () {
		while (!holds()) yield* Effect.sleep(100);
	});

export const untilPaused = until(() => current !== undefined);
export const untilResumed = until(() => current === undefined);

export const watchPause = (
	source: PauseSource,
): Effect.Effect<void, never, Scope.Scope> => {
	let answered = false;
	let unasked = false;
	const tell = (next: Pause | undefined) => {
		if (next?.id === current?.id && next?.without === current?.without) return;
		if (next === undefined) {
			telling?.over();
			return;
		}
		const stays = next.without !== undefined;
		telling?.drop();
		telling = troubleOf("pause", {
			ended: "over; this server serves whole again, after a pause",
			...(stays ? { every: STAYS_TOLD_EVERY } : {}),
		});
		telling.found(
			stays
				? `this server stays paused, however often it is started: a deploy (${next.by}) made the migration ${next.without}, which this version's code lacks, and stated that no such code serves over it; next: deploy a version that has it and starts, or let this one write by node backend/deploy/pause.ts end`
				: `a deploy (${next.by}) changes the database: requests that write are answered 503 and the worker takes no more work until it is over`,
			next.since,
		);
	};
	const ask = Effect.gen(function* () {
		const idle = current !== undefined && !working && writing === 0;
		const next = yield* source.ask(idle ? current?.id : undefined);
		tell(next);
		current = next;
		answered = true;
		unasked = false;
	}).pipe(
		Effect.catchCause((cause) =>
			Effect.sync(() => {
				if (!unasked)
					console.error(
						`pause: whether a deploy pauses this server could not be asked: ${describeFailure(Cause.squash(cause))}; it is asked again each second, and until answered this server ${!answered ? "does not start" : current === undefined ? "stays unpaused" : "stays paused"}`,
					);
				unasked = true;
			}),
		),
	);
	return Effect.gen(function* () {
		yield* ask;
		while (!answered) yield* Effect.andThen(Effect.sleep(ASKED_EVERY), ask);
		yield* Effect.addFinalizer(() =>
			source.leave.pipe(
				Effect.timeout(1_000),
				Effect.catchCause(() => Effect.void),
			),
		);
		yield* Effect.sleep(ASKED_EVERY).pipe(
			Effect.andThen(ask),
			Effect.forever,
			Effect.forkScoped,
		);
	});
};

type Asked = {
	readonly method: string;
	readonly routeOptions: { readonly url?: string | undefined };
};

interface Answer {
	readonly raw: ServerResponse;
	readonly code: (status: number) => unknown;
	readonly header: (name: string, value: string) => unknown;
	readonly send: (body: unknown) => unknown;
}

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

const SHORTLY =
	"the project is being updated and takes no changes for a moment; next: try again shortly";

/** A `preHandler`: a body still arriving, for as long as its sender likes, must hold no deploy. */
export const refuseWhilePaused =
	() =>
	async (request: Asked, reply: Answer): Promise<unknown> => {
		if (READS.has(request.method)) return;
		if (current === undefined) {
			if (reply.raw.destroyed) return;
			writing += 1;
			reply.raw.once("close", () => {
				writing -= 1;
			});
			return;
		}
		countRefusal("paused");
		reply.code(503);
		reply.header("retry-after", "10");
		return reply.send(
			isTyped(request)
				? {
						error: {
							message: SHORTLY,
							code: -32603,
							data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 },
						},
					}
				: { message: SHORTLY },
		);
	};
