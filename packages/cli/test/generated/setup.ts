import { dropIdleDatabases } from "../../../flow/test/setup.js";
import {
	generatedServer,
	requirePgvector,
	requireStorage,
} from "./database.js";

export default async function setup(): Promise<void> {
	try {
		await requirePgvector();
		await requireStorage();
	} catch (error) {
		process.stderr.write(`${(error as Error).message}\n`);
		process.exit(1);
	}
	await dropIdleDatabases(generatedServer());
}
