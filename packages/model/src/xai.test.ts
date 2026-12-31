import type { Model, ModelRequest, Usage } from "@psytogen/flow";
import { modelContract, UsageSoFar } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_XAI_MODEL } from "./rates.js";
import { xaiModel } from "./xai.js";

type Item = Record<string, unknown>;

const ANSWERED = "grok-answered";

const USAGE = {
	input_tokens: 12,
	output_tokens: 3,
	input_tokens_details: { cached_tokens: 4 },
};

const ASKED: ModelRequest = {
	messages: [{ role: "user", text: "p" }],
	tools: [],
};

const said = (text: string): Item => ({
	type: "message",
	id: "msg-1",
	role: "assistant",
	status: "completed",
	content: [{ type: "output_text", text }],
});

const call = (id: string, orderId: string): Item => ({
	type: "function_call",
	id: `item-${id}`,
	call_id: id,
	name: "lookup",
	arguments: JSON.stringify({ orderId }),
	status: "completed",
});

const whole = (output: ReadonlyArray<Item>, usage: unknown = USAGE) => ({
	id: "r-1",
	object: "response",
	created_at: 0,
	model: ANSWERED,
	status: "completed",
	output,
	usage,
});

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", "retry-after-ms": "0" },
	});

const events = (sent: ReadonlyArray<Item>) =>
	new Response(sent.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
		status: 200,
		headers: { "content-type": "text/event-stream" },
	});

const began = {
	type: "response.created",
	response: { ...whole([]), status: "in_progress", usage: null },
};

const delta = (text: string) => ({
	type: "response.output_text.delta",
	item_id: "msg-1",
	output_index: 0,
	content_index: 0,
	delta: text,
});

const answered = (output: ReadonlyArray<Item>, usage: unknown = USAGE) =>
	events([
		began,
		...output.flatMap((item, output_index) => {
			const text = (item.content as [{ text: string }] | undefined)?.[0].text;
			return [
				{
					type: "response.output_item.added",
					item: text === undefined ? item : { ...item, content: [] },
					output_index,
				},
				...(text === undefined
					? []
					: [delta(text.slice(0, 2)), delta(text.slice(2))]),
				{ type: "response.output_item.done", item, output_index },
			];
		}),
		{ type: "response.completed", response: whole(output, usage) },
	]);

const fetching = (
	reply: (body: string, streams: boolean) => Response,
): { url: string; key: string | null; body: string }[] => {
	const requests: { url: string; key: string | null; body: string }[] = [];
	vi.stubGlobal(
		"fetch",
		async (url: unknown, init?: { body?: unknown; headers?: Headers }) => {
			const body = String(init?.body);
			requests.push({
				url: String(url),
				key: new Headers(init?.headers).get("authorization"),
				body,
			});
			return reply(body, JSON.parse(body).stream === true);
		},
	);
	return requests;
};

const model = xaiModel({ apiKey: () => Redacted.make("fake-key-handed") });

const streamOf = <E>(each: Model<E>): NonNullable<Model<E>["stream"]> => {
	if (each.stream === undefined) throw new Error("the adapter has no stream");
	return each.stream;
};

const both = (each: typeof model = model, request: ModelRequest = ASKED) => [
	each.call(request),
	streamOf(each)(request, () => Effect.void),
];

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("xaiModel", () => {
	it("passes the model contract offline through call and stream: xAI's wire format behind the stubbed global fetch, the image inline, nothing kept there, the key apiKey's alone", async () => {
		vi.stubEnv("XAI_API_KEY", "fake-key-env");
		const replies: ReadonlyArray<readonly [string, ReadonlyArray<Item>]> = [
			["the status the tool answered", [said("Shipped")]],
			["lookup twice in one reply", [call("c-2", "o-1"), call("c-3", "o-2")]],
			["Call the tool lookup with the input", [call("c-1", "o-1")]],
			["a clear daytime sky", [said("Blue")]],
			["the capital of France", [said("Paris")]],
			["Eiffel Tower", [said('{"city":"Paris","country":"France"}')]],
			["the colour that fills this image", [said("Red")]],
		];
		const requests = fetching((body, streams) => {
			const output = replies.find(([marker]) => body.includes(marker))?.[1];
			if (output === undefined) return json("no case of the contract", 500);
			return streams ? answered(output) : json(whole(output));
		});
		expect(await Effect.runPromise(modelContract(model))).toEqual([]);
		expect(requests).toHaveLength(14);
		const bodies = requests.map((each) => JSON.parse(each.body));
		expect(new Set(requests.map((each) => each.url))).toEqual(
			new Set(["https://api.x.ai/v1/responses"]),
		);
		expect(new Set(requests.map((each) => each.key))).toEqual(
			new Set(["Bearer fake-key-handed"]),
		);
		expect(bodies.map((each) => [each.model, each.store])).toEqual(
			bodies.map(() => [DEFAULT_XAI_MODEL, false]),
		);
		expect(bodies[6].input.at(-1).content[1]).toMatchObject({
			type: "input_image",
			image_url: expect.stringMatching(/^data:image\/png;base64,iVBORw0KGgo/),
		});
	});

	it("answers under the id xAI answered with, its cached tokens beside its input, through call and stream", async () => {
		fetching((_, streams) =>
			streams ? answered([said("hello")]) : json(whole([said("hello")])),
		);
		for (const each of both()) {
			expect(await Effect.runPromise(each)).toMatchObject({
				text: "hello",
				usage: { model: ANSWERED, input: 12, output: 3, cached: 4 },
			});
		}
	});

	it("a failure whose words repeat the key holds none of it, the provider's status and its stream's event alike", async () => {
		const key = "fake-key-repeated";
		const each = xaiModel({ apiKey: () => Redacted.make(key), maxRetries: 0 });
		const words = `Incorrect API key provided: ${key}`;
		const reasons = async () => {
			const failed = both(each).map((asked) =>
				Effect.runPromise(Effect.flip(asked)),
			);
			return (await Promise.all(failed)).map((error) => error.reason);
		};
		for (const status of [401, 503]) {
			fetching(() => json({ code: "bad", error: words }, status));
			for (const reason of await reasons()) {
				expect(reason).toContain("Incorrect API key provided: [the key]");
			}
		}
		fetching((_, streams) =>
			streams
				? events([began, { type: "error", code: "x", message: words }])
				: json({ code: "bad", error: words }, 400),
		);
		expect((await reasons()).join()).not.toContain(key);
	});

	it("tells a file that is no image xAI takes by its kind and size in its place, and sends no bytes of it", async () => {
		const requests = fetching((_, streams) =>
			streams ? answered([said("hello")]) : json(whole([said("hello")])),
		);
		const files = [
			{
				type: "file" as const,
				mediaType: "application/pdf",
				bytes: new Uint8Array([37, 80, 68, 70]),
			},
			{
				type: "file" as const,
				mediaType: "image/gif",
				bytes: new Uint8Array([71, 73, 70]),
			},
		];
		const request = {
			...ASKED,
			messages: [{ role: "user" as const, text: "read it", files }],
		};
		for (const each of both(model, request)) await Effect.runPromise(each);
		expect(
			requests.map((each) => JSON.parse(each.body).input.at(-1).content),
		).toEqual(
			[1, 2].map(() => [
				{ type: "input_text", text: "read it" },
				{
					type: "input_text",
					text: "[a file this model cannot read: application/pdf of 4 bytes]",
				},
				{
					type: "input_text",
					text: "[a file this model cannot read: image/gif of 3 bytes]",
				},
			]),
		);
	});

	it("a stream that breaks tells the counts it had reported, and none where it had reported none", async () => {
		const breaking = async (usage: unknown) => {
			const used: Array<Usage> = [];
			const failed = (code: string) => ({
				type: "response.failed",
				response: { error: { code, message: "cut" }, usage },
			});
			fetching(() =>
				events([
					began,
					{
						type: "response.output_item.added",
						item: { ...said("par"), content: [] },
						output_index: 0,
					},
					delta("par"),
					failed("bad_request"),
				]),
			);
			const error = await Effect.runPromise(
				Effect.flip(streamOf(model)(ASKED, () => Effect.void)).pipe(
					Effect.provideService(UsageSoFar, (each) => {
						used.push(each);
					}),
				),
			);
			return { tag: error._tag, used };
		};
		expect(await breaking(USAGE)).toEqual({
			tag: "ModelCallFailed",
			used: [{ model: DEFAULT_XAI_MODEL, input: 12, output: 3, cached: 4 }],
		});
		expect((await breaking(null)).used).toEqual([]);
	});

	it("is unavailable where xAI's status, or the event that ends its stream, may be tried again, and failed otherwise", async () => {
		const tags = async () =>
			Promise.all(
				both(
					xaiModel({ apiKey: () => Redacted.make("fake-key"), maxRetries: 0 }),
				).map(
					async (each) => (await Effect.runPromise(Effect.flip(each)))._tag,
				),
			);
		fetching(() => json({ code: "busy", error: "try later" }, 503));
		expect(await tags()).toEqual(["ModelUnavailable", "ModelUnavailable"]);
		fetching(() => json({ code: "bad", error: "no such model" }, 404));
		expect(await tags()).toEqual(["ModelCallFailed", "ModelCallFailed"]);
		const ending = (code: string) =>
			fetching((_, streams) =>
				streams
					? events([began, { type: "error", code, message: "ended" }])
					: json({ code, error: "ended" }, 400),
			);
		ending("overloaded_error");
		expect((await tags())[1]).toBe("ModelUnavailable");
		ending("bad_request");
		expect((await tags())[1]).toBe("ModelCallFailed");
		const requests = ending("overloaded_error");
		await Effect.runPromise(
			Effect.flip(streamOf(model)(ASKED, () => Effect.void)),
		);
		expect(requests).toHaveLength(1);
	});

	it("a reply without its counts answers each as not a number, asked for once", async () => {
		const requests = fetching((_, streams) =>
			streams
				? answered([said("hello")], null)
				: json(whole([said("hello")], null)),
		);
		for (const each of both()) {
			expect((await Effect.runPromise(each)).usage).toMatchObject({
				input: Number.NaN,
				output: Number.NaN,
			});
		}
		expect(requests).toHaveLength(2);
	});

	it("a key empty or outside visible ASCII fails the call in words that hold none of it, no request made", async () => {
		const requests = fetching(() => json({}, 500));
		for (const key of [" ", "fake-key\nbroken"]) {
			for (const each of both(xaiModel({ apiKey: () => Redacted.make(key) }))) {
				const failed = await Effect.runPromise(Effect.flip(each));
				expect(failed._tag).toBe("ModelCallFailed");
				expect(failed.message).toMatch(/^Error: the key /);
				expect(failed.message).not.toContain("fake-key");
			}
		}
		expect(requests).toEqual([]);
	});
});
