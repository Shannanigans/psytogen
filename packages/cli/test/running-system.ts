import {
	deliveryFlow,
	flow,
	inboxOf,
	inStep,
	LastAttempt,
	type NewFact,
	type PostgresStore,
	postgresStore,
	type Recipient,
	runFlow,
	service,
	stageMessage,
	step,
	waitFor,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const started = (flow: string, more: object = {}): NewFact => ({
	type: "flow_started",
	flow,
	input: {},
	version: "1",
	...more,
});

const W = { worker: "w" } as const;

const OUTSIDE = "outside:";

const flowOf = (id: string): string =>
	(id.startsWith(OUTSIDE) ? id.slice(OUTSIDE.length) : id).split(/[:/]/)[0] ??
	"";

const journals = (
	store: PostgresStore,
	plans: readonly [string, NewFact[]][],
) =>
	Effect.forEach(
		plans,
		([id, facts]) =>
			store.append([
				{ entityId: id, facts: [started(flowOf(id)), ...facts], after: 0 },
			]),
		{ discard: true },
	);

export const seed = (store: PostgresStore, at: number) =>
	Effect.gen(function* () {
		yield* store.setup;
		yield* journals(store, [
			["Order.fulfil:o1", []],
			["Order.fulfil:o2", [{ type: "step_started", step: "pick", ...W }]],
			[
				"Order.fulfil:o3",
				[
					{
						type: "wait_started",
						name: "paid",
						kind: "timer",
						until: at + 60_000,
						...W,
					},
				],
			],
			[
				"Order.fulfil:o4",
				[
					{
						type: "flow_held",
						reason: "failures",
						failures: 5,
						error: "e",
						inbox: 0,
						...W,
					},
				],
			],
			[
				"Order.ship:s1",
				[
					{
						type: "wait_started",
						name: "sent",
						kind: "timer",
						until: at + 30_000,
						...W,
					},
				],
			],
			["Order.ship:s2", [{ type: "flow_failed", error: "e", ...W }]],
			[
				"Order.fulfil:o5",
				[
					{ type: "step_started", step: "pick", ...W },
					{ type: "run_failed", error: "e", ...W },
					{ type: "flow_failed", error: "e", ...W },
				],
			],
			["Order.ship:s3", []],
			[
				"Order.ship:s7",
				[{ type: "flow_completed", result: { parcels: 2 }, ...W }],
			],
			[
				"Order.fulfil:o7",
				[
					{ type: "step_started", step: "pick", ...W },
					{ type: "step_completed", step: "pick", result: null, ...W },
					{ type: "flow_completed", result: null, ...W },
				],
			],
			[
				"Order.fulfil:o8",
				[
					{ type: "step_started", step: "pick", ...W },
					{ type: "step_completed", step: "pick", result: null, ...W },
					{ type: "flow_closed", to: "Order.fulfil:o8#2", ...W },
				],
			],
			[
				"Order.fulfil:o8#2",
				[{ type: "flow_completed", result: { lines: 3 }, ...W }],
			],
		]);
	});

export const OUT = "outside:Mail.mail/ops-desk" as Recipient;
export const PERSON = "user:u-1" as Recipient;
export const REPLY = "Support.reply:r1";

const telling = service({
	name: "telling",
	description: "Writes to a person and to an outside party.",
	input: Schema.Struct({ person: Schema.String, outside: Schema.String }),
	run: ({ person, outside }) =>
		Effect.orDie(
			Effect.all([
				stageMessage(PERSON, "message", { text: person }),
				stageMessage(OUT, "message", { text: outside }),
			]),
		).pipe(Effect.asVoid),
});

const replying = flow(
	"Support.reply",
	() =>
		Effect.gen(function* () {
			yield* step(
				"reply",
				inStep(telling, { person: "first", outside: "invoice" }),
				{ key: 1 },
			);
			yield* step(
				"reply",
				inStep(telling, { person: "second", outside: "receipt" }),
				{ key: 2 },
			);
			return yield* waitFor("more");
		}),
	{
		version: "1",
		input: Schema.Undefined,
		waits: { more: { answer: "anyone" } },
	},
);

const refusing = deliveryFlow(
	"Mail.mail",
	() => Effect.fail(new LastAttempt({ error: "550 no mailbox" })),
	{ waits: { retry: { answer: "anyone" } } },
);

export const messages = (store: PostgresStore) =>
	Effect.gen(function* () {
		yield* store.setup;
		yield* Effect.exit(
			runFlow(replying, {
				store,
				id: REPLY,
				input: undefined,
				worker: "w",
				by: "user:admin-1",
			}),
		);
		yield* store.append([
			{
				entityId: inboxOf(REPLY),
				facts: [
					{
						type: "message_received",
						name: "more",
						payload: { text: "one more" },
						from: "user:admin-1",
					},
				],
				after: 0,
			},
		]);
		yield* Effect.exit(
			runFlow(refusing, { store, id: OUT, input: null, worker: "w" }),
		);
		const head = yield* store.highest(OUT);
		yield* store.append([
			{
				entityId: OUT,
				facts: [
					{ type: "run_failed", error: "550 no mailbox", ...W },
					{
						type: "flow_held",
						reason: "step",
						step: "deliver-1",
						failures: 1,
						error: "550 no mailbox",
						inbox: 2,
						...W,
					},
				],
				after: head,
			},
		]);
	});

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const timer = (name: string, until: number): NewFact => ({
	type: "wait_started",
	name,
	kind: "timer",
	until,
	...W,
});

const BURST = 101;

const dueSpread = (store: PostgresStore, at: number) => {
	const soon = Array.from({ length: 16 }, (_, n) => 6 * SECOND * 1.33 ** n);
	const quarter = Array.from(
		{ length: 30 },
		(_, n) => 8 * MINUTE + n * 17 * SECOND,
	);
	const burst = Array.from({ length: BURST }, (_, n) => 40 * MINUTE + n * 100);
	const hours = [100, 135, 170, 420, 1150].map((m) => m * MINUTE);
	const later = [30 * HOUR, 50 * HOUR, 75 * HOUR];
	const plans = [...soon, ...quarter, ...burst, ...hours, ...later].map(
		(ms, n) => {
			const until = Math.round(at + ms);
			return n % 4 === 3
				? {
						id: `Support.chat:Conv-${7000 + n}`,
						wait: {
							type: "wait_started",
							name: "message",
							kind: "signal",
							until,
							...W,
						},
					}
				: {
						id: `Order.fulfil:Order-${6000 + n}`,
						wait: timer("pause", until),
					};
		},
	);
	return store.append(
		plans.map(({ id, wait }) => ({
			entityId: id,
			facts: [started(flowOf(id)), wait],
			after: 0,
		})),
	);
};

const failedRuns = (n: number, error: string): NewFact[] =>
	Array.from({ length: n }, () => ({ type: "run_failed", error, ...W }));

const held = (reason: string, error: string, more: object = {}): NewFact => ({
	type: "flow_held",
	reason,
	failures: 0,
	error,
	inbox: 0,
	...W,
	...more,
});

const turn = (name: string, wrote: readonly string[]): NewFact[] => [
	{ type: "step_started", step: name, ...W },
	{
		type: "step_completed",
		step: name,
		result: null,
		entities: wrote.map((party) => `${party}/inbox`),
		...W,
	},
];

const TURNS_A_SEGMENT = 3;
const SENDERS = ["user:u-1", "user:u-2", "outside:Mail.receive/support"];

const agent = (
	store: PostgresStore,
	party: string,
	segments: number,
	last: (turn: number) => NewFact[],
) =>
	Effect.gen(function* () {
		let inbox = 0;
		let number = 0;
		for (let segment = 1; segment <= segments; segment += 1) {
			const id = segment === 1 ? party : `${party}#${segment}`;
			const facts: NewFact[] = [
				started("Support.chat", { version: "3", by: "user:admin-1" }),
			];
			for (let n = 1; n <= TURNS_A_SEGMENT; n += 1) {
				number += 1;
				const from = SENDERS[number % SENDERS.length] ?? "user:u-1";
				inbox += (yield* store.append([
					{
						entityId: `${party}/inbox`,
						facts: [
							{
								type: "message_received",
								name: "message",
								payload: { text: `question ${number}` },
								from,
							},
						],
						after: inbox,
					},
				])).length;
				const to = from.startsWith(OUTSIDE) ? OUT : from;
				facts.push(
					{ type: "wait_started", name: "message", kind: "signal", ...W },
					{ type: "wait_ended", name: "message", signal: inbox, ...W },
					...turn(`turn-${number}-1`, [to]),
				);
				if (!to.startsWith(OUTSIDE)) {
					const head = yield* store.highest(`${to}/inbox`);
					yield* store.append([
						{
							entityId: `${to}/inbox`,
							facts: [
								{
									type: "message_received",
									name: "message",
									payload: { text: `answer ${number}` },
									from: party,
								},
							],
							after: head,
						},
					]);
				}
			}
			facts.push(
				...(segment < segments
					? [{ type: "flow_closed", to: `${party}#${segment + 1}`, ...W }]
					: last(number)),
			);
			yield* store.append([{ entityId: id, facts, after: 0 }]);
		}
	});

export const WAITING_ORDER = "Order.fulfil:Order-3001";

const asked = (
	step: string,
	model: string,
	input: number,
	output: number,
	more: object,
): NewFact => ({
	type: "step_completed",
	step,
	result: null,
	cost: { model, reason: "answer", answered: model, input, output, ...more },
	...W,
});

const waitingOrder = (store: PostgresStore) =>
	Effect.gen(function* () {
		const id = WAITING_ORDER;
		const child = `${id}-d1`;
		const second = `${id}-d2`;
		const write = (entityId: string, facts: NewFact[], after: number) =>
			Effect.gen(function* () {
				yield* store.append([{ entityId, facts, after }]);
				yield* Effect.sleep("1 second");
			});
		yield* write(
			id,
			[
				started("Order.fulfil", { by: "user:u-1" }),
				{ type: "step_started", step: "create", ...W },
			],
			0,
		);
		yield* write(
			id,
			[
				asked("create", "default", 2210, 41, { credits: 0.0007 }),
				timer("pause", Date.now() + SECOND),
			],
			2,
		);
		yield* write(
			child,
			[
				started("Order.fulfil", { parent: id }),
				{ type: "step_started", step: "create", ...W },
			],
			0,
		);
		yield* write(
			id,
			[
				{ type: "wait_ended", name: "pause", ...W },
				{ type: "wait_started", name: "paid", kind: "signal", ...W },
			],
			4,
		);
		yield* write(
			`${id}/inbox`,
			[
				{
					type: "message_received",
					name: "note",
					payload: { text: "leave it at the door" },
					from: PERSON,
				},
			],
			0,
		);
		yield* write(
			child,
			[
				asked("create", "fast", 1990, 31, { cached: 1200, credits: 0.0006 }),
				{ type: "flow_completed", result: null, ...W },
			],
			2,
		);
		yield* store.append([
			{
				entityId: second,
				facts: [
					started("Order.fulfil", { parent: id }),
					{ type: "step_started", step: "create", ...W },
					asked("create", "fast", 800, 20, {}),
					timer("pause", Date.now() + HOUR),
				],
				after: 0,
			},
		]);
	});

export const ACTED_ORDER = "Order.fulfil:Order-1207";

const heldAt = (failures: number): NewFact => ({
	type: "flow_held",
	reason: "step",
	step: "create",
	failures,
	error: "step create failed after 3 attempts",
	inbox: failures,
	...W,
});

const acted = (store: PostgresStore) =>
	journals(store, [
		[
			ACTED_ORDER,
			[
				{ type: "step_started", step: "create", ...W },
				heldAt(1),
				{ type: "flow_resumed", signal: 1, by: "user:admin-1", ...W },
				{ type: "step_started", step: "create", ...W },
				heldAt(2),
				{ type: "flow_resumed", signal: 2, ...W },
				{ type: "step_started", step: "create", ...W },
				heldAt(3),
				{
					type: "flow_failed",
					error: "ended by user:u-118: the customer cancelled",
					by: "user:u-118",
					reason: "the customer cancelled",
				},
			],
		],
	]);

export const demo = (store: PostgresStore, at: number) =>
	Effect.gen(function* () {
		yield* seed(store, at);
		yield* dueSpread(store, at);
		yield* agent(store, "agent:ada", 3, (n) => [
			{ type: "step_started", step: `turn-${n}-2`, ...W },
			{
				type: "flow_held",
				reason: "budget",
				step: `turn-${n}-2`,
				failures: 0,
				error: `the segment's asks spent BUDGET at turn-${n}-2`,
				inbox: n,
				...W,
			},
		]);
		yield* agent(store, "agent:bo", 2, (n) => [
			{ type: "step_started", step: `turn-${n + 1}-1`, ...W },
		]);
		yield* journals(store, [
			[
				"Document.ingest:Doc-77",
				[
					{ type: "step_started", step: "embed", ...W },
					...failedRuns(5, "the embedding service answered 503"),
					held("failures", "the embedding service answered 503", {
						step: "embed",
						failures: 5,
					}),
				],
			],
			[
				"Document.ingest:Doc-125",
				[
					{ type: "step_started", step: "split", ...W },
					...failedRuns(2, "page 41 could not be read"),
				],
			],
			[
				"Document.ingest:Doc-120",
				[
					{ type: "step_started", step: "split", ...W },
					...[1, 2, 3, 4, 5].map((attempt) => ({
						type: "step_attempted",
						step: "split",
						attempt,
						error: "the page store timed out",
						...W,
					})),
				],
			],
			[
				"Document.ingest:Doc-50",
				[
					held(
						"definition",
						"Document.ingest is registered with no worker that took it",
					),
				],
			],
			[
				"Document.ingest:Doc-9",
				[{ type: "flow_failed", error: "the file is not a PDF", ...W }],
			],
			[
				"Document.ingest:Doc-31",
				[
					{
						type: "flow_failed",
						error: "ended: duplicate upload",
						reason: "duplicate upload",
					},
				],
			],
			[
				"Order.fulfil:Order-2001",
				[{ type: "step_started", step: "create", ...W }],
			],
			[
				"Order.fulfil:Order-1037",
				[
					{ type: "step_started", step: "create", ...W },
					...[1, 2].map((attempt) => ({
						type: "step_attempted",
						step: "create",
						attempt,
						error: "the order store answered 503",
						...W,
					})),
					{
						type: "step_failed",
						step: "create",
						attempts: 3,
						error: "the order store answered 503",
						...W,
					},
					...failedRuns(1, "step create used its 3 attempts"),
					held("step", "step create used its 3 attempts", {
						step: "create",
						failures: 1,
					}),
				],
			],
			[
				"Order.fulfil:Order-1100",
				[
					...[1, 2].flatMap((signal): NewFact[] => [
						{ type: "wait_started", name: "message", kind: "signal", ...W },
						{
							type: "wait_ended",
							name: "message",
							signal,
							from: "user:u-118",
							payload: { text: signal === 1 ? "where is it?" : "paid twice" },
							...W,
						},
					]),
					{ type: "wait_started", name: "paid", kind: "signal", ...W },
					{
						type: "wait_ended",
						name: "paid",
						signal: 3,
						from: "user:u-118",
						payload: { refund: true },
						...W,
					},
					{ type: "flow_completed", result: null, ...W },
				],
			],
			[
				"Order.fulfil:Order-1990",
				[
					held(
						"body",
						"the body waits for approve, which its waits do not list",
					),
				],
			],
			["Order.fulfil:Order-2050", [timer("pause", at + 45 * SECOND)]],
			[
				"Order.fulfil:Order-2005",
				[timer("pause", at + 10 * MINUTE + 29 * SECOND)],
			],
			[
				"Order.fulfil:Order-2025",
				[timer("pause", at + 11 * MINUTE + 28 * SECOND)],
			],
			["Order.fulfil:Order-2040", [timer("pause", at + 3 * HOUR + 5 * MINUTE)]],
			[
				"Order.fulfil:Order-1000",
				[...turn("create", []), { type: "flow_completed", result: null, ...W }],
			],
			...[1001, 1002, 1003].map((n): [string, NewFact[]] => [
				`Order.fulfil:Order-${n}`,
				[
					...turn("create", []),
					...turn("pause", []),
					{ type: "flow_completed", result: { order: n, lines: n % 7 }, ...W },
				],
			]),
			[
				"Document.ingest:Doc-12",
				[
					...turn("split", []),
					...turn("embed", []),
					{ type: "flow_completed", result: { pages: 41, chunks: 180 }, ...W },
				],
			],
			[
				"Support.chat:Conv-5e2b",
				[
					...turn("turn-1-1", []),
					{ type: "flow_closed", to: "Support.chat:Conv-5e2b#2", ...W },
				],
			],
			[
				"Support.chat:Conv-5e2b#2",
				[
					...turn("turn-2-1", []),
					{ type: "flow_completed", result: { answered: true }, ...W },
				],
			],
			[
				"Support.chat:Conv-81d0",
				[
					{
						type: "wait_started",
						name: "message",
						kind: "signal",
						until: at + 23 * HOUR + 38 * MINUTE,
						...W,
					},
				],
			],
			[
				"outside:Mail.mail/billing",
				[{ type: "wait_started", name: "message", kind: "signal", ...W }],
			],
		]);
		yield* store.append([
			{
				entityId: "Order.fulfil:Order-1100/inbox",
				facts: [
					["message", { text: "where is it?" }],
					["message", { text: "paid twice" }],
					["paid", { refund: true }],
				].map(([name, payload]) => ({
					type: "message_received",
					name,
					payload,
					from: "user:u-118",
				})),
				after: 0,
			},
		]);
		yield* acted(store);
		yield* waitingOrder(store);
		yield* messages(store);
	});

export const seedDemo = (url: string, at: number): Promise<void> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(url), (store) => demo(store, at)),
		),
	);
