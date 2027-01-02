import { Effect } from "effect";
import { isRequestId, requestFlow, userOf } from "./id.js";
import { PERSON_ERASED } from "./people.js";
import type { Fact, NewFact, Store, StoreError } from "./store.js";

export type RequestState =
	| "open"
	| "granted"
	| "declined"
	| "withdrawn"
	| "ran";

export type RequestFactKind =
	| "request_opened"
	| "request_notified"
	| "request_granted"
	| "request_declined"
	| "request_withdrawn"
	| "request_ran";

export const REQUEST_MOVES: Readonly<
	Record<
		RequestFactKind,
		{
			readonly from: ReadonlyArray<RequestState | null>;
			readonly to: RequestState;
		}
	>
> = {
	request_opened: { from: [null], to: "open" },
	request_notified: { from: ["open"], to: "open" },
	request_granted: { from: ["open"], to: "granted" },
	request_declined: { from: ["open"], to: "declined" },
	request_withdrawn: { from: ["open", "granted"], to: "withdrawn" },
	request_ran: { from: ["granted"], to: "ran" },
};

const followedBy = (
	...kinds: ReadonlyArray<RequestFactKind>
): ReadonlySet<RequestState> =>
	new Set(
		kinds.flatMap((kind) =>
			REQUEST_MOVES[kind].from.filter(
				(state): state is RequestState => state !== null,
			),
		),
	);

export const ANSWERABLE: ReadonlySet<RequestState> = followedBy(
	"request_granted",
	"request_declined",
);

export const REQUEST_SAID: Readonly<Record<RequestState, string>> = {
	open: "is still open",
	granted: "has been granted",
	declined: "has been declined",
	withdrawn: "has been withdrawn",
	ran: "has been granted and run",
};

export const STANDING: ReadonlySet<RequestState> =
	followedBy("request_withdrawn");

export const REQUEST_WAIT = "request";

export const MOST_REQUEST_BYTES = 16_384;

export const MOST_REQUEST_PEOPLE = 50;

export const MOST_REQUEST_ADDRESSES = 50;

export type RequestAddress = `user:${string}` | `role:${string}`;

export interface RequestCall {
	readonly name: string;
	readonly input: unknown;
}

export interface RequestOpened {
	readonly call: RequestCall;
	readonly for: string;
	readonly may: ReadonlyArray<RequestAddress>;
	readonly why: string;
}

export interface Request {
	readonly state: RequestState;
	readonly opened: RequestOpened;
	readonly notified: ReadonlyArray<`user:${string}`>;
	readonly by: string | undefined;
	readonly role: string | undefined;
	readonly ranAs: string | null | undefined;
	readonly reason: string | undefined;
	readonly head: number;
}

const isMove = (kind: string): kind is RequestFactKind => kind in REQUEST_MOVES;

const ROLE = "role:";

export const isRequestAddress = (address: unknown): address is RequestAddress =>
	typeof address === "string" &&
	(userOf(address) !== undefined ||
		(address.startsWith(ROLE) && address.length > ROLE.length));

export const mayAnswer = (
	may: ReadonlyArray<string> | undefined,
	user: string,
	role: string | null | undefined,
): boolean =>
	Array.isArray(may) &&
	(may.includes(`user:${user}`) ||
		(typeof role === "string" &&
			role !== "" &&
			may.includes(`${ROLE}${role}`)));

const people = (value: unknown): ReadonlyArray<`user:${string}`> =>
	Array.isArray(value)
		? value.filter(
				(each): each is `user:${string}` => userOf(String(each)) !== undefined,
			)
		: [];

const reasonOf = ({ reason }: NewFact): string | undefined =>
	reason === "" ? undefined : (reason as string | undefined);

export const requestOf = (
	facts: ReadonlyArray<{ readonly seq: number; readonly payload: NewFact }>,
): Request | undefined => {
	let read: Request | undefined;
	for (const { seq, payload } of facts) {
		const kind = payload.type;
		if (kind === PERSON_ERASED) continue;
		if (!isMove(kind)) {
			throw new Error(`a request records ${kind}, no move of a request`);
		}
		const move = REQUEST_MOVES[kind];
		if (!move.from.includes(read?.state ?? null)) {
			throw new Error(
				`a request ${read?.state ?? "never opened"} records ${kind}, which follows ${move.from.map((each) => each ?? "nothing").join(" or ")}`,
			);
		}
		if (read === undefined) {
			read = {
				state: move.to,
				opened: payload.opened as RequestOpened,
				notified: [],
				by: undefined,
				role: undefined,
				ranAs: undefined,
				reason: undefined,
				head: seq,
			};
			continue;
		}
		const at = { ...read, state: move.to, head: seq };
		read =
			kind === "request_notified"
				? {
						...at,
						notified: [...new Set([...read.notified, ...people(payload.to)])],
					}
				: kind === "request_ran"
					? {
							...at,
							ranAs:
								typeof payload.role === "string" || payload.role === null
									? payload.role
									: undefined,
						}
					: kind === "request_withdrawn"
						? {
								...at,
								by: payload.by as string | undefined,
								reason: reasonOf(payload),
							}
						: {
								...at,
								by: payload.by as string | undefined,
								role:
									typeof payload.role === "string" ? payload.role : undefined,
								reason: reasonOf(payload),
							};
	}
	return read;
};

export const projectOpenRequest = (
	facts: ReadonlyArray<{ readonly seq: number; readonly payload: NewFact }>,
): ReadonlyArray<RequestAddress> => {
	const read = requestOf(facts);
	const may: unknown = read?.opened.may;
	return read !== undefined && ANSWERABLE.has(read.state) && Array.isArray(may)
		? [...new Set(may.filter(isRequestAddress))]
		: [];
};

const keepsRows = (kind: RequestFactKind): boolean =>
	REQUEST_MOVES[kind].from.every(
		(state) =>
			state !== null &&
			ANSWERABLE.has(state) === ANSWERABLE.has(REQUEST_MOVES[kind].to),
	);

export const movedRequests = (
	written: ReadonlyArray<Pick<Fact, "entityId" | "kind">>,
): ReadonlyArray<string> => {
	const ids = new Set<string>();
	for (const fact of written) {
		if (
			isRequestId(fact.entityId) &&
			!(isMove(fact.kind) && keepsRows(fact.kind))
		) {
			ids.add(fact.entityId);
		}
	}
	return [...ids];
};

export const WAITING_MOST = 100;

export const WAITING_COUNT_MOST = 1_000;

export interface WaitingPerson {
	readonly id: string;
	readonly role?: string | null | undefined;
}

export interface WaitingRequest {
	readonly request: string;
	readonly flow: string;
	readonly call: RequestCall;
	readonly for: string;
	readonly why: string;
	readonly since: Date;
	readonly notified: boolean;
}

export interface WaitingQuery {
	readonly person: WaitingPerson;
	readonly before?: Pick<WaitingRequest, "request"> | undefined;
	readonly limit: number;
}

export interface WaitingCountQuery {
	readonly person: WaitingPerson;
	readonly limit: number;
}

export const addressesOf = (
	person: WaitingPerson,
): ReadonlyArray<RequestAddress> =>
	typeof person.role === "string" && person.role !== ""
		? [`user:${person.id}`, `${ROLE}${person.role}` as RequestAddress]
		: [`user:${person.id}`];

export const openedFor = (
	first: Fact | undefined,
	person: WaitingPerson,
): boolean =>
	first?.kind === "request_opened" &&
	mayAnswer(
		(first.payload.opened as Partial<RequestOpened> | undefined)?.may,
		person.id,
		person.role,
	);

export type OpenRequest = Omit<WaitingRequest, "notified"> &
	Pick<RequestOpened, "may"> &
	Pick<Request, "notified">;

export const openRequestOf = (
	id: string,
	shown: ReadonlyArray<Fact>,
): OpenRequest | undefined => {
	const read = requestOf(shown);
	const flow = requestFlow(id);
	const opened = shown[0];
	if (
		read === undefined ||
		flow === undefined ||
		opened === undefined ||
		!ANSWERABLE.has(read.state)
	) {
		return undefined;
	}
	const { call, for: asker, why, may } = read.opened;
	return {
		request: id,
		flow,
		call,
		for: asker,
		why,
		may,
		since: opened.recordedAt,
		notified: read.notified,
	};
};

export const waitingOf = (
	id: string,
	shown: ReadonlyArray<Fact>,
	person: WaitingPerson,
): WaitingRequest | undefined => {
	const open = openRequestOf(id, shown);
	if (open === undefined || !mayAnswer(open.may, person.id, person.role)) {
		return undefined;
	}
	const { may: _, notified, ...request } = open;
	return { ...request, notified: notified.includes(`user:${person.id}`) };
};

export const requestIdsOf = (
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: NewFact }>,
): ReadonlyArray<string> => {
	const ids = new Set<string>();
	for (const fact of facts) {
		const named =
			fact.kind === "flow_started"
				? fact.payload.requests
				: fact.kind === "step_completed"
					? fact.payload.entities
					: undefined;
		if (!Array.isArray(named)) continue;
		for (const each of named) {
			if (typeof each === "string" && isRequestId(each)) ids.add(each);
		}
	}
	return [...ids];
};

interface Named {
	readonly id: string;
	readonly request: Request;
}

export const requestsOf = (
	store: Pick<Store, "load">,
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: NewFact }>,
): Effect.Effect<ReadonlyArray<Named>, StoreError> =>
	Effect.gen(function* () {
		const found: Array<Named> = [];
		for (const id of requestIdsOf(facts)) {
			const request = requestOf(yield* store.load(id));
			if (request !== undefined) found.push({ id, request });
		}
		return found;
	});

export const isStanding = ({ request }: Named): boolean =>
	STANDING.has(request.state);

export const isWithdrawn = ({ request }: Named): boolean =>
	request.state === REQUEST_MOVES.request_withdrawn.to;

export const standingRequests = (
	store: Pick<Store, "load">,
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: NewFact }>,
): Effect.Effect<ReadonlyArray<Named>, StoreError> =>
	Effect.map(requestsOf(store, facts), (named) => named.filter(isStanding));
