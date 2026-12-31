import { memoryStore } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { FLOWS, NONE } from "../Journal/limits.ts";
import { entityId } from "./facts.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { mayFollow } from "./rule.ts";
import { add, TAKEN } from "./services/add.ts";

const MODULE = "{{Module}}";
const FLOW = "ingest";

const NAME = `${MODULE}.${FLOW}` as const;

const START = `${FLOW}Start` as const;
const FOLLOW = `${FLOW}Follow` as const;
const SIGNAL = `${FLOW}Signal` as const;

const LONGEST = 2 ** 20;

const over = (most: number | typeof NONE): number[] =>
	most === NONE || most >= LONGEST ? [] : [most + 1];

const at = (most: number | typeof NONE): number =>
	most === NONE ? 1_000 : Math.min(most, LONGEST);

const DOCUMENT = {
	title: "One".slice(0, FLOWS[NAME].TITLE),
	text: "a refund is issued within fourteen days".slice(0, FLOWS[NAME].TEXT),
};

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id = "user", role: string | null = null): Session {
	return { user: { id, role } };
}

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe(`${NAME}'s procedures`, () => {
	test("the start adds the document and begins the flow once, under its name and at its registered version, holding the document's id; a second start of the id is refused, nothing more recorded; the follow answers its starter and another user as the module's rule does; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const caller = moduleRouter.createCaller(called(signedIn("user", ADMIN)));
		await expect(caller[START]({ id: "one", ...DOCUMENT })).resolves.toEqual({
			id: "one",
		});
		await expect(
			caller[START]({ id: "one", ...DOCUMENT }),
		).rejects.toMatchObject({
			code: "CONFLICT",
			message: `${TAKEN.reason("one")}; next: ${TAKEN.next}`,
		});
		const facts = await Effect.runPromise(store.load(id));
		expect(facts.map((fact) => fact.payload)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				version: registration.flows.find((each) => each.name === NAME)?.version,
				by: "user:user",
			},
		]);
		await expect(caller[`${FLOW}List`]({})).resolves.toMatchObject({
			items: [{ id: "one" }],
		});
		const document = await Effect.runPromise(store.load(entityId("one")));
		expect(document.map((fact) => fact.payload)).toMatchObject([
			{ type: `${MODULE}Received`, id: "one", ...DOCUMENT, by: "user" },
		]);
		for (const user of ["user", "other"]) {
			const session = signedIn(user);
			const leave = new AbortController();
			const follower = moduleRouter.createCaller(called(session), {
				signal: leave.signal,
			});
			const followed = async () => {
				const seen: string[] = [];
				for await (const { data } of await follower[FOLLOW]({ id: "one" })) {
					seen.push(data.type);
					leave.abort();
				}
				return seen;
			};
			const calling = {
				source: "trpc" as const,
				address: TEST_ADDRESS,
				user: { id: user, role: null },
			};
			if (mayFollow(calling, { starter: "user:user" })) {
				expect((await followed())[0]).toBe("started");
			} else {
				await expect(followed()).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
		}
		await expect(
			caller[SIGNAL]({ id: "one", name: "not listed", payload: undefined }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `no wait "not listed" on ${NAME}; next: name a wait the flow lists in its waits`,
		});
	});

	test("refuses a title and a text one character over their bounds BAD_REQUEST, recording nothing; each at its bound starts; a bound that is NONE refuses none", async () => {
		const { TITLE, TEXT } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called(signedIn("user", ADMIN)))[
			START
		];
		for (const document of [
			...over(TITLE).map((n) => ({
				title: "t".repeat(n),
				text: DOCUMENT.text,
			})),
			...over(TEXT).map((n) => ({
				title: DOCUMENT.title,
				text: "x".repeat(n),
			})),
		]) {
			await expect(start({ id: "one", ...document })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		expect(await Effect.runPromise(store.load(`${NAME}:one`))).toEqual([]);
		await expect(
			start({
				id: "one",
				title: "t".repeat(at(TITLE)),
				text: "x".repeat(at(TEXT)),
			}),
		).resolves.toEqual({ id: "one" });
	});

	test("the service add's schema, which every other offer of it decodes by, bounds the title and the text as the start does, counting code points: one over a bound refused by both; each at its bound in characters two UTF-16 units long taken by both; a bound that is NONE refuses none", async () => {
		const { TITLE, TEXT } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called(signedIn("user", ADMIN)))[
			START
		];
		const decodes = async (input: unknown) => {
			const decoded = Schema.decodeUnknownResult(add.input)(input);
			const validated = await add.input["~standard"].validate(input);
			expect(validated.issues === undefined).toBe(decoded._tag === "Success");
			return decoded._tag === "Success";
		};
		for (const document of [
			...over(TITLE).map((n) => ({
				title: "t".repeat(n),
				text: DOCUMENT.text,
			})),
			...over(TEXT).map((n) => ({
				title: DOCUMENT.title,
				text: "x".repeat(n),
			})),
		]) {
			expect(await decodes({ id: "over", ...document })).toBe(false);
			await expect(start({ id: "over", ...document })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		const astral = (n: number) => "\u{1D11E}".repeat(Math.min(n, LONGEST / 2));
		const atBounds = {
			id: "astral",
			title: astral(at(TITLE)),
			text: astral(at(TEXT)),
		};
		expect(await decodes(atBounds)).toBe(true);
		await expect(start(atBounds)).resolves.toEqual({ id: "astral" });
	});

	test("an id no flow may be started at is refused BAD_REQUEST, saying why and to add the document under an id of another form, nothing recorded", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called(signedIn("user", ADMIN)))[
			START
		];
		await expect(start({ id: "x/inbox", ...DOCUMENT })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(
				/^the id "x\/inbox" cannot be a flow's: .+; next: add the document under an id of another form$/,
			),
		});
		expect(await Effect.runPromise(store.load(entityId("x/inbox")))).toEqual(
			[],
		);
		expect(await Effect.runPromise(store.load(`${NAME}:x/inbox`))).toEqual([]);
	});
});
