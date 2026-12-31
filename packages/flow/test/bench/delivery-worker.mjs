import {
	deliveryFlow,
	gateway,
	postgresStore,
	runWorker,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";

const [url, name, killAt] = process.argv.slice(2);
const client = new pg.Client({ connectionString: url });
await client.connect();

const mail = gateway(
	(delivery) =>
		Effect.promise(async () => {
			await client.query(
				"INSERT INTO outside_calls (key, worker) VALUES ($1, $2)",
				[delivery.key, name],
			);
			await client.query(
				"INSERT INTO outside_received (key) VALUES ($1) ON CONFLICT DO NOTHING",
				[delivery.key],
			);
			if (Number(killAt) > 0 && delivery.key.endsWith(`@${killAt}`)) {
				process.kill(process.pid, "SIGKILL");
			}
			return { id: delivery.key };
		}),
	{ sends: true, reaches: "mail" },
);

await Effect.runPromise(
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(url);
			yield* runWorker({
				store,
				worker: name,
				flows: [
					deliveryFlow("Mail.send", mail, {
						waits: { retry: { answer: "anyone" } },
					}),
				],
			});
		}),
	),
);
