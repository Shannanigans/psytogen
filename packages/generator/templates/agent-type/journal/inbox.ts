import {
	answerRequest,
	erasureOf,
	inboxPage,
	JournalStore,
	mayAnswer,
	type PartyId,
	REQUEST_SAID,
	readUpTo,
	refuse,
	repository,
	requestFlow,
	requestOf,
	type StoreReads,
	stageRead,
	UNANSWERABLE,
	unread,
	userOf,
	WAITING_COUNT_MOST,
	type WaitingPerson,
} from "@psytogen/flow";
import { approversOf } from "@psytogen/runtime";
import { Effect } from "effect";
import { registeredFlow } from "../../providers/offers/offers.ts";

const outcomeOf = (
	store: StoreReads,
	id: unknown,
	person: PartyId | undefined,
	role: string | null | undefined,
) =>
	Effect.gen(function* () {
		const user = userOf(person);
		if (
			typeof id !== "string" ||
			requestFlow(id) === undefined ||
			user === undefined
		) {
			return undefined;
		}
		const read = requestOf(yield* Effect.orDie(store.load(id)));
		if (
			read === undefined ||
			!read.notified.some((to) => to === person) ||
			!mayAnswer(read.opened.may, user, role)
		) {
			return undefined;
		}
		return {
			said: REQUEST_SAID[read.state],
			by: read.by ?? null,
			reason: read.reason ?? null,
		};
	});

export const inbox = repository(
	(person: PartyId | undefined, role: string | null | undefined) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const page = yield* inboxPage();
			const received = page.filter(({ kind }) => kind === "message_received");
			const messages = yield* Effect.forEach(received.reverse(), (fact) =>
				Effect.gen(function* () {
					const { name, from, payload } = fact.payload;
					const erased = erasureOf(fact)?.words;
					const outcome =
						name === "request"
							? yield* outcomeOf(
									store,
									(payload as { request?: unknown } | null)?.request,
									person,
									role,
								)
							: undefined;
					return {
						seq: fact.seq,
						name: String(name),
						from: typeof from === "string" ? from : null,
						payload,
						...(erased === undefined ? {} : { erased }),
						...(outcome === undefined ? {} : { outcome }),
					};
				}),
			);
			return {
				messages,
				readUpTo: yield* readUpTo(),
				unread: yield* unread(),
			};
		}),
);

export const WAITING_PAGE = 20;

// A `before` naming a request whose rule names neither them nor their role answers no page, so a page
// tells nothing of another's.
export const waiting = repository(
	(person: WaitingPerson, before: string | undefined) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const count = yield* Effect.orDie(
				store.waitingCount({ person, limit: WAITING_COUNT_MOST }),
			);
			const read = yield* Effect.orDie(
				store.waitingFor({
					person,
					before: before === undefined ? undefined : { request: before },
					limit: WAITING_PAGE + 1,
				}),
			);
			const shown = read.slice(0, WAITING_PAGE);
			return {
				requests: shown.map((each) => ({
					request: each.request,
					flow: each.flow,
					call: each.call,
					for: each.for,
					why: each.why,
					since: each.since.toISOString(),
					notified: each.notified,
				})),
				next:
					read.length > WAITING_PAGE ? (shown.at(-1)?.request ?? null) : null,
				count,
			};
		}),
);

export const markRead = repository((upTo: number) =>
	Effect.gen(function* () {
		if (upTo > (yield* readUpTo()) + (yield* unread())) return false;
		yield* stageRead(upTo);
		return true;
	}),
);

export const answer = repository(
	(
		id: string,
		given:
			| { readonly granted: true }
			| { readonly granted: false; readonly reason: string },
		person: PartyId | undefined,
		role: string | null | undefined,
	) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const flow = requestFlow(id);
			const read =
				flow === undefined
					? undefined
					: requestOf(yield* Effect.orDie(store.load(id)));
			const user = userOf(person);
			if (
				flow === undefined ||
				read === undefined ||
				user === undefined ||
				!mayAnswer(read.opened.may, user, role)
			) {
				return yield* Effect.fail(UNANSWERABLE);
			}
			const { opened } = read;
			const row = yield* Effect.orDie(store.instance(flow));
			const approvers =
				row === undefined ? undefined : approversOf(registeredFlow(row.flow));
			if (approvers !== undefined) {
				const now = yield* Effect.result(approvers(opened.call, opened.for));
				if (now._tag === "Failure" || !mayAnswer(now.success, user, role)) {
					return yield* refuse(
						`you are no longer among the people who may answer a call of ${opened.call.name}`,
						"leave it to another person who may answer it",
					);
				}
			}
			yield* answerRequest(id, given);
		}),
);
