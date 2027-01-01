import { createHmac, timingSafeEqual } from "node:crypto";
import { gateway } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { urls } from "../../../paths/web.ts";
import {
	environment,
	isDevelopmentSecret,
	MAILING_LIST_SECRET,
	readConfig,
	SITE_ORIGIN,
} from "../../../providers/env/env.ts";

const PATHS = { confirm: urls.confirm, leave: urls.leave } as const;

export type Purpose = keyof typeof PATHS;

const SHORTEST = 32;

function secret(): string {
	const held = Redacted.value(readConfig(MAILING_LIST_SECRET));
	if (held.length < SHORTEST) {
		throw new Error(
			`MAILING_LIST_SECRET is shorter than ${SHORTEST} characters; next: openssl rand -hex 32`,
		);
	}
	if (isDevelopmentSecret(held) && environment() !== "development") {
		throw new Error(
			"MAILING_LIST_SECRET is the one this repository shows for development; next: openssl rand -hex 32",
		);
	}
	return held;
}

const signed = (purpose: Purpose | "mailbox", text: string): string =>
	createHmac("sha256", secret())
		.update(`${purpose}:${text}`)
		.digest("base64url");

const tokenOf = (purpose: Purpose, id: string): string =>
	`${id}.${signed(purpose, id)}`;

/** The entry a token was made for, or nothing for a token altered or made for another purpose. */
function madeFor(purpose: Purpose, token: string): string | undefined {
	const [id = "", mac = "", ...more] = token.split(".");
	const given = Buffer.from(mac);
	const made = Buffer.from(signed(purpose, id));
	return more.length === 0 &&
		given.length === made.length &&
		timingSafeEqual(given, made)
		? id
		: undefined;
}

export const entryOf = gateway(
	(purpose: Purpose, token: string) =>
		Effect.sync(() => madeFor(purpose, token)),
	{ sends: false, reaches: "the links' secret" },
);

export const linkTo = gateway(
	(purpose: Purpose, id: string) =>
		Effect.sync(
			() =>
				new URL(
					`${PATHS[purpose]()}?token=${tokenOf(purpose, id)}`,
					readConfig(SITE_ORIGIN),
				).href,
		),
	{ sends: false, reaches: "the links' secret" },
);

/** One mailbox, one mark, which nobody without the secret can make or read back. */
export const markOf = gateway(
	(mailbox: string) => Effect.sync(() => signed("mailbox", mailbox)),
	{ sends: false, reaches: "the links' secret" },
);

export function verifyLinks(): void {
	secret();
	readConfig(SITE_ORIGIN);
}
