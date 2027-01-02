import type { PostgresStore } from "@psytogen/flow";
import { Effect } from "effect";

export type Sql = PostgresStore["sql"];

export const REPLACED_WITHIN = 300_000;

const SEEN_WITHIN = 20_000;

export type DeployState = "planning" | "paused" | "done" | "failed" | "ended";

export const seconds = (ms: number) => ms / 1000;

export const stepsNamed = (id: string) => `psytogen_deploy_${id}`;

export const atWork = (
	sql: Sql,
) => sql`(d.paused IS NOT NULL AND d.state <> 'done' AND EXISTS (
	SELECT FROM pg_stat_activity WHERE datname = current_database()
		AND application_name = ${stepsNamed("")} || d.id))`;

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

export type Server = {
	readonly upFor: number;
	readonly lacks: (migration: string) => boolean;
};

export type HeldBy = Pause & {
	readonly holds:
		| "every server"
		| "servers started before it"
		| "servers without the migration";
};

const ANY_SERVER: Server = {
	upFor: seconds(REPLACED_WITHIN),
	lacks: () => true,
};

export const deploysMade = (sql: Sql) =>
	Effect.map(
		sql<{ readonly made: boolean }>`
			SELECT EXISTS (SELECT FROM pg_attribute WHERE attname = 'stay_paused'
				AND attrelid = to_regclass('psytogen_deploy.deploys')) AS made`,
		([row]) => row?.made === true,
	);

export const pauseOf = (
	sql: Sql,
	{ upFor, lacks }: Server,
): Effect.Effect<HeldBy | undefined, unknown> =>
	Effect.gen(function* () {
		const [pause] = yield* sql<HeldBy>`
			SELECT id, by, paused AS since, CASE state WHEN 'done'
				THEN 'servers started before it' ELSE 'every server' END AS holds
			FROM psytogen_deploy.deploys d
			WHERE (until > clock_timestamp() AND (state = 'paused' OR (state = 'done'
				AND moved > clock_timestamp() - ${upFor} * interval '1 second')))
				OR ${atWork(sql)}
			ORDER BY paused DESC LIMIT 1`;
		if (pause !== undefined) return pause;
		const stays = yield* stayPaused(sql, lacks);
		return stays && { ...stays, holds: "servers without the migration" };
	});

export type LastDeploy = {
	readonly id: string;
	readonly by: string;
	readonly state: DeployState | "lapsed";
	readonly began: Date;
	readonly paused: Date | null;
	readonly moved: Date;
};

export type DeployStanding = {
	readonly last: LastDeploy | null;
	readonly pause: HeldBy | null;
	readonly servers: {
		readonly heard: number;
		readonly busy: number;
		readonly silent: number;
	} | null;
};

export const deployStanding = (
	sql: Sql,
): Effect.Effect<DeployStanding, unknown> =>
	Effect.gen(function* () {
		if (!(yield* deploysMade(sql)))
			return { last: null, pause: null, servers: null };
		const [last] = yield* sql<LastDeploy>`
			SELECT id, by, began, paused, moved,
				CASE WHEN state IN ('planning', 'paused') AND until <= clock_timestamp()
					AND NOT ${atWork(sql)} THEN 'lapsed' ELSE state END AS state
			FROM psytogen_deploy.deploys d ORDER BY began DESC LIMIT 1`;
		if (last === undefined) return { last: null, pause: null, servers: null };
		return {
			last,
			pause: (yield* pauseOf(sql, ANY_SERVER)) ?? null,
			servers: yield* serversOf(sql, last.id),
		};
	});
