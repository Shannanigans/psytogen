import { stopOnSignal } from "@psytogen/runtime";
import { Effect } from "effect";
import { telemetry } from "../../modules/Journal/gateways/telemetry.ts";
import {
	checkStart,
	DATABASE_URL,
	HOST,
	listeningOn,
	loadEnv,
	PORT,
	readConfig,
	requireAddress,
	requireEnvironment,
	SITE_ORIGIN,
	// psytogen:env-imports
} from "../../providers/env/env.ts";
import { mountStore, storeOpenFailure } from "../../providers/offers/offers.ts";
import { registrations } from "../worker/registrations.ts";
import { mountWorker } from "../worker/worker.ts";
// psytogen:start-imports
import { buildApp } from "./app.ts";

const { port, host, url } = await checkStart(async () => {
	requireEnvironment();
	loadEnv();
	const address = readConfig(DATABASE_URL);
	requireAddress(address);
	await Effect.runPromise(telemetry());
	readConfig(SITE_ORIGIN);
	// psytogen:start
	return { port: readConfig(PORT), host: readConfig(HOST), url: address };
});

const app = buildApp();
const stopping = stopOnSignal(app);
try {
	await mountStore(registrations, {
		url,
		sessions: false,
		closing: (stop) => app.addHook("onClose", stop),
		stopping,
		close: () => app.close(),
		worker: mountWorker,
		// psytogen:worker
	});
} catch (error) {
	await new Promise<void>((written) => {
		process.stderr.write(`${storeOpenFailure(error)}\n`, () => written());
	});
	process.exit(1);
}
await app.listen({ port, host });
const address = listeningOn(app.server.address());
process.stdout.write(`site server listening on ${address}\n`);
