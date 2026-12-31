import { createHash } from "node:crypto";
import { JournalStore, runService, unstorableIn } from "@psytogen/flow";
import { networkOf } from "@psytogen/runtime";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { type Config, Effect, Option, Redacted } from "effect";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import {
	AUTH_MAIL,
	BETTER_AUTH_SECRET,
	BETTER_AUTH_TRUSTED_ORIGINS,
	BETTER_AUTH_URL,
	environment,
	environmentNamed,
	PORT,
	readConfig,
	setForALibrary,
	// psytogen:env-imports
} from "../../providers/env/env.ts";
import { flowStore } from "../../providers/offers/offers.ts";
import { BY_LINK_ALONE, confirmEmail } from "./confirm.ts";
import { dayOf } from "./day.ts";
import { mailReady } from "./gateways/mail.ts";
import {
	BY_ITSELF,
	countReplaced,
	knownLetter,
	LINK_LASTS,
	mayReplace,
	post,
	postReset,
	proveLetter,
	resetLetter,
	signUpAgainLetter,
} from "./letters.ts";
import { unprovedOf } from "./repository.ts";
import { endAccess } from "./services/endAccess.ts";
import { signInsEnded, wasPassed } from "./turns.ts";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `https://` outside development but on a loopback host: better-auth reads it to make the session cookie `Secure`. */
export function baseUrl(): string {
	const url = readConfig(BETTER_AUTH_URL);
	const parsed = URL.parse(url);
	if (parsed === null || !["http:", "https:"].includes(parsed.protocol)) {
		throw new Error(
			"BETTER_AUTH_URL is set but not read: it is no http:// or https:// URL; next: set the origin a browser opens (.env.example names it)",
		);
	}
	if (
		url.startsWith("https://") ||
		environment() === "development" ||
		LOOPBACK.has(parsed.hostname)
	) {
		return url;
	}
	throw new Error(
		`BETTER_AUTH_URL is not https:// and ${environmentNamed()}: the session cookie is Secure only over https; only NODE_ENV=development, as pnpm dev sets it, or a loopback host (localhost, 127.0.0.1, ::1) takes http://; next: set the https:// origin a browser opens`,
	);
}

const DEV_SERVERS: readonly Config.Config<number>[] = [
	// psytogen:dev-servers
];

/** An entry holding `*` admits no write: the session reader compares whole strings. Read when called, so the root `.env` counts once loaded. */
export function trustedOrigins(devServers = DEV_SERVERS): string[] {
	const listed = Option.getOrUndefined(readConfig(BETTER_AUTH_TRUSTED_ORIGINS));
	const development = environment() === "development";
	const port = development ? readConfig(PORT) : undefined;
	const origins = [
		new URL(baseUrl()).origin,
		...(listed === undefined
			? development
				? devServers.map((each) => `http://localhost:${readConfig(each)}`)
				: []
			: listed.split(",").map((entry) => entry.trim())),
		...(development
			? [`http://localhost:${port}`, `http://127.0.0.1:${port}`]
			: []),
	];
	return [...new Set(origins.filter((origin) => origin !== ""))];
}

const PUBLISHED =
	"2988a24c0bcc440e2c600c28394590bf7990f260cbf23503e03ee00092086e1f";

const SHORTEST = 32;

const UNCHECKED = ["BETTER_AUTH_SECRETS", "AUTH_SECRET"] as const;

/** `UNCHECKED` is refused: better-auth reads those by itself, past these checks. It would sign with spaces alone. */
export function authSecret(): Redacted.Redacted<string> | undefined {
	const unchecked = setForALibrary(UNCHECKED);
	if (unchecked.length > 0) {
		const one = unchecked.length === 1;
		throw new Error(
			`auth: ${unchecked.join(" and ")} ${one ? "is" : "are"} set, which better-auth reads as ${one ? "a secret" : "secrets"} by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset ${one ? "it" : "each"} and set BETTER_AUTH_SECRET alone`,
		);
	}
	const secret = Option.getOrUndefined(readConfig(BETTER_AUTH_SECRET));
	if (secret === undefined) {
		if (setForALibrary(["BETTER_AUTH_SECRET"]).length > 0) {
			throw new Error(
				"auth: BETTER_AUTH_SECRET holds spaces alone, which the project reads as none and better-auth reads as a secret by itself; next: unset it, or set one from openssl rand -base64 32",
			);
		}
		return undefined;
	}
	if (environment() === "development") return secret;
	const value = Redacted.value(secret);
	const refused =
		createHash("sha256").update(value).digest("hex") === PUBLISHED
			? "is better-auth's published development secret"
			: value.length < SHORTEST
				? `is shorter than ${SHORTEST} characters`
				: undefined;
	if (refused !== undefined) {
		throw new Error(
			`auth: BETTER_AUTH_SECRET ${refused} and ${environmentNamed()}: only NODE_ENV=development, as pnpm dev sets it, takes it; next: set a new one, from openssl rand -base64 32`,
		);
	}
	return secret;
}

export async function requireAuthConfig(): Promise<void> {
	authSecret();
	trustedOrigins();
	readConfig(AUTH_MAIL);
	await Effect.runPromise(mailReady());
}

const siteName = (): string => new URL(baseUrl()).host;

function pageOf(given: string, own: string): URL {
	const page = URL.parse(given)?.searchParams.get("callbackURL") || "/";
	const asked = page === "/" ? null : URL.parse(page, baseUrl());
	return asked !== null && trustedOrigins().includes(asked.origin)
		? asked
		: new URL(own, baseUrl());
}

export function linkOf(given: string, token: string): string {
	const link = pageOf(given, "/verify-email");
	link.searchParams.set("token", token);
	return link.href;
}

const RESET_PAGE = "/reset-password";

/** This link alone sets a password: it opens a page of a client's own alone, its token in the fragment, which no server is sent. */
export function resetLinkOf(given: string, token: string): string {
	const { origin, pathname } = pageOf(given, RESET_PAGE);
	const page = pathname.endsWith(RESET_PAGE)
		? `${origin}${pathname}`
		: new URL(RESET_PAGE, baseUrl()).href;
	return `${page}#token=${encodeURIComponent(token)}`;
}

/** Set by the auth handler, replacing any a client sent: the rate limiter keys sign-in attempts by it. */
export const CLIENT_IP = "x-client-ip";

function refuseUnstorable(model: string, row: unknown): void {
	const found = unstorableIn(row);
	if (found === undefined) return;
	throw new APIError("BAD_REQUEST", {
		code: "UNSTORABLE_TEXT",
		message: `the ${model}'s ${found.at} holds ${found.held}, which the store cannot hold; next: give it without ${found.held}`,
	});
}

function storable(model: string) {
	const before = async (row: Record<string, unknown>) =>
		refuseUnstorable(model, row);
	return { create: { before }, update: { before } };
}

const noLink = () =>
	new APIError("BAD_REQUEST", {
		code: "INVALID_TOKEN",
		message: "Invalid token",
	});

function refusePassed(): void {
	if (!wasPassed()) return;
	throw new APIError("SERVICE_UNAVAILABLE", {
		code: "TOOK_TOO_LONG",
		message: "This took too long and was given up; try again",
	});
}

const endAccessOf = (input: typeof endAccess.input.Type): Promise<void> =>
	Effect.runPromise(runService(endAccess, input, BY_ITSELF, flowStore()));

/** A reset replaces a password and makes none: an account being erased, whose password has gone, stays closed. */
const WRITES = {
	user: storable("user"),
	session: {
		...storable("session"),
		create: {
			before: async (row: Record<string, unknown>) => {
				refuseUnstorable("session", row);
				refusePassed();
			},
		},
	},
	account: {
		...storable("account"),
		update: {
			before: async (row: Record<string, unknown>) => {
				refuseUnstorable("account", row);
				refusePassed();
			},
		},
		create: {
			before: async (
				row: Record<string, unknown>,
				context: { readonly path?: string } | null,
			) => {
				refuseUnstorable("account", row);
				if (context?.path === "/reset-password") throw noLink();
			},
		},
	},
	verification: {
		...storable("verification"),
		delete: {
			before: async (
				link: {
					readonly id: string;
					readonly value: string;
					readonly expiresAt: Date;
				},
				context: { readonly path?: string } | null,
			) => {
				if (context?.path !== "/reset-password" || link.expiresAt <= new Date())
					return;
				await endAccessOf({ id: link.value, using: link.id });
				refusePassed();
			},
		},
	},
};

const unproved = (
	email: string | null,
	{ waiting }: { readonly waiting: boolean },
): Promise<string | undefined> =>
	Effect.runPromise(
		unprovedOf(email, { waiting }).pipe(
			Effect.provideService(JournalStore, flowStore()),
		),
	);

export async function tellOfUnproved(): Promise<void> {
	if ((await unproved(null, { waiting: false })) === undefined) return;
	process.stderr.write(
		"auth: an account that was signed in to holds an address not proved, and its person signs in by password only once they confirm it, and resets none; next: set emailVerified to true, in the table user, for each address you know to be its person's\n",
	);
}

const askedFrom = (headers: Headers | undefined): string =>
	networkOf(headers?.get(CLIENT_IP) ?? "");

const BY_REDIRECT = "/reset-password/:token";

// The text is refused before the library looks for the address: refused after, it would tell a known
// address from a new one. A sign-up still waiting makes way for this one.
const before = createAuthMiddleware(
	async ({ path, body, headers, context }) => {
		if (path === BY_REDIRECT) throw new APIError("NOT_FOUND");
		if (path !== "/sign-up/email") return;
		const { name, image, email, password } = (body ?? {}) as Record<
			string,
			unknown
		>;
		refuseUnstorable("user", { name, image });
		const { adapter, internalAdapter, options } = context;
		const from = askedFrom(headers);
		const { minPasswordLength, maxPasswordLength } = context.password.config;
		if (
			options.emailAndPassword?.disableSignUp ||
			typeof name !== "string" ||
			typeof email !== "string" ||
			typeof password !== "string" ||
			password.length < minPasswordLength ||
			password.length > maxPasswordLength ||
			!mayReplace(email.toLowerCase(), from)
		)
			return;
		const held = await internalAdapter.findUserByEmail(email.toLowerCase());
		if (held === null || held.user.emailVerified) return;
		const waiting = await unproved(held.user.email, { waiting: true });
		if (waiting === undefined) return;
		countReplaced(held.user.email, from);
		await adapter.deleteMany({
			model: "user",
			where: [
				{ field: "id", value: waiting },
				{ field: "emailVerified", value: false },
			],
		});
	},
);

type Person = {
	readonly user: {
		readonly id: string;
		readonly email: string;
		readonly emailVerified: boolean;
	};
};

const writeToOwner = async ({ user }: Person, request?: Request) =>
	post(knownLetter(user.email, siteName()), askedFrom(request?.headers));

const sendLink = async (
	{
		user,
		url,
		token,
	}: Person & { readonly url: string; readonly token: string },
	request?: Request,
) =>
	post(
		proveLetter(user.email, siteName(), linkOf(url, token)),
		askedFrom(request?.headers),
	);

/** An address not proved gets no link: its account may be a stranger's sign-up. */
const sendReset = async (
	{
		user,
		url,
		token,
	}: Person & { readonly url: string; readonly token: string },
	request?: Request,
) =>
	postReset(
		user.id,
		user.emailVerified
			? resetLetter(user.email, siteName(), resetLinkOf(url, token))
			: signUpAgainLetter(user.email, siteName()),
		askedFrom(request?.headers),
	);

/** Access is ended before the password is written (`WRITES`): a sign-in that had read the one before may still have written a session since. */
const endAccessOnReset = async ({ user }: Person) => {
	await signInsEnded();
	await endAccessOf({ id: user.id });
};

/** Every field a new user's answer holds, one added to `additionalFields` too, or it tells a known address. */
const likeANewUser = ({
	coreFields,
	additionalFields,
	id,
}: {
	readonly coreFields: object;
	readonly additionalFields: object;
	readonly id: string;
}) => ({
	...coreFields,
	role: null,
	lastActive: new Date(`${dayOf(new Date())}T00:00:00.000Z`),
	...additionalFields,
	id,
});

const log = (level: string, message: string, ...more: unknown[]): void => {
	if (message === "Reset Password: User not found") return;
	const write = level === "error" ? console.error : console.warn;
	write(
		`${new Date().toISOString()} ${level.toUpperCase()} [Better Auth]: ${message}`,
		...more,
	);
};

/** Set explicitly: better-auth turns either off by `NODE_ENV` or `TEST` itself. */
export function authOptions(
	prisma: PrismaClient,
	{ validateSchema = true }: { validateSchema?: boolean } = {},
) {
	const secret = authSecret();
	return {
		...(secret === undefined ? {} : { secret: Redacted.value(secret) }),
		baseURL: baseUrl(),
		trustedOrigins: trustedOrigins(),
		database: prismaAdapter(prisma, { provider: "postgresql" }),
		databaseHooks: WRITES,
		logger: { log },
		hooks: { before },
		plugins: [confirmEmail],
		disabledPaths: [BY_LINK_ALONE],
		emailAndPassword: {
			enabled: true,
			requireEmailVerification: true,
			onExistingUserSignUp: writeToOwner,
			customSyntheticUser: likeANewUser,
			sendResetPassword: sendReset,
			resetPasswordTokenExpiresIn: LINK_LASTS,
			revokeSessionsOnPasswordReset: true,
			onPasswordReset: endAccessOnReset,
		},
		verification: {
			storeIdentifier: {
				default: "plain",
				overrides: { "reset-password:": "hashed" },
			},
		},
		emailVerification: {
			expiresIn: LINK_LASTS,
			sendVerificationEmail: sendLink,
		},
		user: {
			additionalFields: {
				role: { type: "string", required: false, input: false },
				lastActive: { type: "date", required: false, input: false },
			},
		},
		rateLimit: { enabled: environment() !== "development" },
		advanced: {
			ipAddress: { ipAddressHeaders: [CLIENT_IP] },
			disableOriginCheck: false,
			database: { validateSchema },
		},
	} satisfies BetterAuthOptions;
}

export function createAuth(
	prisma: PrismaClient,
	settings?: { validateSchema?: boolean },
) {
	return betterAuth(authOptions(prisma, settings));
}

export type Auth = ReturnType<typeof createAuth>;

export async function authProblem(auth: {
	$context: Promise<unknown>;
}): Promise<string | undefined> {
	try {
		await auth.$context;
		return undefined;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return message.split("\n")[0] || "better-auth refused its options";
	}
}
