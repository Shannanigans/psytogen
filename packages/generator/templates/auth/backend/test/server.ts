import pg from "pg";
import { createAuth } from "../src/modules/Auth/auth.ts";
import { prismaClient } from "../src/providers/database/client.ts";
import { buildApp } from "../src/wiring/server/app.ts";

export function testApp() {
	const pool = new pg.Pool();
	const app = buildApp(
		createAuth(prismaClient(pool), { validateSchema: false }),
	);
	app.addHook("onClose", async () => {
		await pool.end();
	});
	return app;
}
