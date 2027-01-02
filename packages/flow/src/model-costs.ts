import type { PgClient } from "@effect/sql-pg";
import { Effect } from "effect";
import type { SqlError } from "effect/sql";
import { type Call, costed, creditsIn, tokens } from "./cost.js";
import { byEntity } from "./instances.js";
import { CORRECTED } from "./lifecycle.js";
import { COSTS_IN_JOURNALS, INSTANT, MODEL_CALLED } from "./schema.js";
import { type Fact, visible } from "./store.js";

const HOUR = 3_600_000;

const hourOf = ({ fact, cost: { at } }: Call<Fact>): string => {
	const given =
		typeof at === "string" && INSTANT_FORM.test(at)
			? Date.parse(at)
			: Number.NaN;
	const made = Number.isNaN(given) ? fact.recordedAt.getTime() : given;
	return new Date(Math.floor(made / HOUR) * HOUR).toISOString();
};

const INSTANT_FORM = new RegExp(INSTANT);

const isCorrection = ({ kind, payload }: Fact): boolean =>
	kind === CORRECTED && payload.from === undefined;

interface Spent {
	readonly call: Call<Fact>;
	readonly rewound: boolean;
}

const spentIn = (journal: ReadonlyArray<Fact>): ReadonlyArray<Spent> => {
	const shown = visible(journal);
	const held = new Set(shown);
	const of = (facts: ReadonlyArray<Fact>, rewound: boolean) =>
		costed(facts).map((call): Spent => ({ call, rewound }));
	return [
		...of(shown, false),
		...of(
			journal.filter((fact) => !held.has(fact)),
			true,
		),
	];
};

interface Moved extends Spent {
	readonly sign: 1 | -1;
}

const movedIn = (
	journal: ReadonlyArray<Fact>,
	from: number,
): ReadonlyArray<Moved> => {
	const bySeq = (spent: ReadonlyArray<Spent>) =>
		new Map(spent.map((each) => [each.call.fact.seq, each]));
	const before = bySeq(spentIn(journal.filter(({ seq }) => seq < from)));
	const after = bySeq(spentIn(journal));
	const changed = (
		these: ReadonlyMap<number, Spent>,
		those: ReadonlyMap<number, Spent>,
		sign: 1 | -1,
	) =>
		[...these].flatMap(([seq, each]): ReadonlyArray<Moved> => {
			const other = those.get(seq);
			return other !== undefined &&
				other.rewound === each.rewound &&
				creditsIn(other.call.cost) === creditsIn(each.call.cost)
				? []
				: [{ ...each, sign }];
		});
	return [...changed(before, after, -1), ...changed(after, before, 1)];
};

export const projectCosts = <E, R>(
	sql: PgClient.PgClient,
	load: (id: string) => Effect.Effect<ReadonlyArray<Fact>, E, R>,
	written: ReadonlyArray<Fact>,
): Effect.Effect<void, E | SqlError.SqlError, R> =>
	Effect.gen(function* () {
		const moved: Array<Moved> = [];
		for (const [id, own] of byEntity(written)) {
			const from = own[0]?.seq ?? 1;
			const turns = own.some(
				(fact) => isCorrection(fact) || fact.kind === "rewound",
			);
			const journal = turns && from > 1 ? yield* load(id) : own;
			moved.push(...movedIn(journal, from));
		}
		if (moved.length === 0) return;
		const rows = moved.map(({ call, rewound, sign }) => ({
			id: call.fact.entityId,
			hour: hourOf(call),
			caller: call.fact.kind === MODEL_CALLED ? "service" : "flow",
			service: call.fact.payload.service,
			model: String(call.cost.model),
			rewound,
			sign,
			credits: creditsIn(call.cost),
			input: tokens(call.cost.input),
			output: tokens(call.cost.output),
		}));
		yield* sql`INSERT INTO model_costs AS held (hour, caller, name, model, rewound, calls, unpriced, credits, input, output)
			SELECT u.hour, u.caller, coalesce(CASE u.caller WHEN 'service' THEN u.service ELSE i.flow END, ''), u.model, u.rewound, sum(u.sign),
				coalesce(sum(u.sign) FILTER (WHERE u.credits IS NULL), 0), sum(u.sign * coalesce(u.credits, 0)), sum(u.sign * u.input), sum(u.sign * u.output)
			FROM jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb)
				AS u (id text, hour timestamptz, caller text, service text, model text, rewound boolean, sign int8, credits numeric, input numeric, output numeric)
			LEFT JOIN instances AS i ON i.id = u.id
			GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5
			ON CONFLICT (hour, caller, name, model, rewound) DO UPDATE SET calls = held.calls + EXCLUDED.calls,
				unpriced = held.unpriced + EXCLUDED.unpriced, credits = held.credits + EXCLUDED.credits,
				input = held.input + EXCLUDED.input, output = held.output + EXCLUDED.output`;
	});

export interface CostsRefolded {
	readonly read: number;
	readonly wrong: number;
}

export const refoldCosts = (
	sql: PgClient.PgClient,
	apply: boolean,
): Effect.Effect<CostsRefolded, SqlError.SqlError> =>
	Effect.gen(function* () {
		const [found] =
			yield* sql<CostsRefolded>`SELECT count(*)::int8::float8 AS read,
			(count(*) FILTER (WHERE (due.calls, due.unpriced, due.credits, due.input, due.output)
				IS DISTINCT FROM (held.calls, held.unpriced, held.credits, held.input, held.output)))::float8 AS wrong
			FROM (${sql.literal(COSTS_IN_JOURNALS)}) AS due
			FULL JOIN (SELECT * FROM model_costs WHERE (calls, unpriced, credits, input, output) <> (0, 0, 0, 0, 0)) AS held USING (hour, caller, name, model, rewound)`;
		const { read, wrong } = found ?? { read: 0, wrong: 0 };
		if (apply && wrong > 0) {
			yield* sql.withTransaction(
				Effect.gen(function* () {
					yield* sql`LOCK TABLE model_costs IN EXCLUSIVE MODE`;
					yield* sql`DELETE FROM model_costs`;
					yield* sql`INSERT INTO model_costs (hour, caller, name, model, rewound, calls, unpriced, credits, input, output) ${sql.literal(COSTS_IN_JOURNALS)}`;
				}),
			);
		}
		return { read, wrong };
	});
