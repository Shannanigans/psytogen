import { requirePgvector } from "../generated/database.js";

export default async function setup(): Promise<void> {
	try {
		await requirePgvector("pnpm test:integrated");
	} catch (error) {
		process.stderr.write(`${(error as Error).message}\n`);
		process.exit(1);
	}
}
