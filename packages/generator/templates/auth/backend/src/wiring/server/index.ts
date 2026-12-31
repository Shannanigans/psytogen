import { stopOnSignal } from "@psytogen/runtime";
import { Effect } from "effect";
import {
	authProblem,
	createAuth,
	requireAuthConfig,
	tellOfUnproved,
} from "../../modules/Auth/auth.ts";
import { useSignInLibrary } from "../../modules/Auth/library.ts";
import { callerStatement } from "../../modules/Auth/repository.ts";
import { telemetry } from "../../modules/Journal/gateways/telemetry.ts";
import { requireMigrations } from "../../modules/Journal/migrations.ts";
import { databasePool, prismaClient } from "../../providers/database/client.ts";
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
	// psytogen:env-imports
} from "../../providers/env/env.ts";
import { mountStore, storeOpenFailure } from "../../providers/offers/offers.ts";
import { registrations } from "../worker/registrations.ts";
// psytogen:start-imports
import { buildApp } from "./app.ts";

const { port, host, url } = await checkStart(async () => {
	requireEnvironment();
	loadEnv();
	const address = readConfig(DATABASE_URL);
	requireAddress(address);
	await requireAuthConfig();
	await Effect.runPromise(telemetry());
	// psytogen:start
	return { port: readConfig(PORT), host: readConfig(HOST), url: address };
});

const pool = databasePool(url);
await requireMigrations(pool, url);
const auth = createAuth(prismaClient(pool));
const problem = await authProblem(auth);
if (problem !== undefined) {
	await new Promise<void>((written) => {
		process.stderr.write(`auth: ${problem}\n`, () => written());
	});
	await pool.end();
	process.exit(1);
}
useSignInLibrary(() => auth, "credentials");
const app = buildApp(auth);
const stopping = stopOnSignal(app);
app.addHook("onClose", () => pool.end());
try {
	await mountStore(registrations, {
		url,
		sessions: true,
		callerStatement,
		closing: (stop) => app.addHook("onClose", stop),
		stopping,
		close: () => app.close(),
		// psytogen:worker
	});
	await tellOfUnproved();
} catch (error) {
	await new Promise<void>((written) => {
		process.stderr.write(`${storeOpenFailure(error)}\n`, () => written());
	});
	await pool.end();
	process.exit(1);
}
await app.listen({ port, host });
const address = listeningOn(app.server.address());
process.stdout.write(`{{name}} server listening on ${address}\n`);
