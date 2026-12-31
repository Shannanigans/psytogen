import { createHmac } from "node:crypto";
import { ipOf } from "@psytogen/flow";
import { WEBHOOK_SCHEMES as READ } from "@psytogen/mapper";
import { Redacted, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	provenCall,
	WEBHOOK_SCHEMES,
	WEBHOOK_TOLERANCE,
	type WebhookScheme,
	webhook,
} from "./webhook.js";

const SECRET = `whsec_${Buffer.from("not-a-real-secret-for-tests").toString("base64")}`;
const OTHER = `whsec_${Buffer.from("another-fake-secret").toString("base64")}`;
const NOW = 1_800_000_000_000;
const SECONDS = NOW / 1000;
const ADDRESS = ipOf({ ip: "192.0.2.1" });

const limits = {
	FLOWS: {},
	ADDRESS_WINDOW: undefined,
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: undefined,
	ADDRESSES: undefined,
	MAX_SIGNAL_BYTES: undefined,
};

const Paid = Schema.Struct({
	key: Schema.String,
	source: Schema.String,
	text: Schema.String,
});

const hookOf = (
	secret: string | undefined,
	scheme: WebhookScheme = "standard",
) =>
	webhook("Order.stripe", {
		scheme,
		secret: () => (secret === undefined ? undefined : Redacted.make(secret)),
		limits,
	});

const signed = (
	secret: string,
	id: string,
	seconds: number,
	body: string,
): Record<string, string> => {
	const key = Buffer.from(secret.slice("whsec_".length), "base64");
	const signature = createHmac("sha256", key)
		.update(`${id}.${seconds}.${body}`)
		.digest("base64");
	return {
		"webhook-id": id,
		"webhook-timestamp": String(seconds),
		"webhook-signature": `v1,${signature}`,
	};
};

const BODY = '{"source":"acct_1","text":"paid","key":"chosen"}';

const called = (
	headers: Record<string, string>,
	body: string = BODY,
	hook = hookOf(SECRET),
) =>
	provenCall(
		hook,
		Paid,
		{ headers, body: Buffer.from(body), address: ADDRESS },
		NOW,
	);

describe("a webhook's call", () => {
	test("a call signed as Standard Webhooks signs is run as its source's party with its delivery id under its gateway as the key; its body, id or timestamp changed, or another's secret, is refused 401", () => {
		const headers = signed(SECRET, "msg_1", SECONDS, BODY);
		const proven = {
			input: { key: "Order.stripe@msg_1", source: "acct_1", text: "paid" },
			caller: {
				source: "http",
				user: undefined,
				outside: "outside:Order.stripe/acct_1",
				address: ADDRESS,
			},
		};
		expect(called(headers)).toEqual(proven);
		expect(
			called({
				...headers,
				"webhook-signature": `v1,AAAA v2,x ${headers["webhook-signature"]}`,
			}),
		).toEqual(proven);
		for (const refused of [
			called(headers, `${BODY} `),
			called({ ...headers, "webhook-id": "msg_2" }),
			called({ ...headers, "webhook-timestamp": String(SECONDS + 1) }),
			called(signed(OTHER, "msg_1", SECONDS, BODY)),
		]) {
			expect(refused).toEqual({
				status: 401,
				refused:
					"no signature of the call is right: the body, its id or its timestamp differs from what was signed, or it was signed with another secret",
			});
		}
	});

	test("a timestamp past the tolerance either way, a header missing, an id refused, no secret set and a secret of no bytes are each refused 401", () => {
		for (const seconds of [
			SECONDS - WEBHOOK_TOLERANCE - 1,
			SECONDS + WEBHOOK_TOLERANCE + 1,
		]) {
			expect(called(signed(SECRET, "msg_1", seconds, BODY))).toEqual({
				status: 401,
				refused:
					"the call's webhook-timestamp is not a time in seconds within 300 seconds of this server's clock, so it may be a replay",
			});
		}
		const { "webhook-id": _, ...unnamed } = signed(
			SECRET,
			"msg_1",
			SECONDS,
			BODY,
		);
		expect(called(unnamed)).toHaveProperty("status", 401);
		expect(called(signed(SECRET, "a\nb", SECONDS, BODY))).toHaveProperty(
			"status",
			401,
		);
		for (const secret of [undefined, "whsec_", "", "whsec_!!!!"]) {
			expect(
				called(signed("whsec_", "msg_1", SECONDS, BODY), BODY, hookOf(secret)),
			).toEqual({
				status: 401,
				refused: "calls are not taken here yet",
			});
		}
	});

	test("a proven body that is no JSON object, a source naming no party and an input the service's schema refuses are each refused 400", () => {
		const answer = (body: string) =>
			called(signed(SECRET, "msg_1", SECONDS, body), body);
		expect(answer('﻿{"source":"acct_1","text":"paid"}')).toEqual({
			status: 400,
			refused: "the body is not JSON",
		});
		expect(answer('[{"source":"acct_1","text":"paid"}]')).toEqual({
			status: 400,
			refused: "the body is not a JSON object",
		});
		for (const source of ["", "acct#2"]) {
			expect(answer(JSON.stringify({ source, text: "paid" }))).toHaveProperty(
				"status",
				400,
			);
		}
		expect(answer('{"source":"acct_1"}')).toHaveProperty("status", 400);
		expect(() =>
			webhook("stripe", {
				scheme: "standard",
				secret: () => undefined,
				limits,
			}),
		).toThrow("names no gateway");
	});
});

const STRIPE = "whsec_not-a-real-stripe-secret";
const GITHUB = "not-a-real-github-secret";
const EVENT =
	'{"id":"evt_1","source":"acct_1","type":"payment_intent.succeeded"}';
const ISSUE = '{"action":"opened","source":"repo_1"}';
const AT = 1_800_000_000;

const answer = (
	scheme: WebhookScheme,
	secret: string | undefined,
	headers: Record<string, string>,
	body: string,
	seconds = AT,
) =>
	provenCall(
		hookOf(secret, scheme),
		Schema.Struct({ key: Schema.String, source: Schema.String }),
		{ headers, body: Buffer.from(body), address: ADDRESS },
		seconds * 1000,
	);

const hex = (secret: string, signed: string) =>
	createHmac("sha256", secret).update(signed).digest("hex");

const stripeSigned = (body: string, t = AT, secret = STRIPE) => ({
	"stripe-signature": `t=${t},v1=${hex(secret, `${t}.${body}`)}`,
});

const githubSigned = (body: string, secret = GITHUB) => ({
	"x-hub-signature-256": `sha256=${hex(secret, body)}`,
});

const from = (source: string, key: string) => ({
	input: { key, source },
	caller: {
		source: "http",
		user: undefined,
		outside: `outside:Order.stripe/${source}`,
		address: ADDRESS,
	},
});

describe("a webhook's call signed by each publisher's scheme", () => {
	test("each scheme's own published vector, and one computed by hand, is proven: Standard Webhooks' and GitHub's past the proof to the body, Stripe's and GitHub's by hand to their delivery ids", () => {
		expect(
			answer(
				"standard",
				`whsec_${"MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"}`,
				{
					"webhook-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
					"webhook-timestamp": "1614265330",
					"webhook-signature":
						"v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
				},
				'{"test": 2432232314}',
				1614265330,
			),
		).toHaveProperty("status", 400);
		expect(
			answer(
				"github",
				"It's a Secret to Everybody",
				{
					"x-hub-signature-256":
						"sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
				},
				"Hello, World!",
			),
		).toEqual({ status: 400, refused: "the body is not JSON" });
		expect(
			answer(
				"stripe",
				STRIPE,
				{
					"stripe-signature":
						"t=1800000000,v1=642ae5444ceef4bb5d0b46f3d98b4976030fee4a5d5afb0bd60f589d53eb37a4",
				},
				EVENT,
			),
		).toEqual(from("acct_1", "Order.stripe@evt_1"));
		expect(
			answer(
				"github",
				GITHUB,
				{
					"x-hub-signature-256":
						"sha256=e59a55aaae4f4c12afdc818b5c9c400f9ff1b7367fa428c119adb589b442783d",
				},
				ISSUE,
			),
		).toEqual(
			from(
				"repo_1",
				"Order.stripe@9287f269d32d547835538813bd47c51e1321d1ecc198bb0a28a8b9a9a9dd8e93",
			),
		);
		expect([...READ]).toEqual([...WEBHOOK_SCHEMES]);
	});

	test("Stripe's: several v1 one of them right, a v0 beside them, proven; the body or its t changed, another's secret, a v0 alone, a v1 in upper case or past its 64 hex digits each refused 401", () => {
		const signed = stripeSigned(EVENT)["stripe-signature"];
		const v1 = signed.split(",")[1];
		expect(
			answer(
				"stripe",
				STRIPE,
				{
					"stripe-signature": `t=${AT},v0=${"0".repeat(64)},v1=${"f".repeat(64)},${v1}`,
				},
				EVENT,
			),
		).toEqual(from("acct_1", "Order.stripe@evt_1"));
		for (const headers of [
			{ "stripe-signature": signed.replace(`t=${AT}`, `t=${AT + 1}`) },
			stripeSigned(EVENT, AT, "whsec_another-fake-secret"),
			{
				"stripe-signature": `t=${AT},v0=${hex(STRIPE, `${AT}.${EVENT}`)},v1=${"0".repeat(64)}`,
			},
			{
				"stripe-signature": signed.replace(/v1=[0-9a-f]+/, (v) =>
					v.toUpperCase().replace("V1", "v1"),
				),
			},
			{ "stripe-signature": `${signed}0` },
		]) {
			expect(answer("stripe", STRIPE, headers, EVENT)).toEqual({
				status: 401,
				refused:
					"no signature of the call is right: the body or its timestamp differs from what was signed, or it was signed with another secret",
			});
		}
		expect(
			answer("stripe", STRIPE, stripeSigned(EVENT), `${EVENT} `),
		).toHaveProperty("status", 401);
	});

	test("Stripe's: a t past the tolerance either way, the header missing, two t or no v1, no secret, a secret of no bytes or only its prefix, and a proven body naming no event id are each refused 401", () => {
		for (const t of [AT - WEBHOOK_TOLERANCE - 1, AT + WEBHOOK_TOLERANCE + 1]) {
			expect(answer("stripe", STRIPE, stripeSigned(EVENT, t), EVENT)).toEqual({
				status: 401,
				refused:
					"the call's Stripe-Signature t is not a time in seconds within 300 seconds of this server's clock, so it may be a replay",
			});
		}
		const signed = stripeSigned(EVENT)["stripe-signature"];
		for (const headers of [
			{},
			{ "stripe-signature": `t=${AT},${signed}` },
			{ "stripe-signature": `t=${AT}` },
		]) {
			expect(answer("stripe", STRIPE, headers, EVENT)).toHaveProperty(
				"status",
				401,
			);
		}
		for (const secret of [undefined, "", "whsec_"]) {
			expect(
				answer("stripe", secret, stripeSigned(EVENT, AT, secret ?? ""), EVENT),
			).toEqual({
				status: 401,
				refused: "calls are not taken here yet",
			});
		}
		for (const body of [
			'{"source":"acct_1"}',
			'{"id":"","source":"acct_1"}',
			"[1]",
		]) {
			expect(answer("stripe", STRIPE, stripeSigned(body), body)).toEqual({
				status: 401,
				refused:
					"the call's delivery id is refused: 1 to 256 characters, none a control character",
			});
		}
	});

	test("GitHub's: the body is the one thing signed, so its digest is the delivery id and a repeat under another X-GitHub-Delivery is the same call; the body changed, another's secret, sha1 alone, no sha256= or the header missing, and no secret are each refused 401", () => {
		const proven = answer(
			"github",
			GITHUB,
			{ ...githubSigned(ISSUE), "x-github-delivery": "one" },
			ISSUE,
		);
		expect(
			answer(
				"github",
				GITHUB,
				{ ...githubSigned(ISSUE), "x-github-delivery": "another" },
				ISSUE,
			),
		).toEqual(proven);
		expect(proven).toHaveProperty(
			"input.key",
			`Order.stripe@${"9287f269d32d547835538813bd47c51e1321d1ecc198bb0a28a8b9a9a9dd8e93"}`,
		);
		for (const [headers, body] of [
			[githubSigned(ISSUE), `${ISSUE} `],
			[githubSigned(ISSUE, "another-fake-secret"), ISSUE],
			[{ "x-hub-signature-256": hex(GITHUB, ISSUE) }, ISSUE],
		] as const) {
			expect(answer("github", GITHUB, headers, body)).toEqual({
				status: 401,
				refused:
					"no signature of the call is right: the body differs from what was signed, or it was signed with another secret",
			});
		}
		for (const headers of [
			{
				"x-hub-signature": `sha1=${createHmac("sha1", GITHUB).update(ISSUE).digest("hex")}`,
			},
			{},
		]) {
			expect(answer("github", GITHUB, headers, ISSUE)).toEqual({
				status: 401,
				refused: "the call is not signed: X-Hub-Signature-256 is required",
			});
		}
		for (const secret of [undefined, ""]) {
			expect(answer("github", secret, githubSigned(ISSUE, ""), ISSUE)).toEqual({
				status: 401,
				refused: "calls are not taken here yet",
			});
		}
		expect(() =>
			webhook("Order.stripe", {
				scheme: "svix" as WebhookScheme,
				secret: () => undefined,
				limits,
			}),
		).toThrow("names no scheme");
	});
});
