import type {
	AnyFlow,
	FeedReader,
	MarkedFacts,
	PostgresStore,
	Projection,
	ReadModelRebuild,
} from "@psytogen/flow";
import type { Gate, Ungated } from "./gate.js";
import type { HealthCheck } from "./module-health.js";

export type Sql = PostgresStore["sql"];

export type Rebuild = ReadModelRebuild;

export type Facts = MarkedFacts & {
	readonly entityId?: (id: string) => string;
};

export type Listed = {
	readonly flows: readonly AnyFlow[];
	readonly facts?: Facts;
};

export interface Registration {
	readonly flows: readonly AnyFlow[];
	readonly inline: readonly ((sql: Sql) => Projection)[];
	readonly followers: readonly FeedReader[];
	readonly tables: readonly string[];
	readonly rebuilds: Readonly<Record<string, Rebuild>>;
	readonly standing?: readonly string[];
	readonly gate?: Gate;
	readonly ungated?: readonly Ungated[];
	readonly verify?: (registrations: readonly Listed[]) => void;
	readonly health?: Readonly<Record<string, HealthCheck>>;
	readonly facts?: Facts;
}
