import { join } from "node:path";
import { parseEnv } from "node:util";
import { nonBlank } from "@psytogen/flow";
import { requiredTables } from "@psytogen/flow/schema";
import type { Manifest } from "@psytogen/mapper";
import { regularText } from "./regular-text.js";

export function hasJournal(manifest: Manifest): boolean {
	return manifest.stores.some((store) =>
		store.tables.some((table) => table.name === requiredTables.facts.name),
	);
}

export function projectDatabase(root: string): string | undefined {
	const text = regularText(join(root, ".env"), "followed");
	return text === undefined ? undefined : nonBlank(parseEnv(text).DATABASE_URL);
}

export async function journalUrl(sources: {
	flag: string | undefined;
	shell: string | undefined;
	file: () => string | undefined | Promise<string | undefined>;
}): Promise<string | undefined> {
	return sources.flag !== undefined
		? nonBlank(sources.flag)
		: (nonBlank(sources.shell) ?? nonBlank(await sources.file()));
}
