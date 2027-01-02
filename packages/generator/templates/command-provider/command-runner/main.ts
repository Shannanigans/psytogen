import { Effect } from "effect";
import {
	checkStart,
	DATABASE_URL,
	describeDatabase,
	loadEnv,
	readConfig,
	requireAddress,
} from "../../providers/env/env.ts";
import { openStore } from "../../providers/offers/offers.ts";
import { registrations } from "../worker/registrations.ts";
import { commands, runCommand, runsACommand, started } from "./commands.ts";

const argv = process.argv.slice(2);
if (!runsACommand(argv, commands, false)) {
	process.exitCode = await runCommand(argv, {
		stdout: process.stdout,
		stderr: process.stderr,
	});
} else {
	const url = await checkStart(() => {
		loadEnv();
		const address = readConfig(DATABASE_URL);
		requireAddress(address);
		return address;
	});
	process.stderr.write(`command: using ${describeDatabase(url)}\n`);
	process.exitCode = await started(process.stderr, () =>
		Effect.runPromise(
			Effect.scoped(
				Effect.flatMap(openStore(url, registrations), ({ store, flows }) =>
					Effect.promise(() =>
						runCommand(argv, {
							stdout: process.stdout,
							stderr: process.stderr,
							store,
							flows,
						}),
					),
				),
			),
		),
	);
}
