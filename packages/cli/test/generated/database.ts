import {
	DEVELOPMENT_BUCKET,
	DEVELOPMENT_STORE_KEY,
	DEVELOPMENT_STORE_SECRET,
} from "@psytogen/generator";
import { offersExtension } from "../../../flow/test/database.js";

export const GENERATED_DATABASE =
	"postgres://postgres:postgres@localhost:5433/postgres";

export const generatedServer = (): string =>
	process.env.GENERATED_DATABASE_URL ?? GENERATED_DATABASE;

export const GENERATED_STORAGE = "http://127.0.0.1:3910";

export const generatedStorage = (): Record<string, string> => ({
	S3_ENDPOINT: process.env.GENERATED_S3_ENDPOINT ?? GENERATED_STORAGE,
	S3_REGION: "garage",
	S3_BUCKET: DEVELOPMENT_BUCKET,
	S3_ACCESS_KEY_ID: DEVELOPMENT_STORE_KEY,
	S3_SECRET_ACCESS_KEY: DEVELOPMENT_STORE_SECRET,
});

export async function requireStorage(): Promise<void> {
	const endpoint = generatedStorage().S3_ENDPOINT as string;
	try {
		await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
	} catch (error) {
		const { cause } = error as { cause?: { code?: string } };
		throw new Error(
			`pnpm test:generated needs compose.yaml's service storage at ${new URL(endpoint).host} (docker compose up -d --wait storage): ${cause?.code ?? (error as Error).name}`,
		);
	}
}

export async function requirePgvector(
	command = "pnpm test:generated",
): Promise<void> {
	const admin = generatedServer();
	const at = new URL(admin);
	const where = `${at.hostname}:${at.port || "5432"}`;
	let offered: boolean;
	try {
		offered = await offersExtension(admin, "vector");
	} catch (error) {
		const { code, message } = error as { code?: string; message?: string };
		throw new Error(
			`${command} needs compose.yaml's service pgvector at ${where} (docker compose up -d --wait pgvector): ${code ?? message ?? String(error)}`,
		);
	}
	if (!offered)
		throw new Error(
			`${command} needs compose.yaml's service pgvector; the server at ${where} offers no vector extension`,
		);
}
