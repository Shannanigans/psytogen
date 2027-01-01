import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { parseEnv } from "node:util";
import {
	connectionStringProblem,
	environmentConfigProvider,
} from "@psytogen/flow";
import { Config, Effect, Exit, Option, Redacted } from "effect";

const COMPOSE_PORT = "20963";
const NAME = "site";

const COMPOSE_DATABASE = `postgres://postgres:postgres@localhost:${COMPOSE_PORT}/${NAME}`;

export function loadEnv(
	file: URL = new URL("../../../../.env", import.meta.url),
): boolean {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return false;
	}
	for (const [key, value] of Object.entries(parseEnv(text))) {
		if (key !== "NODE_ENV" && configValue(key) === undefined) {
			process.env[key] = value;
		}
	}
	return true;
}

const ENVIRONMENTS = ["development", "test", "production"] as const;

export type Environment = (typeof ENVIRONMENTS)[number];

function named(): Environment | undefined {
	return ENVIRONMENTS.find((each) => each === process.env.NODE_ENV);
}

export function environment(): Environment {
	return named() ?? "production";
}

function said(): string {
	const value = process.env.NODE_ENV;
	return `NODE_ENV is ${value === undefined ? "unset" : JSON.stringify(value)}`;
}

export function environmentNamed(): string {
	return `${said()}${named() === undefined ? ", read as production" : ""}`;
}

export function requireEnvironment(): void {
	if (named() !== undefined) return;
	throw new Error(
		`${said()}: a server starts only under NODE_ENV=development, test or production, named exactly by its shell and never by .env, since React and other libraries read it as they are imported and run their development builds under anything but production; next: pnpm dev or pnpm start, which set it`,
	);
}

function configValue(name: string): string | undefined {
	return Option.getOrUndefined(
		Effect.runSync(
			Config.option(Config.String(name)).parse(environmentConfigProvider),
		),
	);
}

export function setForALibrary(names: readonly string[]): string[] {
	return names.filter((name) => Boolean(process.env[name]));
}

export function environmentPassedOn(database?: Redacted.Redacted<string>) {
	const passed = { ...process.env, _: undefined };
	return database === undefined
		? passed
		: { ...passed, DATABASE_URL: Redacted.value(database) };
}

const FALLING_BACK: Config.Config<unknown>[] = [];

const NEEDED: (() => readonly string[])[] = [];

export function needs(names: () => readonly string[]): void {
	NEEDED.push(names);
}

export function keysNeeded(): string[] {
	return [...new Set(NEEDED.flatMap((names) => names()))];
}

export function keysUnset(): string[] {
	return environment() === "development"
		? []
		: keysNeeded().filter((name) => configValue(name) === undefined);
}

function inDevelopment<A>(value: Config.Config<A>) {
	return (config: Config.Config<A>): Config.Config<A> => {
		const read = Config.option(config).pipe(
			Config.flatMap((given) =>
				Option.isSome(given)
					? Config.succeed(given.value)
					: environment() === "development"
						? value
						: config,
			),
		);
		FALLING_BACK.push(read);
		return read;
	};
}

type Setting = Config.Config<unknown>;

const READ_BY = new Map<
	Setting,
	{ readonly chosen: Config.Config<string>; readonly adapter: string }
>();

/** For a setting that one adapter alone reads: a deploy asks for it unless another is chosen. */
export function readBy(chosen: Config.Config<string>, adapter: string) {
	return <A>(config: Config.Config<A>): Config.Config<A> => {
		READ_BY.set(config, { chosen, adapter });
		return config;
	};
}

export function adaptersNamed(): string[] {
	return [...READ_BY.values()].map(({ adapter }) => adapter);
}

export function inUse(
	config: Setting,
	from = environmentConfigProvider,
): boolean {
	const by = READ_BY.get(config);
	if (by === undefined) return true;
	const chosen = Effect.runSyncExit(by.chosen.parse(from));
	return Exit.isFailure(chosen) || chosen.value === by.adapter;
}

export const DATABASE_URL = Config.Redacted("DATABASE_URL").pipe(
	inDevelopment(Config.succeed(Redacted.make(COMPOSE_DATABASE))),
);
export const PORT = Config.Port("PORT").pipe(Config.withDefault(3000));
export const HOST = Config.String("HOST").pipe(
	Config.withDefault("127.0.0.1"),
	// For localhost Fastify opens a second server, which a stop would not see.
	Config.map((host) => (host === "localhost" ? "127.0.0.1" : host)),
);
export const TRUST_PROXY = Config.String("TRUST_PROXY").pipe(
	Config.withDefault("false"),
);
export const OTEL_EXPORTER_OTLP_ENDPOINT = Config.option(
	Config.URL("OTEL_EXPORTER_OTLP_ENDPOINT"),
);
export const OTEL_EXPORTER_OTLP_HEADERS = Config.option(
	Config.Redacted("OTEL_EXPORTER_OTLP_HEADERS"),
);
export const OTEL_EXPORTER_OTLP_TRACES_ENDPOINT = Config.option(
	Config.URL("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"),
);
export const OTEL_TRACES_SAMPLER_ARG = Config.option(
	Config.Number("OTEL_TRACES_SAMPLER_ARG"),
);
export const WORKER = Config.String("WORKER").pipe(
	Config.withDefault(`server-${process.pid}`),
);
export const DEPLOY = Config.String("DEPLOY").pipe(
	Config.withDefault("railway"),
);
export const MAILING_LIST_MAIL = Config.String("MAILING_LIST_MAIL").pipe(
	inDevelopment(Config.succeed("development")),
);
// psytogen:config
const DEVELOPMENT_SECRET = "development-alone-signs-links-by-this";
/** Signs the links the list's mails carry: changed, every link mailed before it is refused. */
export const MAILING_LIST_SECRET = Config.Redacted("MAILING_LIST_SECRET").pipe(
	inDevelopment(Config.succeed(Redacted.make(DEVELOPMENT_SECRET))),
);
export function isDevelopmentSecret(held: string): boolean {
	return held === DEVELOPMENT_SECRET;
}
export const SITE_ORIGIN = Config.URL("SITE_ORIGIN").pipe(
	inDevelopment(
		PORT.pipe(Config.map((port) => new URL(`http://127.0.0.1:${port}`))),
	),
);
export const RESEND_API_KEY = Config.Redacted("RESEND_API_KEY").pipe(
	readBy(MAILING_LIST_MAIL, "resend"),
);
export const MAIL_FROM = Config.String("MAIL_FROM").pipe(
	readBy(MAILING_LIST_MAIL, "resend"),
);

export function readConfig<A>(value: Config.Config<A>): A {
	try {
		return Effect.runSync(value.parse(environmentConfigProvider));
	} catch (error) {
		throw new Error(configLine(error));
	}
}

function failedOn(error: unknown): string | undefined {
	if (
		!(error instanceof Config.ConfigError) ||
		error.cause._tag !== "SchemaError" ||
		error.cause.issue._tag !== "Pointer"
	) {
		return undefined;
	}
	return error.cause.issue.path.map(String).join("_");
}

function configLine(error: unknown): string {
	const name = failedOn(error);
	if (name === undefined || !(error instanceof Config.ConfigError)) {
		return String(error);
	}
	if (configValue(name) === undefined) return unset(name);
	return `${name} is set but not read: ${error.cause.message.split("\n")[0]}; next: correct it (.env.example names each)`;
}

function unsetIn(config: Config.Config<unknown>): string[] {
	try {
		Effect.runSync(config.parse(environmentConfigProvider));
		return [];
	} catch (error) {
		const name = failedOn(error);
		return name !== undefined && configValue(name) === undefined ? [name] : [];
	}
}

function listed(names: readonly string[]): string {
	return names.length < 3
		? names.join(" and ")
		: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function unset(name: string): string {
	const test = environment() === "test";
	const falling = test
		? []
		: [...FALLING_BACK.flatMap(unsetIn), ...keysUnset()];
	const names = [...new Set([...falling, name])];
	const each = names.length === 1 ? "it" : "each";
	const said = `${listed(names)} ${names.length === 1 ? "is" : "are"} not set. Set ${each} in .env (.env.example names ${each}).`;
	return falling.includes(name)
		? `${said} To run on development values instead, set NODE_ENV=development in the shell, as pnpm dev does; .env does not set it.`
		: said;
}

export async function checkStart<A>(check: () => A | Promise<A>): Promise<A> {
	try {
		return await check();
	} catch (error) {
		const line =
			(error instanceof Error ? error.message : String(error)).split("\n")[0] ??
			"";
		await new Promise<void>((written) => {
			process.stderr.write(`${line}\n`, () => written());
		});
		process.exit(1);
	}
}

export function requireAddress(url: Redacted.Redacted<string>): void {
	const problem = connectionStringProblem(url);
	if (problem === undefined) return;
	throw new Error(`database: DATABASE_URL is refused: ${problem}`);
}

export function describeDatabase(url: Redacted.Redacted<string>): string {
	if (connectionStringProblem(url) !== undefined) {
		return "the database DATABASE_URL names";
	}
	try {
		const at = new URL(Redacted.value(url));
		const name = decodeURIComponent(at.pathname.slice(1));
		return `the database ${name} on ${at.hostname}:${at.port || "5432"}`;
	} catch {
		return "the database DATABASE_URL names";
	}
}

export function trustProxy(): boolean | string {
	const value = readConfig(TRUST_PROXY);
	if (value === "false") return false;
	if (value === "true") return true;
	return value;
}

export function listeningOn(bound: AddressInfo | string | null): string {
	if (bound === null || typeof bound === "string") return String(bound);
	const host = bound.family === "IPv6" ? `[${bound.address}]` : bound.address;
	return `http://${host}:${bound.port}`;
}
