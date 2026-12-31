import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { type DatabaseMigrations, migrationsIn } from "../plan.js";
import { prismaMigrate, refusedBy } from "../prisma.js";

const NONE: DatabaseMigrations = { toApply: [], failed: [] };

export const migrationsPending = gateway(
	(service: string, databaseUrl: string) =>
		Effect.flatMap(
			prismaMigrate(service, databaseUrl, ["status"]),
			({ ok, said }) => {
				const read = ok ? NONE : migrationsIn(said);
				return read === undefined
					? refusedBy(
							said,
							databaseUrl,
							"cannot read the database's migrations",
						)
					: Effect.succeed(read);
			},
		),
	{ sends: false, reaches: "Prisma" },
);
