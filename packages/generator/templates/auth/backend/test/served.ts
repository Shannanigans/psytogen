import type { LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterEach, vi } from "vitest";
import { createAuth } from "../src/modules/Auth/auth.ts";
import { callerStatement } from "../src/modules/Auth/repository.ts";
import { prismaClient } from "../src/providers/database/client.ts";
import { mountStore } from "../src/providers/offers/offers.ts";
import { buildApp } from "../src/wiring/server/app.ts";
import { registrations } from "../src/wiring/worker/registrations.ts";
import { endPool, withTestDatabase } from "./database.ts";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

let visitors = 0;

export type Served = {
	readonly post: (
		path: string,
		payload: object,
		headers?: Record<string, string>,
		from?: string,
	) => Promise<LightMyRequestResponse>;
	readonly app: ReturnType<typeof buildApp>;
	readonly auth: ReturnType<typeof createAuth>;
	readonly pool: pg.Pool;
};

export const served = (run: (server: Served) => Promise<void>) =>
	withTestDatabase(async (connectionString) => {
		const pool = new pg.Pool({ connectionString });
		const auth = createAuth(prismaClient(pool));
		const app = buildApp(auth);
		await mountStore(registrations, {
			url: connectionString,
			sessions: true,
			callerStatement,
			closing: (stop) => app.addHook("onClose", stop),
			close: () => app.close(),
		});
		try {
			await run({
				post: (path, payload, headers = {}, from) => {
					visitors += 1;
					return app.inject({
						method: "POST",
						url: `/api/auth/${path}`,
						remoteAddress: from ?? `198.51.100.${visitors}`,
						headers,
						payload,
					});
				},
				app,
				auth,
				pool,
			});
		} finally {
			await app.close();
			await endPool(pool);
		}
	});

export const printed = () => {
	const written = vi.spyOn(process.stdout, "write").mockReturnValue(true);
	return () =>
		written.mock.calls
			.map(([text]) => String(text))
			.filter((text) => text.startsWith("mail: "));
};

export const linkIn = (mail: string | undefined): URL =>
	new URL(/https?:\S+/.exec(mail ?? "")?.[0] ?? "");
