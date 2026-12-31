import { Config, ConfigProvider, Effect, Exit } from "effect";
import * as settings from "./env.ts";
import { inUse, keysNeeded } from "./env.ts";

const SETTINGS: [string, Config.Config<unknown>][] = [];

for (const [name, value] of Object.entries(settings)) {
	if (Config.isConfig(value))
		SETTINGS.push([name, value as Config.Config<unknown>]);
}

const hostHolding = (held: readonly string[]) =>
	ConfigProvider.make(([name]) =>
		held.includes(`${name}`)
			? Effect.fail(new ConfigProvider.SourceError({ message: "not read" }))
			: Effect.succeed(undefined),
	);

export function settingsMissing(held: readonly string[]): string[] {
	const host = hostHolding(held);
	const needed = SETTINGS.flatMap(([name, value]) =>
		inUse(value, host) && Exit.isFailure(Effect.runSyncExit(value.parse(host)))
			? [name]
			: [],
	);
	return [...needed, ...keysNeeded()].filter((name) => !held.includes(name));
}
