export interface Purge {
	purge(paths: readonly string[]): Promise<void>;
}

export const noPurge: Purge = {
	purge: async () => {},
};

export async function purgePaths(
	purge: Purge,
	paths: readonly string[],
): Promise<void> {
	const unique = [...new Set(paths)];
	if (unique.length === 0) return;
	try {
		await purge.purge(unique);
	} catch (error) {
		console.error(
			`purge failed: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}
