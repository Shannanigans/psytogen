import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { regularText } from "../regular-text.js";

export const migrationsRead = gateway(
	(service: string, names: readonly string[]) =>
		Effect.sync(() => {
			const kept = join(service, "prisma/migrations");
			const sqlOf = (name: string) => join(kept, name, "migration.sql");
			return {
				written: existsSync(kept)
					? readdirSync(kept).filter((name) => existsSync(sqlOf(name)))
					: [],
				texts: names.map((name) => ({
					name,
					sql: regularText(sqlOf(name), "followed") ?? "",
				})),
			};
		}),
	{ sends: false, reaches: "the file system" },
);
