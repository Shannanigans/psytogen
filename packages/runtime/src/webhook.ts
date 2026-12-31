import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
	type Address,
	type Calling,
	recipientOf,
	type ServiceInput,
} from "@psytogen/flow";
import { Redacted, Schema } from "effect";
import { addressCapsOf, admit, type Caps } from "./caps.js";
import { tellLog } from "./refusal.js";

export const WEBHOOK_TOLERANCE = 5 * 60;

const MOST_ID = 256;
const DIGEST_BYTES = 32;
const HEX_DIGEST = /^[0-9a-f]{64}$/;
const GATEWAY = /^[A-Z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/;

export type WebhookLimits = Caps & {
	readonly MAX_SIGNAL_BYTES: number | undefined;
};

type Headers = Readonly<Record<string, string | string[] | undefined>>;

const header = (headers: Headers, name: string): string | undefined => {
	const value = headers[name];
	return typeof value === "string" ? value : undefined;
};

type Proof =
	| { readonly id: unknown }
	| { readonly refused: string }
	| { readonly differs: string };

type Scheme = {
	readonly key: (secret: string) => Buffer;
	readonly prove: (
		key: Buffer,
		headers: Headers,
		raw: Uint8Array,
		now: number,
	) => Proof;
};

const unprefixed = (secret: string): string =>
	secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;

const fresh = (timestamp: string, now: number): boolean =>
	/^\d{1,12}$/.test(timestamp) &&
	Math.abs(now / 1000 - Number(timestamp)) <= WEBHOOK_TOLERANCE;

const stale = (what: string): Proof => ({
	refused: `the call's ${what} is not a time in seconds within ${WEBHOOK_TOLERANCE} seconds of this server's clock, so it may be a replay`,
});

const unsigned = (what: string): Proof => ({
	refused: `the call is not signed: ${what}`,
});

const signedBy = (key: Buffer, signed: string, raw: Uint8Array): Buffer =>
	createHmac("sha256", key).update(signed, "latin1").update(raw).digest();

const oneOf = (given: readonly Buffer[], expected: Buffer): boolean =>
	given.some(
		(bytes) =>
			bytes.length === DIGEST_BYTES && timingSafeEqual(bytes, expected),
	);

const hexOf = (text: string): Buffer =>
	HEX_DIGEST.test(text) ? Buffer.from(text, "hex") : Buffer.alloc(0);

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const idIn = (raw: Uint8Array): unknown => {
	try {
		const body: unknown = JSON.parse(UTF8.decode(raw));
		return typeof body === "object" && body !== null && !Array.isArray(body)
			? (body as { readonly id?: unknown }).id
			: undefined;
	} catch {
		return undefined;
	}
};

const standard: Scheme = {
	key: (secret) => Buffer.from(unprefixed(secret), "base64"),
	prove: (key, headers, raw, now) => {
		const id = header(headers, "webhook-id");
		const timestamp = header(headers, "webhook-timestamp");
		const signatures = header(headers, "webhook-signature");
		if (
			id === undefined ||
			timestamp === undefined ||
			signatures === undefined
		) {
			return unsigned(
				"webhook-id, webhook-timestamp and webhook-signature are each required",
			);
		}
		if (!fresh(timestamp, now)) return stale("webhook-timestamp");
		const given = signatures.split(" ").flatMap((each) => {
			const [version, value] = each.split(",");
			return version === "v1" && value !== undefined
				? [Buffer.from(value, "base64")]
				: [];
		});
		return oneOf(given, signedBy(key, `${id}.${timestamp}.`, raw))
			? { id }
			: { differs: "the body, its id or its timestamp" };
	},
};

const stripe: Scheme = {
	key: (secret) =>
		unprefixed(secret) === "" ? Buffer.alloc(0) : Buffer.from(secret, "utf8"),
	prove: (key, headers, raw, now) => {
		const signature = header(headers, "stripe-signature");
		if (signature === undefined)
			return unsigned("Stripe-Signature is required");
		const pairs = signature.split(",").map((each) => {
			const at = each.indexOf("=");
			return at < 0 ? [each, ""] : [each.slice(0, at), each.slice(at + 1)];
		});
		const times = pairs.filter(([name]) => name === "t");
		const given = pairs.filter(([name]) => name === "v1");
		const timestamp = times[0]?.[1];
		if (times.length !== 1 || timestamp === undefined || given.length === 0) {
			return unsigned("Stripe-Signature holds one t and one or more v1");
		}
		if (!fresh(timestamp, now)) return stale("Stripe-Signature t");
		return oneOf(
			given.map(([, value]) => hexOf(value ?? "")),
			signedBy(key, `${timestamp}.`, raw),
		)
			? { id: idIn(raw) }
			: { differs: "the body or its timestamp" };
	},
};

const github: Scheme = {
	key: (secret) => Buffer.from(secret, "utf8"),
	prove: (key, headers, raw) => {
		const signature = header(headers, "x-hub-signature-256");
		if (signature === undefined)
			return unsigned("X-Hub-Signature-256 is required");
		const given = signature.startsWith("sha256=")
			? [hexOf(signature.slice("sha256=".length))]
			: [];
		return oneOf(given, signedBy(key, "", raw))
			? { id: createHash("sha256").update(raw).digest("hex") }
			: { differs: "the body" };
	},
};

const SCHEMES = { standard, stripe, github } as const;

export type WebhookScheme = keyof typeof SCHEMES;

export const WEBHOOK_SCHEMES = Object.keys(SCHEMES) as readonly WebhookScheme[];

export interface Webhook {
	readonly gateway: string;
	readonly scheme: WebhookScheme;
	readonly secret: () => Redacted.Redacted<string> | undefined;
	readonly limits: WebhookLimits;
}

export const webhook = (
	gateway: string,
	options: Omit<Webhook, "gateway">,
): Webhook => {
	if (!GATEWAY.test(gateway)) {
		throw new Error(
			`webhook: ${JSON.stringify(gateway)} names no gateway: <Module>.<name>, as add gateway took it`,
		);
	}
	if (!Object.hasOwn(SCHEMES, options.scheme)) {
		throw new Error(
			`webhook: ${JSON.stringify(options.scheme)} names no scheme: one of ${WEBHOOK_SCHEMES.join(", ")}`,
		);
	}
	return { gateway, ...options };
};

const provenBy = (
	hook: Webhook,
	headers: Headers,
	raw: Uint8Array,
	now: number,
): { readonly id: string } | { readonly refused: string } => {
	const scheme = SCHEMES[hook.scheme];
	const secret = hook.secret();
	const key =
		secret === undefined ? undefined : scheme.key(Redacted.value(secret));
	if (key === undefined || key.length === 0) {
		tellLog(
			`${hook.gateway}'s webhook has no secret set, so no call to it is proven; next: set it, as .env.example names it`,
		);
		return { refused: "calls are not taken here yet" };
	}
	const proof = scheme.prove(key, headers, raw, now);
	if ("refused" in proof) return proof;
	if ("differs" in proof) {
		tellLog(
			`a call to ${hook.gateway}'s webhook was not signed with its secret; next: where its system sent it, set the secret that system signs with, as .env.example names it`,
		);
		return {
			refused: `no signature of the call is right: ${proof.differs} differs from what was signed, or it was signed with another secret`,
		};
	}
	const { id } = proof;
	if (
		typeof id !== "string" ||
		id === "" ||
		id.length > MOST_ID ||
		// biome-ignore lint/suspicious/noControlCharactersInRegex: a control character is what is refused
		/[\u0000-\u001f\u007f]/.test(id)
	) {
		return {
			refused: `the call's delivery id is refused: 1 to ${MOST_ID} characters, none a control character`,
		};
	}
	return { id };
};

const outsideCaller = (
	hook: Webhook,
	source: unknown,
	address: Address,
): Calling | { readonly problem: string } => {
	if (typeof source !== "string") {
		tellLog(
			`the input of the service ${hook.gateway}'s webhook runs holds no source, so no call to it is taken; next: give it the field source, a text`,
		);
		return { problem: "calls are not taken here yet" };
	}
	const read = recipientOf(`outside:${hook.gateway}/${source}`);
	if (typeof read !== "string") {
		return {
			problem: `the source ${JSON.stringify(source)} cannot be taken: ${read.problem}`,
		};
	}
	return {
		source: "http",
		user: undefined,
		outside: read as `outside:${string}`,
		address,
	};
};

export type ProvenCall<I> =
	| { readonly input: I; readonly caller: Calling }
	| { readonly status: 400 | 401; readonly refused: string };

export const provenCall = <S extends ServiceInput>(
	hook: Webhook,
	input: S,
	call: {
		readonly headers: Headers;
		readonly body: unknown;
		readonly address: Address;
	},
	now: number = Date.now(),
): ProvenCall<S["Type"]> => {
	const raw = call.body instanceof Uint8Array ? call.body : new Uint8Array(0);
	const proof = provenBy(hook, call.headers, raw, now);
	if ("refused" in proof) return { status: 401, refused: proof.refused };
	let body: unknown;
	try {
		body = JSON.parse(UTF8.decode(raw));
	} catch {
		return { status: 400, refused: "the body is not JSON" };
	}
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		return { status: 400, refused: "the body is not a JSON object" };
	}
	const decoded = Schema.decodeUnknownResult(input)({
		...body,
		key: `${hook.gateway}@${proof.id}`,
	});
	if (decoded._tag === "Failure") {
		return { status: 400, refused: decoded.failure.message };
	}
	const caller = outsideCaller(
		hook,
		(decoded.success as { readonly source?: unknown }).source,
		call.address,
	);
	return "problem" in caller
		? { status: 400, refused: caller.problem }
		: { input: decoded.success, caller };
};

export const countCall = (address: Address, caps: Caps): void =>
	admit("signals", address, addressCapsOf(caps));
