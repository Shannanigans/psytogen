import {
	type Address,
	Caller,
	type Calling,
	flow,
	inboxOf,
	ipOf,
	memoryStore,
	partyOf,
	provideCaller,
	refuse,
	runService,
	type Service,
	type ServiceInput,
	type ServiceNeeds,
	StaleWrite,
	type Store,
	service,
	signal,
	stageMessage,
	stageSignal,
	stageStart,
	staleRefused,
	startIdProblem,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
	type AddressCaps,
	addressCapsOf,
	addressesCounted,
	admit,
	type Caps,
	capped,
	countUnwritten,
	networkOf,
	OTHERS,
	readOnce,
	TooManyRequests,
	useAddressCaps,
} from "./caps.js";

const NAME = "Address.count";

const definition = flow(NAME, () => Effect.succeed("done"), {
	version: "1",
	input: Schema.Struct({ id: Schema.String }),
	waits: { go: { answer: "anyone", payload: Schema.Unknown } },
});

const LIMITS: Caps = {
	FLOWS: {},
	ADDRESS_WINDOW: "1 hour",
	ADDRESS_STARTS: 60,
	ADDRESS_SIGNALS: 600,
	ADDRESSES: 100_000,
};

const starting = service({
	name: "starting",
	description: "Begins this file's flow for its caller.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const problem = startIdProblem(`${NAME}:${id}`);
			if (problem !== undefined) return yield* refuse(problem, "another id");
			const started = yield* Effect.orDie(
				stageStart(
					definition,
					`${NAME}:${id}`,
					{ id },
					{ by: partyOf(caller) },
				),
			);
			return { id: `${NAME}:${id}`, started };
		}),
});

const countSignal = service({
	name: "countSignal",
	description: "Sends the flow a signal.",
	input: Schema.Struct({
		id: Schema.String,
		name: Schema.String,
		payload: Schema.Unknown,
	}),
	run: ({ id, name, payload }) =>
		Effect.gen(function* () {
			yield* Effect.orDie(
				stageSignal(definition, `${NAME}:${id}`, name, payload),
			);
			return { id };
		}),
});

const noting = service({
	name: "noting",
	description: "Sends a person a note.",
	input: Schema.Struct({ text: Schema.String }),
	run: ({ text }) => Effect.orDie(stageMessage("user:bob", "note", { text })),
});

let store: Store;
let served: Store;
let next = 0;

const ran = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calling,
) =>
	staleRefused(
		Effect.suspend(() => runService(svc, input, calling, served)),
		[definition],
	);

const from = (
	ip: Address | string | undefined,
	user?: { readonly id: string; readonly role?: string | null },
): Calling =>
	ip === undefined
		? { source: "command", user }
		: {
				source: "trpc",
				user,
				address: typeof ip === "string" ? ipOf({ ip }) : ip,
			};

const startAs = (id: string, ip: Address | string | undefined, user?: string) =>
	Effect.runPromise(
		ran(
			starting,
			{ id },
			from(ip, user === undefined ? undefined : { id: user, role: null }),
		),
	);

let clock = 0;

const OWN: AddressCaps = {
	starts: 3,
	signals: 2,
	window: "1 minute",
	addresses: undefined,
	now: () => clock,
};

beforeEach(() => {
	clock = 1_000_000;
	next = 0;
	store = memoryStore();
	served = capped(store, LIMITS);
	useAddressCaps(OWN);
});

afterEach(() => {
	useAddressCaps(undefined);
	vi.restoreAllMocks();
});

const startFrom = (ip: Address | string | undefined, user?: string) => {
	next += 1;
	return startAs(`id-${next}`, ip, user);
};

const written = async () => {
	let count = 0;
	for (let each = 1; each <= next; each += 1) {
		const id = `${NAME}:id-${each}`;
		count += (await Effect.runPromise(store.load(id))).length;
		count += (await Effect.runPromise(store.load(inboxOf(id)))).length;
	}
	return count;
};

const burst = async (count: number, ip: string) => {
	const settled = await Promise.allSettled(
		Array.from({ length: count }, () => startFrom(ip)),
	);
	const refused = settled.filter(
		(each) =>
			each.status === "rejected" && each.reason instanceof TooManyRequests,
	);
	return {
		taken: settled.filter((each) => each.status === "fulfilled").length,
		refused: refused.length,
	};
};

describe("what an address is counted under", () => {
	test("an IPv4 address, itself; an IPv6 one, its first 64 bits; an IPv4 address written as IPv6, that IPv4 address; anything else, one key", () => {
		expect(networkOf("192.0.2.1")).toBe("192.0.2.1");
		expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
		expect(networkOf("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
		expect(networkOf("2001:DB8:1:2:ffff::")).toBe("2001:db8:1:2::/64");
		expect(networkOf("2001:db8:1:3::9")).toBe("2001:db8:1:3::/64");
		expect(networkOf("::1")).toBe("0:0:0:0::/64");
		expect(networkOf("fe80::1%en0")).toBe("fe80:0:0:0::/64");
		expect(networkOf("::ffff:192.0.2.1")).toBe("192.0.2.1");
		expect(networkOf("::ffff:c000:201")).toBe("192.0.2.1");
		expect(networkOf("0:0:0:0:0:ffff:192.0.2.1")).toBe("192.0.2.1");
		for (const text of ["", "unknown", "192.0.2.1, 198.51.100.7", "1.2.3"]) {
			expect(networkOf(text)).toBe(OTHERS);
		}
		expect(networkOf("x".repeat(10_000))).toBe(OTHERS);
	});
});

describe("the starts of a caller who is not signed in", () => {
	test("are taken up to the cap and one more refused (TooManyRequests), told the seconds left, the cap's line its cause, nothing written; another address is counted apart; the next window admits it", async () => {
		for (let each = 0; each < 3; each += 1) {
			expect((await startFrom("192.0.2.1")).started).toBe(true);
		}
		const before = await written();
		clock += 15_000;
		await expect(startFrom("192.0.2.1")).rejects.toMatchObject({
			name: "TooManyRequests",
			message:
				"too many requests came from your network without signing in; next: try again in 45 seconds",
			cause: expect.objectContaining({
				message:
					"an address with nobody signed in is past its 3 starts in a window; next: raise the cap if callers need more: as generated, ADDRESS_STARTS in backend/src/modules/Journal/limits.ts (behind a proxy every visitor shares its address until TRUST_PROXY names the proxy)",
			}),
		});
		expect(await written()).toBe(before);
		expect((await startFrom("192.0.2.2")).started).toBe(true);
		clock += 45_000;
		expect((await startFrom("192.0.2.1")).started).toBe(true);
	});

	test("sent at once are taken up to the cap and no further", async () => {
		expect(await burst(50, "192.0.2.1")).toEqual({ taken: 3, refused: 47 });
		expect(await written()).toBe(3);
	});

	test("are what the caller asked for: a step's child and a close's next segment written in a request's run take nothing of the address's count", async () => {
		const start = (parent?: string) => ({
			type: "flow_started",
			flow: NAME,
			input: {},
			version: "1",
			...(parent === undefined ? {} : { parent }),
		});
		await Effect.runPromise(
			served.append(
				[
					{ entityId: `${NAME}:a~1`, facts: [start(`${NAME}:a`)], after: 0 },
					{ entityId: `${NAME}:a#2`, facts: [start()], after: 0 },
				],
				{ caller: from("192.0.2.1") },
			),
		);
		expect(await burst(4, "192.0.2.1")).toEqual({ taken: 3, refused: 1 });
	});

	test("from one IPv6 network share a count, and so do an IPv4 address and its IPv6 form", async () => {
		expect(await burst(2, "2001:db8:1:2::1")).toEqual({ taken: 2, refused: 0 });
		expect(await burst(2, "2001:db8:1:2:9::2")).toEqual({
			taken: 1,
			refused: 1,
		});
		expect(await burst(2, "192.0.2.1")).toEqual({ taken: 2, refused: 0 });
		expect(await burst(2, "::ffff:192.0.2.1")).toEqual({
			taken: 1,
			refused: 1,
		});
	});

	test("a signed-in caller is not counted, whatever its address, and neither is a command's call, which no request makes", async () => {
		expect(await burst(4, "192.0.2.1")).toEqual({ taken: 3, refused: 1 });
		for (let each = 0; each < 5; each += 1) {
			expect((await startFrom("192.0.2.1", "user-1")).started).toBe(true);
			expect((await startFrom(undefined)).started).toBe(true);
		}
		expect(addressesCounted()).toBe(1);
	});

	test("a start refused for its id is not counted, nothing reaching the store, and neither is one of an id already started, which writes nothing", async () => {
		for (let each = 0; each < 4; each += 1) {
			await expect(startAs("one~two", "192.0.2.1")).rejects.toMatchObject({
				reason: "it holds ~, which only a step's started child and a fork take",
			});
		}
		expect((await startAs("same", "192.0.2.1")).started).toBe(true);
		for (let each = 0; each < 4; each += 1) {
			expect((await startAs("same", "192.0.2.1")).started).toBe(false);
		}
		expect(await burst(3, "192.0.2.1")).toEqual({ taken: 2, refused: 1 });
	});

	test("a request that writes nothing is counted once by countUnwritten, and one whose start the store counted is not counted again", async () => {
		const unwritten = from("192.0.2.1");
		countUnwritten(unwritten, LIMITS);
		countUnwritten(unwritten, LIMITS);
		countUnwritten(from(undefined), LIMITS);
		expect(await burst(3, "192.0.2.1")).toEqual({ taken: 2, refused: 1 });
		const counted = from("192.0.2.2");
		await Effect.runPromise(
			runService(starting, { id: "counted" }, counted, served),
		);
		countUnwritten(counted, LIMITS);
		expect(await burst(3, "192.0.2.2")).toEqual({ taken: 2, refused: 1 });
	});

	test("a route's caller, read when its run first asks, is one caller however often a stale commit runs the run again: what it counts unwritten and the signal it stages are counted once", async () => {
		const { id } = await startFrom("192.0.2.1");
		let stale = true;
		const flaky = capped(
			{
				...store,
				append: (writes, options) =>
					stale && writes.some((write) => write.entityId === inboxOf(id))
						? Effect.suspend(() => {
								stale = false;
								return Effect.fail(
									new StaleWrite({ entityId: inboxOf(id), seq: 1 }),
								);
							})
						: store.append(writes, options),
			},
			LIMITS,
		);
		const counting = service({
			name: "counting",
			description: "Counts itself as a start it does not write, then signals.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					countUnwritten(yield* Caller, LIMITS);
					yield* Effect.orDie(stageSignal(definition, id, "go", null));
				}),
		});
		await Effect.runPromise(
			staleRefused(
				runService(
					counting,
					{},
					Effect.sync(() => from("192.0.2.3")),
					flaky,
				),
				[definition],
			),
		);
		expect(stale).toBe(false);
		expect(await burst(3, "192.0.2.3")).toEqual({ taken: 2, refused: 1 });
		const signalled = () =>
			Effect.runPromise(
				ran(
					countSignal,
					{ id: id.slice(NAME.length + 1), name: "go", payload: null },
					from("192.0.2.3"),
				),
			);
		await signalled();
		await expect(signalled()).rejects.toMatchObject({
			name: "TooManyRequests",
		});
	});

	test("past the most addresses counted at once, a new one takes the earliest's place: none is held by another's count, and the table grows no further; at 0 every address shares one", async () => {
		useAddressCaps({ ...OWN, addresses: 2 });
		expect(await burst(4, "192.0.2.1")).toEqual({ taken: 3, refused: 1 });
		for (let each = 2; each <= 9; each += 1) {
			expect(await burst(4, `192.0.2.${each}`)).toEqual({
				taken: 3,
				refused: 1,
			});
			expect(addressesCounted()).toBe(2);
		}
		expect(await burst(1, "192.0.2.8")).toEqual({ taken: 0, refused: 1 });
		expect(await burst(1, "192.0.2.1")).toEqual({ taken: 1, refused: 0 });
		useAddressCaps({ ...OWN, addresses: 0 });
		expect(await burst(2, "192.0.2.1")).toEqual({ taken: 2, refused: 0 });
		expect(await burst(2, "192.0.2.2")).toEqual({ taken: 1, refused: 1 });
	});

	test("with the cap NONE none is refused and no address is kept; with the window NONE the count is never forgotten", async () => {
		useAddressCaps({ ...OWN, starts: undefined });
		expect(await burst(50, "192.0.2.1")).toEqual({ taken: 50, refused: 0 });
		expect(addressesCounted()).toBe(0);
		useAddressCaps({ ...OWN, window: undefined });
		expect(await burst(4, "192.0.2.1")).toEqual({ taken: 3, refused: 1 });
		clock += 365 * 24 * 60 * 60 * 1000;
		await expect(startFrom("192.0.2.1")).rejects.toMatchObject({
			message: expect.stringContaining("next: try again later"),
		});
	});

	test("a cap of 0 refuses every one, and a cap that is no whole number admits up to the next one", async () => {
		useAddressCaps({ ...OWN, starts: 0 });
		expect(await burst(2, "192.0.2.1")).toEqual({ taken: 0, refused: 2 });
		useAddressCaps({ ...OWN, starts: 1.5 });
		expect(await burst(4, "192.0.2.1")).toEqual({ taken: 2, refused: 2 });
	});
});

describe("the signals of a caller who is not signed in", () => {
	test("are counted apart from its starts: taken up to their cap, one more refused (TooManyRequests), its cause naming ADDRESS_SIGNALS, nothing written, the engine's own signal sent by a request's caller as a staged one is; a signed-in caller's are not counted", async () => {
		const { id } = await startFrom("192.0.2.1");
		const bare = id.slice(NAME.length + 1);
		const send = (user?: string) =>
			Effect.runPromise(
				ran(
					countSignal,
					{ id: bare, name: "go", payload: null },
					from("192.0.2.1", user === undefined ? undefined : { id: user }),
				),
			);
		await send();
		await send();
		const before = await written();
		await expect(send()).rejects.toMatchObject({
			name: "TooManyRequests",
			message: expect.stringContaining("next: try again in 60 seconds"),
			cause: expect.objectContaining({
				message: expect.stringContaining("ADDRESS_SIGNALS in backend/"),
			}),
		});
		expect(await written()).toBe(before);
		await expect(
			Effect.runPromise(
				signal(served, definition, id, "go", null).pipe(
					provideCaller(from("192.0.2.1")),
				),
			),
		).rejects.toMatchObject({ name: "TooManyRequests" });
		expect(await written()).toBe(before);
		await send("user-1");
		expect(await written()).toBe(before + 1);
		expect(await burst(2, "192.0.2.1")).toEqual({ taken: 2, refused: 0 });
	});
});

describe("the messages of a person", () => {
	test("a signed-in person's are counted by no cap, the address's count left as it was; a caller who is not signed in sends each as a signal, refused past ADDRESS_SIGNALS", async () => {
		const note = (user?: string) =>
			Effect.runPromise(
				ran(
					noting,
					{ text: "hi" },
					from("192.0.2.1", user === undefined ? undefined : { id: user }),
				),
			);
		for (let each = 0; each < 5; each += 1) await note("ada");
		expect(await Effect.runPromise(store.highest("user:bob/inbox"))).toBe(5);
		await note();
		await note();
		await expect(note()).rejects.toMatchObject({ name: "TooManyRequests" });
		await note("ada");
		expect(await Effect.runPromise(store.highest("user:bob/inbox"))).toBe(8);
	});
});

describe("a request whose connection closed before its address was read", () => {
	test("its start and its signal with no user are refused TooManyRequests, its cause naming the cap's line, nothing written and nothing counted; a signed-in caller's is taken; with the cap NONE each is taken uncounted", async () => {
		const gone = ipOf({ ip: undefined });
		const { id } = await startFrom("192.0.2.1");
		const before = await written();
		await expect(startFrom(gone)).rejects.toMatchObject({
			name: "TooManyRequests",
			message:
				"the connection closed before the request was taken; next: send it again and keep the connection open for the answer",
			cause: expect.objectContaining({
				message: expect.stringContaining("ADDRESS_STARTS in backend/"),
			}),
		});
		await expect(
			Effect.runPromise(
				ran(
					countSignal,
					{ id: id.slice(NAME.length + 1), name: "go", payload: null },
					from(gone),
				),
			),
		).rejects.toMatchObject({
			name: "TooManyRequests",
			cause: expect.objectContaining({
				message: expect.stringContaining("ADDRESS_SIGNALS in backend/"),
			}),
		});
		expect(await written()).toBe(before);
		expect(addressesCounted()).toBe(1);
		expect((await startFrom(gone, "user-1")).started).toBe(true);
		useAddressCaps({ ...OWN, starts: undefined });
		expect((await startFrom(gone)).started).toBe(true);
		expect(addressesCounted()).toBe(0);
	});

	test("is told from a call no request makes by its caller's source: a request's caller names the address ipOf read, which is the request's while it has one and no text otherwise, and one forced past the type with none is refused as a closed connection's, nothing written; a command's caller carries none and is never counted", async () => {
		useAddressCaps({ ...OWN, starts: 0 });
		expect(ipOf({ ip: "192.0.2.1" })).toBe("192.0.2.1");
		expect(typeof ipOf({})).toBe("symbol");
		// @ts-expect-error
		const unread: Calling = { source: "trpc", user: undefined };
		const text: Calling = {
			source: "trpc",
			user: undefined,
			// @ts-expect-error
			address: "192.0.2.1",
		};
		expect(text.source).toBe("trpc");
		await expect(startFrom(ipOf({ ip: "192.0.2.1" }))).rejects.toMatchObject({
			message: expect.stringContaining("not taken here; next: ask whoever"),
		});
		await expect(startFrom(ipOf({}))).rejects.toMatchObject({
			message: expect.stringContaining("closed before the request was taken"),
		});
		next += 1;
		await expect(
			Effect.runPromise(ran(starting, { id: `id-${next}` }, unread)),
		).rejects.toMatchObject({
			message: expect.stringContaining("closed before the request was taken"),
		});
		expect(await written()).toBe(0);
		expect((await startFrom(undefined)).started).toBe(true);
		expect(addressesCounted()).toBe(0);
	});
});

test("readOnce asks once for each request object: every later read of it answered the first, a failed read too; another request asked again", async () => {
	const asked: string[] = [];
	const read = readOnce(async (request: { readonly id: string }) => {
		asked.push(request.id);
		if (request.id === "down") throw new Error("down");
		return `session of ${request.id}`;
	});
	const one = { id: "one" };
	const first = read(one);
	expect(read(one)).toBe(first);
	expect(await read(one)).toBe("session of one");
	expect(await read({ id: "one" })).toBe("session of one");
	const down = { id: "down" };
	await expect(read(down)).rejects.toThrow("down");
	await expect(read(down)).rejects.toThrow("down");
	expect(asked).toEqual(["one", "one", "down"]);
});

describe("the project's own caps, whatever limits.ts holds", () => {
	test("a caller who is not signed in is taken up to ADDRESS_STARTS and ADDRESS_SIGNALS in one window and no further; where either is NONE none of its kind is refused", () => {
		vi.spyOn(Date, "now").mockReturnValue(1_000_000);
		const ip = ipOf({ ip: "192.0.2.1" });
		for (const limits of [
			LIMITS,
			{ ...LIMITS, ADDRESS_STARTS: undefined, ADDRESS_SIGNALS: 3 },
			{ ...LIMITS, ADDRESS_STARTS: 0, ADDRESS_SIGNALS: 2.5 },
			{ ...LIMITS, ADDRESS_WINDOW: "1 millis", ADDRESS_SIGNALS: undefined },
		] satisfies Caps[]) {
			useAddressCaps(undefined);
			const caps = addressCapsOf(limits);
			const taken = (kind: "starts" | "signals", sent: number) => {
				let count = 0;
				for (let each = 0; each < sent; each += 1) {
					try {
						admit(kind, ip, caps);
						count += 1;
					} catch {
						break;
					}
				}
				return count;
			};
			for (const kind of ["starts", "signals"] as const) {
				const most = caps[kind];
				const sent =
					most === undefined || most > 1_000 ? 1_000 : Math.ceil(most) + 5;
				expect(taken(kind, sent)).toBe(
					most === undefined || most > 1_000
						? 1_000
						: Math.max(0, Math.ceil(most)),
				);
			}
		}
	});
});
