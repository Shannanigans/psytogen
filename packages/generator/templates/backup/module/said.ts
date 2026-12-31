export class BackupError extends Error {}

/** What `error` may say in a log: our own words, else its code or name, since a database's message can quote a row. */
export function said(error: unknown): string {
	if (error instanceof BackupError) return error.message;
	const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
	return `it failed with ${typeof code === "string" ? code : typeof name === "string" ? name : "an error"}`;
}
