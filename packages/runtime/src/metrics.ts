import {
	Costs,
	entityOf,
	type Fact,
	OPEN_STATES,
	type PostgresStore,
	type RefusalKind,
} from "@psytogen/flow";
import { Context, Effect, Fiber, Metric } from "effect";
import type { HealthState } from "./health.js";

export const SECONDS = [
	0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 600,
] as const;

export const METRICS = {
	"psytogen.request.duration": {
		form: "histogram",
		unit: "s",
		labels: ["route", "status"],
		says: "the requests answered, and how long each took",
	},
	"psytogen.refusals": {
		form: "counter",
		unit: "1",
		labels: ["kind"],
		says: "the calls refused by a service, a cap or a pause",
	},
	"psytogen.steps.started": {
		form: "counter",
		unit: "1",
		labels: ["flow"],
		says: "the flows' steps this server's worker began",
	},
	"psytogen.steps.retried": {
		form: "counter",
		unit: "1",
		labels: ["flow"],
		says: "the attempts of a step that failed and were left to another",
	},
	"psytogen.step.duration": {
		form: "histogram",
		unit: "s",
		labels: ["flow", "outcome"],
		says: "the steps that ended, and how long each took, its attempts and their delays counted",
	},
	"psytogen.instances": {
		form: "gauge",
		unit: "1",
		labels: ["flow", "state"],
		says: "the flows' instances not over, in the whole database",
	},
	"psytogen.starts.unanswered": {
		form: "gauge",
		unit: "1",
		labels: [],
		says: "the worker's starts the database has not answered",
	},
	"psytogen.model.calls": {
		form: "counter",
		unit: "1",
		labels: ["flow", "model"],
		says: "the calls to a model that a flow's step recorded, or that a service a surface offers spent on",
	},
	"psytogen.model.tokens": {
		form: "counter",
		unit: "1",
		labels: ["flow", "model", "direction"],
		says: "the tokens those calls used",
	},
	"psytogen.model.credits": {
		form: "counter",
		unit: "1",
		labels: ["flow", "model"],
		says: "what those calls cost, in the project's credits",
	},
	"psytogen.server.state": {
		form: "gauge",
		unit: "1",
		labels: ["server"],
		says: "1 at the state the server is in, 0 at each other",
	},
	"psytogen.database.answer": {
		form: "gauge",
		unit: "s",
		labels: [],
		says: "how long the database last took to answer, as /health asks it",
	},
} as const satisfies Record<
	string,
	{
		readonly form: "counter" | "gauge" | "histogram";
		readonly unit: "1" | "s";
		readonly labels: readonly string[];
		readonly says: string;
	}
>;

export type MetricName = keyof typeof METRICS;
type Labels = (typeof METRICS)[MetricName]["labels"][number];

export const OTHER = "other";

const NO_FLOW = "no flow";

export type RefusedKind = RefusalKind | "too many" | "paused";

const KINDS = {
	forbidden: true,
	"not found": true,
	conflict: true,
	invalid: true,
	unavailable: true,
	"too many": true,
	paused: true,
} as const satisfies Record<RefusedKind, true>;

const SERVER = {
	starting: true,
	ready: true,
	paused: true,
	degraded: true,
	stopping: true,
} as const satisfies Record<HealthState | "stopping", true>;

export type ServerState = keyof typeof SERVER;

export const SERVER_STATES = Object.keys(SERVER) as ServerState[];

export const REFUSED_KINDS = Object.keys(KINDS) as RefusedKind[];

const WORDS: Readonly<Record<Labels, Set<string>>> = {
	route: new Set(),
	status: new Set(["1xx", "2xx", "3xx", "4xx", "5xx"]),
	kind: new Set(REFUSED_KINDS),
	flow: new Set([NO_FLOW]),
	outcome: new Set(["completed", "failed"]),
	state: new Set(OPEN_STATES),
	model: new Set(),
	direction: new Set(["input", "output"]),
	server: new Set(SERVER_STATES),
};

export const nameInMetrics = (
	label: "route" | "flow" | "model",
	names: Iterable<string>,
): void => {
	for (const name of names) WORDS[label].add(name);
};

type Series = {
	readonly with: (
		labels: Readonly<Record<string, string>>,
	) => Metric.Metric<number, unknown>;
	readonly labels: readonly Labels[];
};

type Live = {
	readonly registry: Metric.MetricRegistry;
	readonly context: Context.Context<never>;
	readonly series: Readonly<Record<MetricName, Series>>;
};

let live: Live | undefined;

export const metricsOn = (): boolean => live !== undefined;

const made = (name: MetricName): Series => {
	const { form, unit, labels, says } = METRICS[name];
	const attributes = { unit };
	const metric: Metric.Metric<number, unknown> =
		form === "counter"
			? Metric.counter(name, {
					description: says,
					attributes,
					incremental: true,
				})
			: form === "gauge"
				? Metric.gauge(name, { description: says, attributes })
				: Metric.histogram(name, {
						description: says,
						attributes,
						boundaries: SECONDS,
					});
	return { labels, with: (each) => Metric.withAttributes(metric, each) };
};

export const measureFromNow = (): Metric.MetricRegistry => {
	const registry: Metric.MetricRegistry = new Map();
	live = {
		registry,
		context: Context.make(Metric.MetricRegistry, registry),
		series: Object.fromEntries(
			(Object.keys(METRICS) as MetricName[]).map((name) => [name, made(name)]),
		) as Record<MetricName, Series>,
	};
	return registry;
};

export const measureNoMore = (): void => {
	live = undefined;
};

export const wordOf = (label: Labels, word: string | undefined): string =>
	word !== undefined && WORDS[label].has(word) ? word : OTHER;

export const measure = <N extends MetricName>(
	name: N,
	value: number,
	labels: Readonly<Record<(typeof METRICS)[N]["labels"][number], string>>,
): void => {
	if (live === undefined || !Number.isFinite(value)) return;
	const series = live.series[name];
	const given = labels as Readonly<Record<string, string>>;
	const said = Object.fromEntries(
		series.labels.map((label) => {
			return [label, wordOf(label, given[label])];
		}),
	);
	series.with(said).updateUnsafe(value, live.context);
};

export const countRefusal = (kind: RefusedKind): void =>
	measure("psytogen.refusals", 1, { kind });

type Instances = PostgresStore["sql"];

let instances: Instances | undefined;

export const countInstancesBy = (sql: Instances | undefined): void => {
	instances = sql;
};

type Open = { readonly flow: string; readonly state: string };

const seen = new Map<string, Open>();
let counting = false;

const counted = (sql: Instances): Effect.Effect<void> =>
	Effect.suspend(() => {
		counting = true;
		return sql<Open & { readonly count: number }>`
			SELECT flow, state, count(*)::int AS count FROM instances
			WHERE state = ANY(${[...OPEN_STATES]}) GROUP BY state, flow`;
	}).pipe(
		Effect.tap((rows) =>
			Effect.sync(() => {
				const now = new Map<string, number>();
				for (const { flow: name, state, count } of rows) {
					const flow = wordOf("flow", name);
					const key = `${flow}\n${state}`;
					now.set(key, (now.get(key) ?? 0) + count);
					seen.set(key, { flow, state });
				}
				for (const [key, labels] of seen)
					measure("psytogen.instances", now.get(key) ?? 0, labels);
			}),
		),
		Effect.ignore,
		Effect.ensuring(
			Effect.sync(() => {
				counting = false;
			}),
		),
	);

/** Detached: a query that waits for a connection is not interrupted, and would hold the sender. */
export const countInstances: Effect.Effect<void> = Effect.suspend(() =>
	instances === undefined || counting
		? Effect.void
		: Effect.flatMap(Effect.forkDetach(counted(instances)), (count) =>
				Effect.raceFirst(Fiber.await(count), Effect.sleep(2_000)),
			),
);

const MOST_BEGUN = 10_000;

export function measured(
	store: PostgresStore,
	flows: readonly string[],
): PostgresStore {
	if (!metricsOn()) return store;
	nameInMetrics("flow", flows);
	const begun = new Map<string, number>();
	const read = (
		{ entityId, kind, payload, recordedAt }: Fact,
		beside: readonly Fact[],
	): void => {
		const flow = flows.find((name) => entityOf(entityId, name) !== undefined);
		if (flow === undefined) return;
		const step = `${entityId}\n${String(payload.step)}`;
		const failed = ({ kind: at, entityId: id, payload: of }: Fact) =>
			at === "step_failed" && id === entityId && of.step === payload.step;
		if (kind === "step_started") {
			measure("psytogen.steps.started", 1, { flow });
			const [earliest] = begun.keys();
			if (begun.size >= MOST_BEGUN && earliest !== undefined)
				begun.delete(earliest);
			if (!begun.has(step)) begun.set(step, recordedAt.getTime());
		}
		if (kind === "step_attempted" && !beside.some(failed))
			measure("psytogen.steps.retried", 1, { flow });
		const from = begun.get(step);
		if (
			(kind === "step_completed" || kind === "step_failed") &&
			from !== undefined
		) {
			begun.delete(step);
			measure(
				"psytogen.step.duration",
				Math.max(0, recordedAt.getTime() - from) / 1000,
				{
					flow,
					outcome: kind === "step_failed" ? "failed" : "completed",
				},
			);
		}
		const { cost } = payload as { readonly cost?: unknown };
		if (typeof cost === "object" && cost !== null)
			spent(flow, cost as Readonly<Record<string, unknown>>);
	};
	return {
		...store,
		append: (writes, options) =>
			Effect.tap(store.append(writes, options), (facts) =>
				Effect.sync(() => {
					for (const fact of facts) read(fact, facts);
				}),
			),
	};
}

export const spendCounted = <
	S extends { readonly run: (input: never) => unknown },
	A,
>(
	service: S,
	run: (counted: S) => A,
): A =>
	run(
		metricsOn()
			? {
					...service,
					run: (input: never) =>
						Effect.flatMap(Effect.service(Costs), (costs) =>
							Effect.provideService(
								service.run(input) as Effect.Effect<unknown, unknown, Costs>,
								Costs,
								{
									spend: (cost) => {
										costs.spend(cost);
										spent(NO_FLOW, { ...cost });
									},
								},
							),
						),
				}
			: service,
	);

const spent = (flow: string, cost: Readonly<Record<string, unknown>>): void => {
	const labels = { flow, model: String(cost.model) };
	const count = (value: unknown) => (typeof value === "number" ? value : 0);
	measure("psytogen.model.calls", 1, labels);
	measure("psytogen.model.tokens", count(cost.input), {
		...labels,
		direction: "input",
	});
	measure("psytogen.model.tokens", count(cost.output), {
		...labels,
		direction: "output",
	});
	measure("psytogen.model.credits", count(cost.credits), labels);
};
