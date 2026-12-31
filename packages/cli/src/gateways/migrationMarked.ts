import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { prismaMigrate, refusedBy } from "../prisma.js";
import { oneLine } from "../text.js";

export const migrationMarked = gateway(
	(service: string, databaseUrl: string, name: string) =>
		Effect.flatMap(
			prismaMigrate(service, databaseUrl, ["resolve", "--rolled-back", name]),
			({ ok, said }) =>
				ok
					? Effect.void
					: refusedBy(
							said,
							databaseUrl,
							`cannot mark the migration ${oneLine(name)} rolled back`,
						),
		),
	{ sends: true, reaches: "Prisma" },
);
