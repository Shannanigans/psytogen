import { Effect } from "effect";
import { type PostgresStore, StoreError } from "./store.js";
import { costOfModels, type Spend, type StepsCost, spendOf } from "./tool.js";

const LENGTHS = { hour: 3_600_000, day: 86_400_000 } as const;

export type CostUnit = keyof typeof LENGTHS;

export const MOST_COST_BUCKETS = 1_000;

export interface PeriodCostQuery {
	readonly since: Date;
	readonly until: Date;
	readonly by?: CostUnit | undefined;
}

/** `rewound` is a part of the figures beside it, never to be added to them. */
export interface SpentCost extends StepsCost {
	readonly rewound: Spend;
}

export interface FlowCost extends SpentCost {
	readonly flow: string | undefined;
}

export interface ServiceCost extends SpentCost {
	readonly service: string | undefined;
}

export interface CostParts extends SpentCost {
	readonly flows: ReadonlyArray<FlowCost>;
	readonly services: ReadonlyArray<ServiceCost>;
}

export interface CostBucket extends CostParts {
	readonly from: Date;
}

export interface PeriodCost extends CostParts {
	readonly buckets: ReadonlyArray<CostBucket>;
}

interface Row extends Spend {
	readonly bucket: Date | null;
	readonly caller: "flow" | "service";
	readonly name: string;
	readonly model: string;
	readonly rewound: boolean;
}

const spentOf = (rows: ReadonlyArray<Row>): SpentCost => ({
	...costOfModels(rows),
	rewound: spendOf(rows.filter(({ rewound }) => rewound)),
});

const partsOf = (rows: ReadonlyArray<Row>): CostParts => {
	const of = (caller: Row["caller"]) => {
		const named = Map.groupBy(
			rows.filter((row) => row.caller === caller),
			({ name }) => name,
		);
		return [...named.keys()]
			.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
			.map((name) => ({
				name: name === "" ? undefined : name,
				cost: spentOf(named.get(name) ?? []),
			}));
	};
	return {
		...spentOf(rows),
		flows: of("flow").map(({ name, cost }) => ({ flow: name, ...cost })),
		services: of("service").map(({ name, cost }) => ({
			service: name,
			...cost,
		})),
	};
};

const problemOf = ({ since, until, by }: PeriodCostQuery) => {
	const [from, to] = [since.getTime(), until.getTime()];
	if (!(from < to)) {
		return `since ${String(since)} is not before until ${String(until)}; next: give two dates, the earlier as since`;
	}
	const unit = by ?? "hour";
	const length = LENGTHS[unit];
	if (from % length !== 0 || to % length !== 0) {
		return `${since.toISOString()} to ${until.toISOString()} is not whole ${unit}s in UTC; next: round since down and until up to the ${unit}`;
	}
	const count = (to - from) / length;
	return by !== undefined && count > MOST_COST_BUCKETS
		? `${count} ${unit}s are over the ${MOST_COST_BUCKETS} one reading answers; next: ask ${by === "hour" ? "by day, or " : ""}for a shorter period`
		: undefined;
};

export const periodCost = (
	store: PostgresStore,
	query: PeriodCostQuery,
): Effect.Effect<PeriodCost, StoreError> => {
	const problem = problemOf(query);
	if (problem !== undefined) {
		return Effect.die(new Error(`periodCost: ${problem}`));
	}
	const { sql } = store;
	const { since, until, by } = query;
	const bucket =
		by === undefined
			? sql.literal("NULL::timestamptz")
			: sql`date_trunc(${by}::text, hour, 'UTC')`;
	return sql<Row>`SELECT bucket, caller, name, model, rewound, sum(calls)::float8 AS calls, sum(unpriced)::float8 AS unpriced,
			sum(credits)::float8 AS credits, sum(input)::float8 AS input, sum(output)::float8 AS output
		FROM (SELECT ${bucket} AS bucket, costs.* FROM model_costs AS costs
			WHERE hour >= ${since.toISOString()}::timestamptz AND hour < ${until.toISOString()}::timestamptz AND calls <> 0) AS each
		GROUP BY bucket, caller, name, model, rewound`.pipe(
		Effect.mapError((cause) => new StoreError({ cause })),
		Effect.map((rows) => {
			const buckets =
				by === undefined
					? []
					: [...Map.groupBy(rows, ({ bucket }) => Number(bucket))]
							.sort(([a], [b]) => a - b)
							.map(([from, own]) => ({
								from: new Date(from),
								...partsOf(own),
							}));
			return { ...partsOf(rows), buckets };
		}),
	);
};
