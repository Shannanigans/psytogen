import { inspect } from "node:util";
import { betterAuth } from "better-auth";
import { Config, Redacted } from "effect";
import pg from "pg";
import { afterEach, describe, expect, test, vi } from "vitest";
import { prismaClient } from "../../providers/database/client.ts";
import {
	authOptions,
	authProblem,
	authSecret,
	baseUrl,
	CLIENT_IP,
	createAuth,
	requireAuthConfig,
	trustedOrigins,
} from "./auth.ts";

afterEach(() => vi.unstubAllEnvs());

const TWO = Object.entries({ WEB_PORT: 5173, ADMIN_PORT: 5174 }).map(
	([name, port]) => Config.Port(name).pipe(Config.withDefault(port)),
);

const shown = (secret: ReturnType<typeof authSecret>): string =>
	secret === undefined ? "" : Redacted.value(secret);

test("better-auth reads the visitor's address from CLIENT_IP alone, beside the schema check", async () => {
	const pool = new pg.Pool();
	try {
		const auth = createAuth(prismaClient(pool), { validateSchema: false });
		expect(auth.options.advanced.ipAddress).toEqual({
			ipAddressHeaders: [CLIENT_IP],
		});
		expect(auth.options.advanced).toMatchObject({
			disableOriginCheck: false,
			database: { validateSchema: false },
		});
	} finally {
		await pool.end();
	}
});

describe("trustedOrigins()", () => {
	test("in development with the variable unset: the base URL's origin, each client's dev server on its port, its variable's when set, and the server's own address under both its names", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("BETTER_AUTH_URL", undefined);
		vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", undefined);
		vi.stubEnv("PORT", "4000");
		vi.stubEnv("WEB_PORT", undefined);
		vi.stubEnv("ADMIN_PORT", "6100");
		expect(trustedOrigins(TWO)).toEqual([
			"http://127.0.0.1:4000",
			"http://localhost:5173",
			"http://localhost:6100",
			"http://localhost:4000",
		]);
	});

	test("in development with the variable set: the base URL's origin, each entry trimmed, the server's own address, and no dev server", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com/base");
		vi.stubEnv(
			"BETTER_AUTH_TRUSTED_ORIGINS",
			"https://admin.example.com, http://localhost:5174,",
		);
		vi.stubEnv("PORT", "3000");
		expect(trustedOrigins(TWO)).toEqual([
			"https://app.example.com",
			"https://admin.example.com",
			"http://localhost:5174",
			"http://localhost:3000",
			"http://127.0.0.1:3000",
		]);
	});

	test("under every NODE_ENV but development: the base URL's origin and the variable's entries, no dev server, nothing else", () => {
		for (const mode of ["production", "test", "prodution"]) {
			vi.stubEnv("NODE_ENV", mode);
			vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
			vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", undefined);
			vi.stubEnv("ADMIN_PORT", "6100");
			expect(trustedOrigins(TWO), mode).toEqual(["https://app.example.com"]);
			vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "https://admin.example.com");
			expect(trustedOrigins(TWO), mode).toEqual([
				"https://app.example.com",
				"https://admin.example.com",
			]);
		}
	});

	test("better-auth is given the list as it stands when the instance is built", async () => {
		vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "https://admin.example.com");
		const pool = new pg.Pool();
		try {
			const auth = createAuth(prismaClient(pool), { validateSchema: false });
			expect(auth.options.trustedOrigins).toEqual(trustedOrigins());
		} finally {
			await pool.end();
		}
	});

	test("PORT empty is the server's own address on 3000", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("BETTER_AUTH_URL", undefined);
		vi.stubEnv("PORT", "");
		expect(baseUrl()).toBe("http://127.0.0.1:3000");
	});

	test("a dev server port that is not a number is refused, naming it", () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("BETTER_AUTH_URL", undefined);
		vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", undefined);
		vi.stubEnv("WEB_PORT", "abc");
		expect(() => trustedOrigins(TWO)).toThrow("WEB_PORT is set but not read");
	});
});

async function published(): Promise<string> {
	vi.stubEnv("BETTER_AUTH_SECRET", "");
	vi.stubEnv("BETTER_AUTH_SECRETS", "");
	vi.stubEnv("AUTH_SECRET", "");
	const { secret } = await betterAuth({
		baseURL: "http://localhost",
		logger: { disabled: true },
	}).$context;
	return secret;
}

const LONG_ENOUGH = "a-made-up-secret-for-tests-01234";

const SETTINGS: ReadonlyArray<
	readonly [
		nodeEnv: string,
		variable: string,
		value: string | undefined,
		answerOrRefusal: string | RegExp,
		mistakeCaught: string,
	]
> = [
	[
		"development",
		"BETTER_AUTH_SECRET",
		undefined,
		"better-auth's own",
		"pnpm dev refused for want of a secret",
	],
	[
		"development",
		"BETTER_AUTH_SECRET",
		"published",
		"taken",
		"development refusing the published secret a .env may hold",
	],
	[
		"development",
		"BETTER_AUTH_SECRET",
		"   ",
		"holds spaces alone",
		"spaces signed with under development",
	],
	[
		"production",
		"BETTER_AUTH_SECRET",
		undefined,
		/BETTER_AUTH_SECRET\b[^.]* not set\. Set /,
		"a host started with no secret",
	],
	[
		"production",
		"BETTER_AUTH_SECRET",
		" ",
		/BETTER_AUTH_SECRET\b[^.]* not set\. Set /,
		"a blank secret taken as set",
	],
	[
		"prodution",
		"BETTER_AUTH_SECRET",
		"published",
		"published development secret",
		"the published secret taken where NODE_ENV is not exactly production",
	],
	[
		"test",
		"BETTER_AUTH_SECRET",
		"published",
		"published development secret",
		"the published secret taken under test, where better-auth skips its own check",
	],
	[
		"production",
		"BETTER_AUTH_SECRET",
		LONG_ENOUGH.slice(1),
		"shorter than 32 characters",
		"a secret shorter than better-auth's minimum taken",
	],
	[
		"production",
		"BETTER_AUTH_SECRET",
		LONG_ENOUGH,
		"taken",
		"a secret of the minimum length refused",
	],
	[
		"production",
		"BETTER_AUTH_URL",
		"http://app.example.com",
		"BETTER_AUTH_URL is not https://",
		"a host's session cookie sent without Secure",
	],
	[
		"development",
		"BETTER_AUTH_URL",
		"not a url",
		"BETTER_AUTH_URL is set but not read",
		"a value no URL reader reads refused without its name",
	],
	[
		"development",
		"BETTER_AUTH_URL",
		"localhost:3000",
		"BETTER_AUTH_URL is set but not read",
		"a host with no scheme taken, its origin null trusted",
	],
];

test("a host's start with no database address and no auth values names all four at once, then what to set, then the development fallback", async () => {
	vi.stubEnv("NODE_ENV", "production");
	for (const name of [
		"DATABASE_URL",
		"BETTER_AUTH_SECRET",
		"BETTER_AUTH_URL",
		"AUTH_MAIL",
	]) {
		vi.stubEnv(name, undefined);
	}
	await expect(requireAuthConfig()).rejects.toThrow(
		/^DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL(,| and) AUTH_MAIL\b[^.]* are not set\. Set each in \.env \(\.env\.example names each\)\. To run on development values instead, set NODE_ENV=development in the shell, as pnpm dev does; \.env does not set it\.$/,
	);
});

test.each(SETTINGS)(
	"NODE_ENV %j, %s %j: %s; else %s",
	async (mode, name, given, answer) => {
		const value = given === "published" ? await published() : given;
		const read = name === "BETTER_AUTH_URL" ? baseUrl : authSecret;
		vi.stubEnv("NODE_ENV", mode);
		vi.stubEnv(name, value);
		if (answer === "taken") expect(shown(authSecret())).toBe(value);
		else if (answer === "better-auth's own") expect(read()).toBe(undefined);
		else {
			expect(() => read()).toThrow(answer);
			if (value?.trim()) expect(() => read()).not.toThrow(value);
		}
	},
);

const HELD = "a-value-no-output-may-hold-0123456789";

const SECRETS_LINE =
	"auth: BETTER_AUTH_SECRETS is set, which better-auth reads as a secret by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset it and set BETTER_AUTH_SECRET alone";

const AUTH_LINE =
	"auth: AUTH_SECRET is set, which better-auth reads as a secret by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset it and set BETTER_AUTH_SECRET alone";

const BOTH_LINE =
	"auth: BETTER_AUTH_SECRETS and AUTH_SECRET are set, which better-auth reads as secrets by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset each and set BETTER_AUTH_SECRET alone";

const UNCHECKED: ReadonlyArray<
	readonly [
		secrets: string | undefined,
		auth: string | undefined,
		refusal: string | undefined,
	]
> = [
	[`1:${HELD}`, undefined, SECRETS_LINE],
	[HELD, undefined, SECRETS_LINE],
	[undefined, HELD, AUTH_LINE],
	[`1:${HELD}`, HELD, BOTH_LINE],
	["  ", undefined, SECRETS_LINE],
	["", "", undefined],
	[undefined, undefined, undefined],
];

test.each(UNCHECKED)(
	"BETTER_AUTH_SECRETS %j, AUTH_SECRET %j, under every NODE_ENV: %j",
	(secrets, auth, refusal) => {
		for (const mode of ["development", "test", "production"]) {
			vi.stubEnv("NODE_ENV", mode);
			vi.stubEnv("BETTER_AUTH_SECRET", LONG_ENOUGH);
			vi.stubEnv("BETTER_AUTH_SECRETS", secrets);
			vi.stubEnv("AUTH_SECRET", auth);
			if (refusal === undefined) {
				expect(shown(authSecret()), mode).toBe(LONG_ENOUGH);
			} else {
				expect(() => authSecret(), mode).toThrow(refusal);
				expect(() => authSecret(), mode).not.toThrow(HELD);
			}
		}
	},
);

test("inspect, String and JSON.stringify of authSecret() hold no part of it", () => {
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv("BETTER_AUTH_SECRET", HELD);
	const secret = authSecret();
	for (const text of [
		inspect(secret),
		String(secret),
		JSON.stringify(secret),
	]) {
		expect(text).not.toContain(HELD);
		expect(text).not.toContain("no-output-may-hold");
	}
});

test("a host's start is refused where no email could be sent: the development adapter, a name no adapter holds, a setting missing", async () => {
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv("BETTER_AUTH_SECRET", LONG_ENOUGH);
	vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
	for (const [adapter, line] of [
		["development", /^AUTH_MAIL is development/],
		["no-such", /^the port mail has no adapter by the name/],
		["resend", /RESEND_API_KEY\b[^.]* not set\./],
	] as const) {
		vi.stubEnv("AUTH_MAIL", adapter);
		await expect(requireAuthConfig()).rejects.toThrow(line);
	}
});

test("requireAuthConfig refuses a short secret", async () => {
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv("BETTER_AUTH_SECRET", LONG_ENOUGH.slice(1));
	vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
	await expect(requireAuthConfig()).rejects.toThrow(
		"shorter than 32 characters",
	);
});

test("every instance built refuses an unchecked secret before better-auth reads it", async () => {
	vi.stubEnv("BETTER_AUTH_SECRETS", `1:${HELD}`);
	const pool = new pg.Pool();
	try {
		expect(() =>
			createAuth(prismaClient(pool), { validateSchema: false }),
		).toThrow(SECRETS_LINE);
	} finally {
		await pool.end();
	}
});

test("better-auth is given authOptions as they stand, so a setting made there is the one it reads", async () => {
	const pool = new pg.Pool();
	try {
		const prisma = prismaClient(pool);
		const settings = { validateSchema: false };
		const { options } = createAuth(prisma, settings);
		expect({ ...options, database: undefined }).toEqual({
			...authOptions(prisma, settings),
			database: undefined,
		});
	} finally {
		await pool.end();
	}
});

test("better-auth's rate limit is on and its origin check on under every NODE_ENV but development, where the limit is off", async () => {
	for (const [mode, limited] of [
		["development", false],
		["test", true],
		["prodution", true],
	] as const) {
		vi.stubEnv("NODE_ENV", mode);
		const pool = new pg.Pool();
		try {
			const { rateLimit, skipOriginCheck } = await createAuth(
				prismaClient(pool),
				{ validateSchema: false },
			).$context;
			expect(rateLimit.enabled, mode).toBe(limited);
			expect(skipOriginCheck, mode).toBe(false);
		} finally {
			await pool.end();
		}
	}
});

test("a row better-auth writes is refused where any text it holds, however deep, is none the store can hold, naming where; a date and bytes pass", async () => {
	const pool = new pg.Pool();
	try {
		const { before } = authOptions(prismaClient(pool), {
			validateSchema: false,
		}).databaseHooks.user.create;
		for (const [row, at, held] of [
			[{ name: "a\u0000b" }, "name", "U+0000"],
			[{ tags: ["a", "\ud800"] }, "tags.1", "U+D800"],
			[
				{ profile: { links: [{ url: "\u0000" }] } },
				"profile.links.0.url",
				"U+0000",
			],
		] as const) {
			await expect(before(row)).rejects.toMatchObject({
				body: {
					code: "UNSTORABLE_TEXT",
					message: `the user's ${at} holds ${held}, which the store cannot hold; next: give it without ${held}`,
				},
			});
		}
		await expect(
			before({ name: "Ada", createdAt: new Date(0), key: new Uint8Array(1) }),
		).resolves.toBeUndefined();
	} finally {
		await pool.end();
	}
});

describe("authProblem(auth)", () => {
	test("a context that rejects: the first line of its message", async () => {
		const refused = Promise.reject(
			new Error("You are using the default secret.\n    at somewhere"),
		);
		expect(await authProblem({ $context: refused })).toBe(
			"You are using the default secret.",
		);
	});

	test("a context that resolves: nothing", async () => {
		expect(await authProblem({ $context: Promise.resolve({}) })).toBe(
			undefined,
		);
	});
});
