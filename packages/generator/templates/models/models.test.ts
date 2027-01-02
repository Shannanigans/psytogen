import { inspect } from "node:util";
import {
	Bill,
	type Bills,
	type History,
	type ModelRequest,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { keysUnset } from "../env/env.ts";
import { google } from "./adapters/model/google/index.ts";
import { announceModels, RATES, realHistory } from "./models.ts";
import { on, ratesOf } from "./ports/model.ts";

const KEY = "GOOGLE_GENERATIVE_AI_API_KEY";

const MODEL = on(google, "gemini-2.5-flash");

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const REQUEST: ModelRequest = {
	messages: [{ role: "user", text: "hello" }],
	tools: [],
};

const CASES: ReadonlyArray<
	readonly [
		string | undefined,
		string | undefined,
		"google" | "development" | "refused",
	]
> = [
	["production", "a-key", "google"],
	["development", "a-key", "google"],
	["development", undefined, "development"],
	["development", "  ", "development"],
	["production", undefined, "refused"],
	["production", "", "refused"],
	["production", "  ", "refused"],
	[undefined, undefined, "refused"],
	["", undefined, "refused"],
	["staging", undefined, "refused"],
	["prodution", undefined, "refused"],
	["Development", undefined, "refused"],
	["test", undefined, "refused"],
];

test.each(CASES)("NODE_ENV %j, key %j: %s", async (mode, key, answers) => {
	vi.stubEnv("NODE_ENV", mode);
	vi.stubEnv(KEY, key);
	vi.spyOn(process.stderr, "write").mockImplementation(() => true);
	if (answers === "refused") {
		expect(() => MODEL.id).toThrow(KEY);
		expect(keysUnset()).toContain(KEY);
		expect(() => announceModels()).toThrow(KEY);
		await expect(Effect.runPromise(MODEL.call(REQUEST))).rejects.toThrow(KEY);
		return;
	}
	expect(keysUnset()).not.toContain(KEY);
	expect(MODEL.id).toBe(
		answers === "development" ? "development" : "gemini-2.5-flash",
	);
	expect(MODEL.bound).toEqual(
		answers === "development"
			? undefined
			: { adapter: "model.google", model: "gemini-2.5-flash" },
	);
	if (answers === "development") {
		expect(await Effect.runPromise(MODEL.call(REQUEST))).toEqual({
			text: expect.stringContaining(
				'not a real model, it calls no tool and costs nothing] You said: "hello"',
			),
			usage: { model: "development", input: 0, output: 0 },
		});
	}
});

test("a call through the port is billed at its rate to whatever runs it, one that streams too, with no word of it from the code that called", async () => {
	const answered = {
		text: "hi",
		usage: { model: "gemini-2.5-flash", input: 1_000_000, output: 0 },
	};
	const model = on(
		{
			...google,
			make: () => ({
				...google.make(),
				model: (id) =>
					Effect.succeed({ id, call: () => Effect.succeed(answered) }),
			}),
		},
		"gemini-2.5-flash",
	);
	const bill: Bills = { open: [], lost: [] };
	await Effect.runPromise(
		model
			.call(REQUEST)
			.pipe(
				Effect.andThen(
					model.stream?.(REQUEST, () => Effect.void) ?? Effect.void,
				),
				Effect.provideService(Bill, bill),
			),
	);
	expect(bill.open.map(({ cost }) => cost)).toEqual(
		[1, 2].map(() =>
			expect.objectContaining({
				model: "gemini-2.5-flash",
				credits: expect.any(Number),
			}),
		),
	);
});

test("under NODE_ENV=development with no key, who answers is said once on stderr, however often the models are asked", async () => {
	vi.resetModules();
	vi.stubEnv("NODE_ENV", "development");
	vi.stubEnv(KEY, undefined);
	const written = vi
		.spyOn(process.stderr, "write")
		.mockImplementation(() => true);
	const ports = await import("./ports/model.ts");
	const adapters = await import("./adapters/model/google/index.ts");
	const model = ports.on(adapters.google, "gemini-2.5-flash");
	expect(model.id).toBe("development");
	expect(model.id).toBe("development");
	expect(written).toHaveBeenCalledTimes(1);
	expect(written).toHaveBeenCalledWith(
		expect.stringContaining(`${KEY} is not set`),
	);
});

test("a history the development model answered in is refused, naming the step; one a scripted model answered is kept", () => {
	const history = (answered: string): History => ({
		id: "Order.triage:c-1",
		facts: [
			{
				entityId: "Order.triage:c-1",
				seq: 3,
				kind: "step_completed",
				payload: {
					type: "step_completed",
					step: "turn-1-1",
					cost: { model: "default", answered, input: 0, output: 0 },
				},
				recordedAt: new Date(0),
				version: 1,
			},
		],
	});
	expect(() => realHistory(history("development"))).toThrow(
		"Order.triage:c-1 turn-1-1",
	);
	expect(realHistory(history("scripted"))).toEqual(history("scripted"));
});

const REFUSED =
	"the key holds a space, a line break or another character outside visible ASCII (! to ~); give it as the provider issued it";

test("a production call sends the handed key, and the failure holds none of it", async () => {
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv(KEY, "fake-key-handed");
	const headers: Array<string | null> = [];
	vi.stubGlobal(
		"fetch",
		(_url: unknown, init?: { readonly headers?: Headers }) => {
			headers.push(new Headers(init?.headers).get("x-goog-api-key"));
			return Promise.reject(new Error("no request"));
		},
	);
	const failed = await Effect.runPromise(Effect.flip(MODEL.call(REQUEST)));
	expect(headers).toEqual(["fake-key-handed"]);
	expect(inspect(failed)).not.toContain("fake-key");
});

test.each(["production", "development"] as const)(
	"NODE_ENV %s: a key outside visible ASCII is refused at the start in one line naming nothing of it, and a plain key is not",
	(mode) => {
		vi.stubEnv("NODE_ENV", mode);
		for (const key of ["fake-key-line\nbreak", "fake-key-\u2603"]) {
			vi.stubEnv(KEY, key);
			expect(() => announceModels()).toThrow(
				new Error(`models: ${KEY} is refused: ${REFUSED}`),
			);
		}
		vi.stubEnv(KEY, "fake-key-plain");
		expect(() => announceModels()).not.toThrow();
	},
);

test("a provider's key is asked for once a model is bound to it and not before, and an unset one is named beside every other unset variable", async () => {
	vi.resetModules();
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv("DATABASE_URL", undefined);
	vi.stubEnv("XAI_API_KEY", undefined);
	const keys = await import("./keys.ts");
	const ports = await import("./ports/model.ts");
	const { xai } = await import("./adapters/model/xai/index.ts");
	const env = await import("../env/env.ts");
	expect(keys.used(xai)).toBe(false);
	expect(env.keysUnset()).toEqual([]);
	ports.on(xai, "grok-4.3");
	expect(keys.used(xai)).toBe(true);
	expect(env.keysUnset()).toEqual(["XAI_API_KEY"]);
	vi.stubEnv("XAI_API_KEY", "a-key");
	expect(env.keysUnset()).toEqual([]);
	expect(env.keysNeeded()).toEqual(["XAI_API_KEY"]);
	vi.stubEnv("XAI_API_KEY", undefined);
	for (const read of [
		() => env.readConfig(env.DATABASE_URL),
		() => keys.announce(),
	]) {
		expect(read).toThrow(/^DATABASE_URL\b.*\bXAI_API_KEY are not set\. /);
	}
});

test("a model whose adapter does not stream gives its whole text at once", async () => {
	const said: string[] = [];
	const adapter = {
		...google,
		make: () => ({
			...google.make(),
			model: () =>
				Effect.succeed({
					call: () =>
						Effect.succeed({
							text: "all of it",
							usage: { model: "gemini-2.5-flash", input: 1, output: 1 },
						}),
				}),
		}),
	};
	const { stream } = on(adapter, "gemini-2.5-flash");
	await Effect.runPromise(
		stream?.(REQUEST, (text) => Effect.sync(() => void said.push(text))) ??
			Effect.void,
	);
	expect(said).toEqual(["all of it"]);
});

test("a name is priced by the adapter it is bound to, with no key set; a model its adapter gives no rate for is refused as it is bound, and so is a model bound to no adapter", async () => {
	vi.stubEnv("NODE_ENV", "test");
	vi.stubEnv(KEY, undefined);
	const { rate } = google.make();
	expect(ratesOf({ one: MODEL })).toEqual({
		one: await Effect.runPromise(rate("gemini-2.5-flash")),
	});
	expect(RATES.default).toBeDefined();
	expect(() => on(google, "no-such-model")).toThrow(
		"the adapter google gives no rate for no-such-model",
	);
	expect(() => ratesOf({ one: { call: () => Effect.die("never") } })).toThrow(
		"one is bound to no adapter",
	);
});
