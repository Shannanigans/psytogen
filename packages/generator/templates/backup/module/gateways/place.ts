import { gateway, type Refusal } from "@psytogen/flow";
import { Effect } from "effect";
import { DATABASE_URL, readConfig } from "../../../providers/env/env.ts";
import { type Placed, putInPlace } from "../beside.ts";
import { backupFailed, type Restored } from "../ports/backup.ts";
import { said } from "../said.ts";

export const place = gateway(
	(restored: Restored): Effect.Effect<Placed, Refusal> =>
		Effect.tryPromise({
			try: async () =>
				"beside" in restored
					? putInPlace(readConfig(DATABASE_URL), restored.beside)
					: { left: [] },
			catch: said,
		}).pipe(
			Effect.catch((why) =>
				backupFailed("the restored database was not put in place", why),
			),
		),
	{ sends: false, reaches: "the database server" },
);
