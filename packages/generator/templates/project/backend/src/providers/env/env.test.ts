import { globSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { Config, ConfigProvider, Effect, Redacted } from "effect";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
	adaptersNamed,
	checkStart,
	DATABASE_URL,
	type Environment,
	environment,
	HOST,
	inUse,
	listeningOn,
	loadEnv,
	PORT,
	readBy,
	readConfig,
	requireAddress,
	requireEnvironment,
	setForALibrary,
	trustProxy,
} from "./env.ts";

const NAMED = adaptersNamed();
const COMPOSE_PORT = "{{port}}";
const NAME = "{{database}}";
const COMPOSE = `postgres://postgres:postgres@localhost:${COMPOSE_PORT}/${NAME}`;
const SET = "postgres://db.example/app";

afterEach(() => vi.unstubAllEnvs());

const CASES: ReadonlyArray<
	readonly [
		nodeEnv: string | undefined,
		url: string | undefined,
		readAs: Environment,
		answer: string,
		mistakeCaught: string,
	]
> = [
	[
		"development",
		undefined,
		"development",
		COMPOSE,
		"pnpm dev refused for want of a value",
	],
	[
		"development",
		SET,
		"development",
		SET,
		"the development value chosen over one set",
	],
	[
		"production",
		SET,
		"production",
		SET,
		"a value set refused outside development",
	],
	["production", "  ", "production", "refused", "a blank value taken as set"],
	[
		"test",
		undefined,
		"test",
		"refused",
		"a test run given development's values",
	],
	[
		undefined,
		undefined,
		"production",
		"refused",
		"an unset NODE_ENV given development's values, as before",
	],
	[
		"prodution",
		undefined,
		"production",
		"refused",
		"a misspelt NODE_ENV read as anything but production",
	],
	[
		"Development",
		undefined,
		"production",
		"refused",
		"development matched in any case",
	],
];

test.each(CASES)(
	"NODE_ENV %j, DATABASE_URL %j: %s, %s; else %s",
	(mode, url, state, answer) => {
		vi.stubEnv("NODE_ENV", mode);
		vi.stubEnv("DATABASE_URL", url);
		expect(environment()).toBe(state);
		const read = () => Redacted.value(readConfig(DATABASE_URL));
		if (answer === "refused") {
			expect(read).toThrow(/^DATABASE_URL\b[^.]* not set\. Set /);
		} else {
			expect(read()).toBe(answer);
		}
	},
);

const FALLBACK =
	" To run on development values instead, set NODE_ENV=development in the shell, as pnpm dev does; .env does not set it.";

test("every unset variable is named at once, then what to set, then the development fallback where each listed has one", () => {
	vi.stubEnv("DATABASE_URL", undefined);
	vi.stubEnv("PSYTOGEN_NO_FALLBACK", undefined);
	const none = Config.String("PSYTOGEN_NO_FALLBACK");
	const line = (read: () => unknown) => {
		try {
			read();
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
		return "";
	};
	for (const mode of [undefined, "production"]) {
		vi.stubEnv("NODE_ENV", mode);
		const said = line(() => readConfig(DATABASE_URL));
		expect(said).toMatch(
			/^DATABASE_URL(( and |, )[A-Z][A-Z0-9_]*)* (is not set\. Set it in \.env \(\.env\.example names it\)|are not set\. Set each in \.env \(\.env\.example names each\))\./,
		);
		expect(said.endsWith(FALLBACK)).toBe(true);
		const without = line(() => readConfig(none));
		expect(without).toMatch(
			/^DATABASE_URL(, | and ).*PSYTOGEN_NO_FALLBACK are not set\. /,
		);
		expect(without).not.toContain("NODE_ENV");
	}
	vi.stubEnv("NODE_ENV", "development");
	expect(line(() => readConfig(none))).toBe(
		"PSYTOGEN_NO_FALLBACK is not set. Set it in .env (.env.example names it).",
	);
	vi.stubEnv("NODE_ENV", "test");
	expect(line(() => readConfig(DATABASE_URL))).toBe(
		"DATABASE_URL is not set. Set it in .env (.env.example names it).",
	);
});

test("a setting one adapter alone reads is in use while that one is chosen, and while none is known to be", () => {
	vi.stubEnv("PSYTOGEN_NO_FALLBACK", undefined);
	const unset = Config.String("PSYTOGEN_NO_FALLBACK");
	const used = (chosen: Config.Config<string>) =>
		inUse(Config.succeed("a key").pipe(readBy(chosen, "one")));
	expect(
		[Config.succeed("one"), Config.succeed("two"), unset].map(used),
	).toEqual([true, false, true]);
	const unread = ConfigProvider.make(() =>
		Effect.fail(new ConfigProvider.SourceError({ message: "not read" })),
	);
	const held = unset.pipe(Config.withDefault("two"));
	const key = Config.succeed("a key").pipe(readBy(held, "one"));
	expect([inUse(key), inUse(key, unread)]).toEqual([false, true]);
	expect(inUse(DATABASE_URL)).toBe(true);
});

test("each adapter a setting is said to be read by is one of the project's", () => {
	const modules = new URL("../../modules/", import.meta.url);
	const adapters = globSync("*/adapters/*/*", { cwd: modules }).map((path) =>
		basename(path),
	);
	expect(adapters).toEqual(expect.arrayContaining(NAMED));
});

test("setForALibrary counts a value of spaces, and not an empty or unset one", () => {
	vi.stubEnv("SPACES", "   ");
	vi.stubEnv("EMPTY", "");
	vi.stubEnv("UNSET", undefined);
	vi.stubEnv("SET", "x");
	expect(
		setForALibrary(["SPACES", "EMPTY", "UNSET", "SET", "MISSING"]),
	).toEqual(["SPACES", "SET"]);
});

test("a malformed value is one line naming it", () => {
	vi.stubEnv("PORT", "abc");
	expect(() => readConfig(PORT)).toThrow("PORT is set but not read: ");
	try {
		readConfig(PORT);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		expect(message).not.toContain("\n");
		expect(message).not.toContain("abc");
	}
	for (const value of ["0", "70000"]) {
		vi.stubEnv("PORT", value);
		expect(() => readConfig(PORT)).toThrow(
			"PORT is set but not read: Expected a value between 1 and 65535",
		);
		try {
			readConfig(PORT);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			expect(message, value).not.toContain("\n");
			expect(message, value).not.toContain(value);
		}
	}
	vi.stubEnv("PORT", undefined);
	expect(readConfig(PORT)).toBe(3000);
	vi.stubEnv("PORT", "");
	expect(readConfig(PORT)).toBe(3000);
});

test("the database address is held", () => {
	const held = "HELD";
	vi.stubEnv("DATABASE_URL", `postgres://u:${held}@db.example/app`);
	const url = readConfig(DATABASE_URL);
	expect(String(url)).not.toContain(held);
	expect(JSON.stringify({ url })).not.toContain(held);
	expect(inspect(url)).not.toContain(held);
	expect(Redacted.value(url)).toBe(`postgres://u:${held}@db.example/app`);
});

test(".env never sets NODE_ENV, and a shell value empty or only spaces takes the file's line, a value kept", () => {
	const file = join(tmpdir(), `psytogen-env-${process.pid}.env`);
	writeFileSync(file, "NODE_ENV=development\nPSYTOGEN_LOADED=yes\n");
	vi.stubEnv("NODE_ENV", undefined);
	vi.stubEnv("PSYTOGEN_LOADED", undefined);
	try {
		expect(loadEnv(pathToFileURL(file))).toBe(true);
		expect(process.env.NODE_ENV).toBeUndefined();
		expect(process.env.PSYTOGEN_LOADED).toBe("yes");
		for (const blank of ["", "  "]) {
			vi.stubEnv("PSYTOGEN_LOADED", blank);
			expect(loadEnv(pathToFileURL(file))).toBe(true);
			expect(process.env.PSYTOGEN_LOADED).toBe("yes");
		}
		vi.stubEnv("PSYTOGEN_LOADED", "s");
		expect(loadEnv(pathToFileURL(file))).toBe(true);
		expect(process.env.PSYTOGEN_LOADED).toBe("s");
	} finally {
		rmSync(file, { force: true });
	}
});

test("checkStart", async () => {
	const exit = vi.spyOn(process, "exit").mockImplementation(((
		code?: number,
	) => {
		throw new Error(`exit ${code}`);
	}) as typeof process.exit);
	const write = vi
		.spyOn(process.stderr, "write")
		.mockImplementation((_text, encoding, cb) => {
			const done = typeof encoding === "function" ? encoding : cb;
			done?.();
			return true;
		});
	try {
		await expect(checkStart(() => 7)).resolves.toBe(7);
		await expect(
			checkStart(() => {
				throw new Error("first\nsecond");
			}),
		).rejects.toThrow("exit 1");
		expect(write).toHaveBeenCalledWith("first\n", expect.any(Function));
		expect(exit).toHaveBeenCalledWith(1);
		expect(write.mock.calls.map((call) => String(call[0]))).toEqual([
			"first\n",
		]);
	} finally {
		exit.mockRestore();
		write.mockRestore();
	}
});

test("requireAddress", () => {
	const held = "HELD";
	const refused = [
		[`postgres://u:${held}@[bad/db`, "is not a URL"],
		[
			`postgres://u@127.0.0.1:1/db?password=${held}&sslmode=${held}`,
			"holds a password in its query",
		],
		[`postgres://u:123?${held}@127.0.0.1:1/db`, "holds an @ after its host"],
		[`postgres://u:123/${held}@127.0.0.1:1/db`, "holds an @ after its host"],
		[
			`postgres://u@127.0.0.1:1/db?pwd=${held}&sslmode=${held}`,
			"holds a key in its query the store does not read",
		],
	] as const;
	for (const [url, reason] of refused) {
		expect(() => requireAddress(Redacted.make(url))).toThrow(
			`database: DATABASE_URL is refused: the connection string ${reason}`,
		);
		expect(() => requireAddress(Redacted.make(url))).not.toThrow(held);
	}
	expect(() =>
		requireAddress(Redacted.make(`postgres://u:${held}@127.0.0.1:1/db`)),
	).not.toThrow();
});

test("a server's start takes NODE_ENV named exactly development, test or production, and refuses anything else, unset included", () => {
	for (const mode of ["development", "test", "production"]) {
		vi.stubEnv("NODE_ENV", mode);
		expect(() => requireEnvironment(), mode).not.toThrow();
	}
	for (const mode of [
		undefined,
		"",
		"Development",
		"prodution",
		"production ",
	]) {
		vi.stubEnv("NODE_ENV", mode);
		expect(() => requireEnvironment(), String(mode)).toThrow(
			`NODE_ENV is ${mode === undefined ? "unset" : JSON.stringify(mode)}: a server starts only under NODE_ENV=development, test or production`,
		);
	}
});

describe("trustProxy(), from TRUST_PROXY", () => {
	test("unset, empty or false: nobody is trusted", () => {
		vi.stubEnv("TRUST_PROXY", undefined);
		expect(trustProxy()).toBe(false);
		vi.stubEnv("TRUST_PROXY", "");
		expect(trustProxy()).toBe(false);
		vi.stubEnv("TRUST_PROXY", "false");
		expect(trustProxy()).toBe(false);
	});

	test("true: every hop", () => {
		vi.stubEnv("TRUST_PROXY", "true");
		expect(trustProxy()).toBe(true);
	});

	test("anything else: the proxies' addresses or CIDRs, as given", () => {
		vi.stubEnv("TRUST_PROXY", "127.0.0.1, 10.0.0.0/8");
		expect(trustProxy()).toBe("127.0.0.1, 10.0.0.0/8");
	});
});

test("HOST is 127.0.0.1 unless set, and for localhost, so the server listens once", () => {
	for (const [set, read] of [
		[undefined, "127.0.0.1"],
		["localhost", "127.0.0.1"],
		["0.0.0.0", "0.0.0.0"],
	] as const) {
		vi.stubEnv("HOST", set);
		expect(readConfig(HOST)).toBe(read);
	}
});

test("listeningOn names the address bound: HOST=0.0.0.0 as every interface's 0.0.0.0, an IPv6 host in brackets, a path as given", () => {
	expect(
		listeningOn({ address: "127.0.0.1", family: "IPv4", port: 3000 }),
	).toBe("http://127.0.0.1:3000");
	expect(listeningOn({ address: "0.0.0.0", family: "IPv4", port: 3000 })).toBe(
		"http://0.0.0.0:3000",
	);
	expect(listeningOn({ address: "::", family: "IPv6", port: 3001 })).toBe(
		"http://[::]:3001",
	);
	expect(listeningOn("/tmp/server.sock")).toBe("/tmp/server.sock");
});
