import { JournalStore } from "@psytogen/flow";
import { Effect } from "effect";
import { type Auth, createAuth } from "../../modules/Auth/auth.ts";
import { useSignInLibrary } from "../../modules/Auth/library.ts";
import { callerStatement, userOf } from "../../modules/Auth/repository.ts";
import { prismaClient } from "../../providers/database/client.ts";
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
if (!runsACommand(argv)) {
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
	let prisma: ReturnType<typeof prismaClient> | undefined;
	let auth: Auth | undefined;
	try {
		process.exitCode = await started(process.stderr, () =>
			Effect.runPromise(
				Effect.scoped(
					Effect.flatMap(
						openStore(url, registrations, { callerStatement }),
						({ raw, store, flows }) => {
							useSignInLibrary(() => {
								prisma ??= prismaClient(url);
								auth ??= createAuth(prisma);
								return auth;
							});
							return Effect.promise(() =>
								runCommand(
									argv,
									{
										stdout: process.stdout,
										stderr: process.stderr,
										store,
										flows,
									},
									commands,
									(id) =>
										Effect.runPromise(
											userOf(id).pipe(Effect.provideService(JournalStore, raw)),
										),
								),
							);
						},
					),
				),
			),
		);
	} finally {
		await prisma?.$disconnect();
	}
}
