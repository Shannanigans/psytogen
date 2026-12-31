import { type PostgresStore, repository } from "@psytogen/flow";
import type { Rebuild, Registration } from "@psytogen/runtime";
import { rebuildIn } from "../Journal/rebuild.ts";
import { deps } from "./deps.ts";
import * as facts from "./facts.ts";
import { definition as orderFulfil } from "./flows/fulfil.ts";
import { followOrderFeed, rebuildOrderFeed } from "./readModels/orderFeed.ts";
import { rebuildOrderSnapshot } from "./readModels/orderSnapshot.ts";
import {
	projectOrderSummary,
	rebuildOrderSummary,
} from "./readModels/orderSummary.ts";
// psytogen:registration-imports

export const rebuilds: Record<string, Rebuild> = {
	orderSummary: {
		...rebuildOrderSummary,
		clear(sql: PostgresStore["sql"], ids) {
			return sql`DELETE FROM "order_summary" WHERE ${sql.in("id", ids)}`;
		},
	},
	orderFeed: {
		...rebuildOrderFeed,
		clear(sql: PostgresStore["sql"], ids) {
			return sql`DELETE FROM "order_feed" WHERE ${sql.in("id", ids)}`;
		},
	},
	orderSnapshot: {
		...rebuildOrderSnapshot,
		clear(sql: PostgresStore["sql"], ids) {
			return sql`DELETE FROM "order_snapshot" WHERE ${sql.in("id", ids)}`;
		},
	},
	// psytogen:rebuilds
};

export const registration: Registration = {
	flows: [
		orderFulfil(deps),
		// psytogen:flows
	],
	inline: [
		projectOrderSummary,
		// psytogen:projections
	],
	followers: [
		followOrderFeed,
		// psytogen:followers
	],
	rebuilds,
	tables: [
		"order_summary",
		"order_feed",
		"order_snapshot",
		// psytogen:derived-tables
	],
	facts,
	// psytogen:facts
};

export const rebuildOf = repository((name: string) =>
	rebuildIn(rebuilds, name),
);
// psytogen:repositories
