// Imports no package of Psytogen: it must load beside one of another build.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Installed {
	readonly name: string;
	readonly version: string;
	readonly build: string | undefined;
}

const LOADED = [
	"@psytogen/flow",
	"@psytogen/generator",
	"@psytogen/mapper",
	"@psytogen/observatory",
	"@psytogen/runtime",
] as const;

function installedAt(directory: string, name: string): Installed {
	const json = JSON.parse(
		readFileSync(join(directory, "package.json"), "utf8"),
	) as { version?: unknown; psytogenBuild?: unknown };
	return {
		name,
		version: String(json.version),
		build:
			typeof json.psytogenBuild === "string" ? json.psytogenBuild : undefined,
	};
}

export function mixedInstall(
	cli: Installed,
	loaded: readonly Installed[],
): string | undefined {
	if (cli.build === undefined) return undefined;
	const others = loaded.filter((one) => one.build !== cli.build);
	if (others.length === 0) return undefined;
	const names = others.map((one) => `${one.name} ${one.version}`);
	return `node_modules holds more than one build of Psytogen: ${names.join(", ")} ${others.length === 1 ? "is" : "are"} not of the build of ${cli.name} ${cli.version}; remove node_modules, then pnpm install`;
}

export function mixedInstallHere(): string | undefined {
	return mixedInstall(
		installedAt(
			dirname(dirname(fileURLToPath(import.meta.url))),
			"@psytogen/cli",
		),
		LOADED.map((name) =>
			installedAt(
				dirname(dirname(fileURLToPath(import.meta.resolve(name)))),
				name,
			),
		),
	);
}
