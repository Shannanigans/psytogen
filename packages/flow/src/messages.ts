import { Effect, Schema } from "effect";
import { DELIVERY_VERSION, MESSAGE_WAIT } from "./constants.js";
import {
	callerOf,
	FlowContext,
	JournalStore,
	type StoreReads,
	stage,
	Writes,
} from "./door.js";
import {
	KeyReused,
	messageFact,
	partyOf,
	readingFact,
	requestFact,
	Stepping,
	sameMessage,
	senderOf,
	startOf,
	withdrawal,
} from "./flow.js";
import {
	deliveryNameOf,
	deliveryOf,
	flowOf,
	flowParty,
	inboxOf,
	inboxOfParty,
	isSignalTo,
	MOST_REQUEST_ID_BYTES,
	type PartyId,
	type Recipient,
	recipientOf,
	requestAt,
	requestFlow,
	segmentOf,
	unstorable,
	userOf,
	userParty,
} from "./id.js";
import { PERSON_ERASED } from "./people.js";
import {
	ANSWERABLE,
	isRequestAddress,
	MOST_REQUEST_ADDRESSES,
	MOST_REQUEST_BYTES,
	MOST_REQUEST_PEOPLE,
	mayAnswer,
	REQUEST_MOVES,
	REQUEST_SAID,
	REQUEST_WAIT,
	type RequestOpened,
	type RequestState,
	requestIdsOf,
	requestOf,
} from "./request.js";
import type { Fact, StaleWrite, Store, StoreError, Write } from "./store.js";
import type { Refusal } from "./tool.js";

const INBOX_PAGE = 50;

const own = (party: string, where: string): Effect.Effect<Recipient> => {
	const recipient = recipientOf(party);
	return typeof recipient === "string"
		? Effect.succeed(recipient)
		: Effect.die(
				new Error(
					`${where}: ${JSON.stringify(party)} has no inbox of its own: ${recipient.problem}; next: name a party user:<id>, outside:<name>, agent:<id> or flow:<id>, read from text by recipientOf`,
				),
			);
};

const theirs = (
	where: string,
): Effect.Effect<`user:${string}`, never, Writes> =>
	Effect.gen(function* () {
		const sent = callerOf(yield* Writes);
		if (sent === undefined) {
			return yield* Effect.die(
				new Error(
					`${where}: run on a unit of work no service's run opened, so it is nobody's; next: run it in a service a surface runs`,
				),
			);
		}
		const party = partyOf(yield* sent);
		const id = userOf(party);
		if (id === undefined) {
			return yield* Effect.die(
				new Error(
					`${where}: the caller acts for ${party ?? "nobody"}, and an inbox is read by the person it is for alone, an agent acting for itself having none; next: offer it to a signed-in person`,
				),
			);
		}
		return userParty(id);
	});

export const stageMessage = (
	to: Recipient,
	name: string,
	payload: unknown,
	options: { readonly key?: string | undefined } = {},
): Effect.Effect<Fact | undefined, KeyReused, JournalStore | Writes> =>
	Effect.gen(function* () {
		const sent = callerOf(yield* Writes);
		if (sent === undefined) {
			return yield* Effect.die(
				new Error(
					`stageMessage: the message ${name} to ${to} is staged on a unit of work no service's run opened, so nobody sends it; next: stage it in a service a surface, a step or an agent's tool runs`,
				),
			);
		}
		const { key } = options;
		const held = key === undefined ? undefined : unstorable(key);
		if (held !== undefined) {
			return yield* Effect.die(
				new Error(
					`stageMessage: the key ${JSON.stringify(key)} holds ${held}, which the store cannot hold; next: give a key without it`,
				),
			);
		}
		const from = senderOf(yield* sent);
		const inbox = inboxOfParty(yield* own(to, "stageMessage"));
		if (isSignalTo(to, name)) {
			return yield* Effect.die(
				new Error(
					flowOf(to) !== undefined
						? `stageMessage: a message to ${to} is named ${name}, and a flow takes a party's message by the name ${MESSAGE_WAIT} alone, its other waits being answered by signals under their own rules; next: name it ${MESSAGE_WAIT}, or signal the wait`
						: `stageMessage: a message to ${to} named ${name} would be taken as its delivery's, never delivered; next: name it otherwise`,
				),
			);
		}
		const facts = [messageFact(inbox, name, payload, from, key)];
		const store = yield* JournalStore;
		const delivery = deliveryNameOf(to);
		if (delivery !== undefined) {
			if ((yield* Effect.orDie(store.highest(to))) === 0) {
				const opened = yield* Effect.orDie(
					startOf(`delivery to ${to}`, to, {
						flow: delivery,
						input: null,
						takes: Schema.Null,
						version: DELIVERY_VERSION,
					}),
				);
				yield* stage({ entityId: to, facts: [opened], fence: "new" });
			}
		}
		if (key === undefined) {
			yield* stage({ entityId: inbox, facts, fence: "any" });
			return undefined;
		}
		const after = yield* Effect.orDie(store.highest(inbox));
		const recorded = yield* Effect.orDie(store.keyed(inbox, key));
		if (recorded !== undefined) {
			return sameMessage(recorded, name, payload, from)
				? recorded
				: yield* Effect.fail(new KeyReused({ id: to, key }));
		}
		yield* stage({ entityId: inbox, facts, after });
		return undefined;
	});

export const inboxPage = (
	before?: number,
): Effect.Effect<ReadonlyArray<Fact>, never, JournalStore | Writes> =>
	Effect.gen(function* () {
		const party = yield* theirs("inboxPage");
		const inbox = inboxOfParty(party);
		if (before !== undefined && !Number.isSafeInteger(before)) {
			return yield* Effect.die(
				new Error(
					`inboxPage: ${party} has no message ${before} to read below; next: give before a message's seq, the last of the page before`,
				),
			);
		}
		const store = yield* JournalStore;
		const upTo =
			before === undefined
				? yield* Effect.orDie(store.highest(inbox))
				: before - 1;
		const facts = yield* Effect.orDie(
			store.load(inbox, { after: Math.max(0, upTo - INBOX_PAGE), upTo }),
		);
		return [...facts].reverse();
	});

const markAt = (
	store: Pick<StoreReads, "load">,
	delivery: string,
	last: number,
): Effect.Effect<number, StoreError> =>
	last === 0
		? Effect.succeed(0)
		: Effect.map(store.load(delivery, { after: last - 1 }), ([fact]) => {
				const upTo = fact?.payload.upTo;
				return typeof upTo === "number" ? upTo : 0;
			});

const readingOf = (
	party: Recipient,
): Effect.Effect<number, never, JournalStore> =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const delivery = deliveryOf(party);
		return yield* Effect.orDie(
			markAt(store, delivery, yield* Effect.orDie(store.highest(delivery))),
		);
	});

export const readUpTo = (): Effect.Effect<
	number,
	never,
	JournalStore | Writes
> => Effect.flatMap(theirs("readUpTo"), readingOf);

export const unread = (): Effect.Effect<number, never, JournalStore | Writes> =>
	Effect.gen(function* () {
		const party = yield* theirs("unread");
		const store = yield* JournalStore;
		const inbox = inboxOfParty(party);
		const head = yield* Effect.orDie(store.highest(inbox));
		const read = yield* readingOf(party);
		const record = yield* Effect.orDie(
			store.highestOfKind(inbox, PERSON_ERASED),
		);
		if (record <= read) return Math.max(0, head - read);
		const above = yield* Effect.orDie(store.load(inbox, { after: read }));
		return above.filter(({ kind }) => kind !== PERSON_ERASED).length;
	});

export const stageRead = (
	upTo: number,
): Effect.Effect<void, never, JournalStore | Writes> =>
	Effect.gen(function* () {
		const party = yield* theirs("stageRead");
		const store = yield* JournalStore;
		const inbox = inboxOfParty(party);
		const head = yield* Effect.orDie(store.highest(inbox));
		if (!Number.isSafeInteger(upTo) || upTo > head) {
			return yield* Effect.die(
				new Error(
					`stageRead: ${party} has no message ${upTo}, its inbox's highest being ${head}; next: read up to a message its inbox holds`,
				),
			);
		}
		const delivery = deliveryOf(party);
		const after = yield* Effect.orDie(store.highest(delivery));
		if (upTo <= (yield* Effect.orDie(markAt(store, delivery, after)))) return;
		yield* stage({
			entityId: delivery,
			facts: [readingFact(delivery, upTo)],
			after,
		});
	});

const UTF8 = new TextEncoder();

type Person = `user:${string}`;

const notifying = (
	request: string,
	notify: ReadonlyArray<Person>,
	from: Recipient,
): Effect.Effect<void, never, Writes> =>
	Effect.forEach(
		notify,
		(party) => {
			const inbox = inboxOfParty(party);
			return stage({
				entityId: inbox,
				facts: [messageFact(inbox, REQUEST_WAIT, { request }, from, undefined)],
				fence: "any",
			});
		},
		{ discard: true },
	);

const strangerIn = (
	where: string,
	request: string,
	notify: ReadonlyArray<string>,
): Effect.Effect<void> => {
	const stranger = notify.find((party) => userOf(party) === undefined);
	return stranger === undefined
		? Effect.void
		: Effect.die(
				new Error(
					`${where}: ${request} would notify ${stranger}, and a request notifies a person alone; next: name user:<id> parties`,
				),
			);
};

const tooMany = (name: string, count: number): Refusal => ({
	reason: `${count} people would be notified of ${name}, and a request notifies at most ${MOST_REQUEST_PEOPLE}`,
	next: "name fewer people to notify; everyone who may answer sees it in their list",
	kind: "invalid" as const,
});

export const openRequest = ({
	notify = [],
	...opened
}: RequestOpened & {
	readonly notify?: ReadonlyArray<Person> | undefined;
}): Effect.Effect<
	{
		readonly result: {
			readonly request: string;
			readonly notified: ReadonlyArray<Person>;
		};
	},
	Refusal,
	FlowContext | Writes
> =>
	Effect.gen(function* () {
		const { id } = yield* FlowContext;
		const name = yield* Stepping;
		if (name === undefined) {
			return yield* Effect.die(
				new Error(
					"openRequest: a request is opened in a step, whose name its id holds; next: call it in the step's effect",
				),
			);
		}
		const request = requestAt(id, name);
		const long = UTF8.encode(request).length;
		if (long > MOST_REQUEST_ID_BYTES) {
			return yield* Effect.die(
				new Error(
					`openRequest: the step ${name} takes its request's id to ${long} bytes, and the store indexes one of at most ${MOST_REQUEST_ID_BYTES}; next: give the step a shorter name`,
				),
			);
		}
		const may = [...new Set(opened.may)];
		if (may.length === 0) {
			return yield* Effect.fail({
				reason: `nobody may be asked for ${opened.call.name}`,
				next: "tell the person no one can be asked for it",
				kind: "forbidden" as const,
			});
		}
		if (may.length > MOST_REQUEST_ADDRESSES) {
			return yield* Effect.fail({
				reason: `the rule of who may answer ${opened.call.name} names ${may.length} people and roles, and a request names at most ${MOST_REQUEST_ADDRESSES}`,
				next: "tell the person it cannot be asked for here",
				kind: "invalid" as const,
			});
		}
		const odd = may.find((address) => !isRequestAddress(address));
		if (odd !== undefined) {
			return yield* Effect.die(
				new Error(
					`openRequest: ${request} may be answered by ${odd}, and who may answer is named user:<id> or role:<name>; next: give the call's rule as such addresses`,
				),
			);
		}
		const told = [...new Set(notify)];
		if (told.length > MOST_REQUEST_PEOPLE) {
			return yield* Effect.fail(tooMany(opened.call.name, told.length));
		}
		yield* strangerIn("openRequest", request, told);
		const bytes = UTF8.encode(
			JSON.stringify({ call: opened.call, why: opened.why }) ?? "",
		).length;
		if (bytes > MOST_REQUEST_BYTES) {
			return yield* Effect.fail({
				reason: `the call to ${opened.call.name} and why are ${bytes} bytes, and a request holds at most ${MOST_REQUEST_BYTES}`,
				next: "ask for a call with a smaller input, or name what it acts on by its id",
				kind: "invalid" as const,
			});
		}
		yield* stage({
			entityId: request,
			facts: [
				requestFact(request, {
					type: "request_opened",
					opened: { ...opened, may },
				}),
				...(told.length === 0
					? []
					: [requestFact(request, { type: "request_notified", to: told })]),
			],
			fence: "new",
		});
		yield* notifying(request, told, flowParty(segmentOf(id).first));
		return { result: { request, notified: told } };
	});

export const notifyRequest = (
	request: string,
	notify: ReadonlyArray<Person>,
): Effect.Effect<
	{
		readonly result: {
			readonly request: string;
			readonly notified: ReadonlyArray<Person>;
		};
	},
	Refusal,
	FlowContext | Writes
> =>
	Effect.gen(function* () {
		const { id, store, journal } = yield* FlowContext;
		const read = requestIdsOf(journal.facts).includes(request)
			? requestOf(yield* Effect.orDie(store.load(request)))
			: undefined;
		if (read === undefined) {
			return yield* Effect.die(
				new Error(
					`notifyRequest: ${request} is no request of ${id}; next: notify of a request this flow opened`,
				),
			);
		}
		yield* strangerIn("notifyRequest", request, notify);
		if (!REQUEST_MOVES.request_notified.from.includes(read.state)) {
			return yield* Effect.fail({
				reason: `the request ${REQUEST_SAID[read.state]}`,
				next: "tell the person what came of it",
				kind: "conflict" as const,
			});
		}
		const told = [...new Set(notify)].filter(
			(party) => !read.notified.includes(party),
		);
		if (read.notified.length + told.length > MOST_REQUEST_PEOPLE) {
			return yield* Effect.fail(
				tooMany(read.opened.call.name, read.notified.length + told.length),
			);
		}
		if (told.length > 0) {
			yield* stage({
				entityId: request,
				facts: [requestFact(request, { type: "request_notified", to: told })],
				after: read.head,
			});
			yield* notifying(request, told, flowParty(segmentOf(id).first));
		}
		return { result: { request, notified: told } };
	});

const answered = (
	flow: string,
	request: string,
	granted: boolean,
	by: PartyId,
): Write => {
	const inbox = inboxOf(flow);
	return {
		entityId: inbox,
		facts: [
			messageFact(inbox, REQUEST_WAIT, { request, granted }, by, undefined),
		],
	};
};

export const UNANSWERABLE: Refusal = {
	reason: "no request of that id is one you may answer",
	next: "answer a request whose rule names you or your role",
	kind: "not found",
};

export const answerRequest = (
	request: string,
	answer:
		| { readonly granted: true }
		| { readonly granted: false; readonly reason: string },
): Effect.Effect<void, Refusal, JournalStore | Writes> =>
	Effect.gen(function* () {
		const sent = callerOf(yield* Writes);
		if (sent === undefined) {
			return yield* Effect.die(
				new Error(
					"answerRequest: run on a unit of work no service's run opened, so nobody answers; next: run it in a service a surface runs",
				),
			);
		}
		const caller = yield* sent;
		if (caller.agent !== undefined) {
			return yield* Effect.fail({
				reason: "a request is answered by a person, never by an agent's tool",
				next: "ask the person to answer it",
				kind: "forbidden" as const,
			});
		}
		if (caller.user === undefined) {
			return yield* Effect.fail({
				reason: "a request is answered by a person, and nobody is signed in",
				next: "sign in first",
				kind: "forbidden" as const,
			});
		}
		const by = userParty(caller.user.id);
		const { role } = caller.user;
		const store = yield* JournalStore;
		const flow = requestFlow(request);
		const read =
			flow === undefined
				? undefined
				: requestOf(yield* Effect.orDie(store.load(request)));
		if (
			read === undefined ||
			flow === undefined ||
			!mayAnswer(read.opened.may, caller.user.id, role)
		) {
			return yield* Effect.fail(UNANSWERABLE);
		}
		const move =
			REQUEST_MOVES[answer.granted ? "request_granted" : "request_declined"];
		if (!move.from.includes(read.state)) {
			if (read.state === move.to && read.by === by) return;
			return yield* Effect.fail({
				reason: `the request ${REQUEST_SAID[read.state]}`,
				next: "answer a request still open",
				kind: "conflict" as const,
			});
		}
		const held = typeof role === "string" ? { role } : {};
		yield* stage({
			entityId: request,
			facts: [
				requestFact(
					request,
					answer.granted
						? { type: "request_granted", by, ...held }
						: { type: "request_declined", by, ...held, reason: answer.reason },
				),
			],
			after: read.head,
		});
		yield* stage(answered(flow, request, answer.granted, by));
	});

export const withdrawRequest = (
	store: Store,
	request: string,
	{ by, reason }: { readonly by: PartyId; readonly reason: string },
): Effect.Effect<RequestState | undefined, StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const flow = requestFlow(request);
		const read = requestOf(yield* store.load(request));
		if (
			flow !== undefined &&
			read !== undefined &&
			ANSWERABLE.has(read.state)
		) {
			yield* store.append([
				withdrawal(request, read.head, by, reason),
				answered(flow, request, false, by),
			]);
		}
		return read?.state;
	});
