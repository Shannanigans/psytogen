import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import { Schema } from "effect";

export const CONFIRM = "/confirm-email";

export const BY_LINK_ALONE = "/verify-email";

const GUESSES = { window: 10, max: 3 };

const Link = Schema.Struct({ email: Schema.String, userId: Schema.String });
const isLink = Schema.is(Link);

const noLink = () =>
	new APIError("BAD_REQUEST", {
		code: "LINK_NOT_GOOD",
		message: "This link has expired, or a newer one took its place",
	});

const noPassword = () =>
	new APIError("UNAUTHORIZED", {
		code: "NOT_CONFIRMED",
		message: "The address is not confirmed with that password",
	});

/** Both proofs: whoever signed up may be a stranger to the address. Marked by id, since a sign-up made meanwhile holds the address under another. */
export const confirmEmail = {
	id: "confirm-email",
	rateLimit: [{ pathMatcher: (path) => path === CONFIRM, ...GUESSES }],
	endpoints: {
		confirmEmail: createAuthEndpoint(
			CONFIRM,
			{
				method: "POST",
				body: Schema.toStandardSchemaV1(
					Schema.Struct({ token: Schema.String, password: Schema.String }),
				),
			},
			async ({ body, context, json }) => {
				const { adapter, internalAdapter, password, secret } = context;
				const link = await verifyJWT(body.token, secret);
				if (!isLink(link) || "updateTo" in link) throw noLink();
				const user = await internalAdapter.findUserById(link.userId);
				if (user === null || user.email !== link.email) throw noLink();
				const account = await internalAdapter.findCredentialAccount(user.id);
				if (
					!account?.password ||
					body.password.length > password.config.maxPasswordLength ||
					!(await password.verify({
						hash: account.password,
						password: body.password,
					}))
				)
					throw noPassword();
				const proved = await adapter.updateMany({
					model: "user",
					where: [
						{ field: "id", value: user.id },
						{ field: "email", value: user.email },
					],
					update: { emailVerified: true },
				});
				if (proved === 0) throw noLink();
				return json({ status: true });
			},
		),
	},
} satisfies BetterAuthPlugin;
