import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const REFERENCE_DIRECTORY = fileURLToPath(
	new URL("../reference/", import.meta.url),
);

const unread = (path: string): Error =>
	new Error(
		`the reference cannot be read: ${join(REFERENCE_DIRECTORY, path)} is missing or unreadable`,
	);

export function referenceText(path: string): string {
	try {
		return readFileSync(join(REFERENCE_DIRECTORY, path), "utf8");
	} catch {
		throw unread(path);
	}
}

export function topicNames(): string[] {
	try {
		return readdirSync(join(REFERENCE_DIRECTORY, "topics"), {
			withFileTypes: true,
		})
			.filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
			.map((entry) => entry.name)
			.sort()
			.map((name) => name.slice(0, -".md".length));
	} catch {
		throw unread("topics");
	}
}
