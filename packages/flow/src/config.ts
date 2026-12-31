import { Config, ConfigProvider, Effect, Option } from "effect";

export const nonBlank = (value: string | undefined): string | undefined =>
	value === undefined || value.trim() === "" ? undefined : value;

export const environmentConfigProvider: ConfigProvider.ConfigProvider =
	ConfigProvider.make((path) =>
		Effect.sync(() => {
			const value = nonBlank(process.env[path.join("_")]);
			return value === undefined ? undefined : ConfigProvider.makeValue(value);
		}),
	);

export const configOf = (name: string): string | undefined =>
	Option.getOrUndefined(
		Effect.runSync(
			Config.option(Config.String(name)).parse(environmentConfigProvider),
		),
	);
