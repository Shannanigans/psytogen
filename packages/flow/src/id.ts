import { Data } from "effect";
import { MESSAGE_WAIT, RETRY } from "./constants.js";
import type { Fact } from "./store.js";

const UNPAIRED =
	/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export const unstorable = (text: string): string | undefined => {
	if (text.includes("\u0000")) return "U+0000";
	const at = text.search(UNPAIRED);
	return at === -1
		? undefined
		: `U+${text.charCodeAt(at).toString(16).toUpperCase()}`;
};

const entriesOf = (
	value: object,
): ReadonlyArray<readonly [unknown, unknown]> =>
	value instanceof Map
		? [...value]
		: value instanceof Set
			? [...value].map((each, index) => [index, each] as const)
			: Object.entries(value);

const MOST_SHOWN = 120;

export const shown = (text: string): string => {
	const points = [...text];
	return points.length <= MOST_SHOWN
		? text
		: `${points.slice(0, MOST_SHOWN).join("")}…`;
};

const firstText = <A>(
	value: unknown,
	visit: (text: string, at: () => string) => A | undefined,
): A | undefined => {
	const left: Array<readonly [unknown, string]> = [[value, ""]];
	const met = new Set<object>();
	const under = (at: string, key: string): string =>
		at === "" ? key : `${at}.${key}`;
	for (let next = left.pop(); next !== undefined; next = left.pop()) {
		const [each, at] = next;
		if (typeof each === "string") {
			const answer = visit(each, () => at);
			if (answer !== undefined) return answer;
			continue;
		}
		if (
			typeof each !== "object" ||
			each === null ||
			ArrayBuffer.isView(each) ||
			met.has(each)
		) {
			continue;
		}
		met.add(each);
		const entries = entriesOf(each);
		for (let index = entries.length - 1; index >= 0; index -= 1) {
			const [key, inner] = entries[index] as readonly [unknown, unknown];
			if (typeof key === "string") {
				const answer = visit(key, () => under(at, "(a key)"));
				if (answer !== undefined) return answer;
			} else if (typeof key === "object" && key !== null) {
				left.push([key, under(at, "(a key)")]);
			}
			left.push([inner, under(at, String(key))]);
		}
	}
	return undefined;
};

export const unstorableIn = (
	value: unknown,
): { readonly at: string; readonly held: string } | undefined =>
	firstText(value, (text, at) => {
		const held = unstorable(text);
		return held === undefined ? undefined : { at: shown(at()), held };
	});

export const shownIn = (value: unknown, text: string): string => {
	if (text.length <= MOST_SHOWN) return text;
	const held = new Set<string>();
	firstText(value, (each) => {
		if (each.length <= MOST_SHOWN) return;
		for (const form of [each, JSON.stringify(each).slice(1, -1)]) {
			if (text.includes(form)) held.add(form);
		}
	});
	return [...held]
		.sort((a, b) => b.length - a.length)
		.reduce((cut, each) => cut.replaceAll(each, () => shown(each)), text);
};

export const storableText = (text: string): string =>
	text.replaceAll("\u0000", "�").replace(UNPAIRED, "�");

declare const FLOW_ID: unique symbol;

export type FlowId = string & { readonly [FLOW_ID]: true };

export const INBOX_SUFFIX = "/inbox";

const THREAD_SUFFIX = "/thread";

const REQUEST = "request:";

const USER = "user:";

export const OUTSIDE = "outside:";

const FLOW = "flow:";

const FORK_SEPARATOR = "~";

const SEGMENT = /^(.+)#([1-9][0-9]*)$/;

export const MOST_FLOW_NAME_BYTES = 128;

const MOST_START_BYTES = 1024;

export const MOST_ENTITY_BYTES = 2 * MOST_START_BYTES;

export const MOST_FAMILY_BYTES = 2513;

export const familyBytesOver = (
	parent: string,
	child: string,
): number | undefined => {
	const bytes = UTF8.encode(parent).length + UTF8.encode(child).length;
	return bytes > MOST_FAMILY_BYTES ? bytes : undefined;
};

export const flowNameBytesOver = (name: string): number | undefined => {
	const bytes = UTF8.encode(name).length;
	return bytes > MOST_FLOW_NAME_BYTES ? bytes : undefined;
};

const UTF8 = new TextEncoder();

export const entityIdBytesOver = (id: string): number | undefined => {
	if (id.length * 3 <= MOST_ENTITY_BYTES) return undefined;
	const bytes = UTF8.encode(id).length;
	return bytes > MOST_ENTITY_BYTES ? bytes : undefined;
};

export class BadFlowId extends Data.TaggedError("BadFlowId")<{
	readonly id: string;
	readonly reason: string;
}> {
	override get message(): string {
		return `the id ${JSON.stringify(this.id)} cannot be a flow's: ${this.reason}; next: start the flow at an id of another form`;
	}
}

const notFlowId = (text: string): string | undefined => {
	if (text === "") return "it is empty";
	const held = unstorable(text);
	if (held !== undefined)
		return `it holds ${held}, which the store cannot hold`;
	if (inboxed(text) !== undefined) return "it ends /inbox, a flow's inbox";
	if (text.endsWith(THREAD_SUFFIX)) return "it ends /thread, a flow's thread";
	if (isRequestId(text)) return "it begins request:, a request's id";
	if (text.startsWith(USER)) {
		return "it begins user:, a party's id, whose inbox is its own";
	}
	return undefined;
};

export const isFlowId = (text: string): text is FlowId =>
	notFlowId(text) === undefined;

export const flowIdOf = (text: string): FlowId | BadFlowId => {
	const reason = notFlowId(text);
	return reason === undefined
		? (text as FlowId)
		: new BadFlowId({ id: text, reason });
};

export const segmentOf = (
	id: string,
): { readonly first: string; readonly n: number } => {
	const match = SEGMENT.exec(id);
	const first = match?.[1];
	const n = Number(match?.[2]);
	return first !== undefined && n >= 2 ? { first, n } : { first: id, n: 1 };
};

const segmentAt = (first: string, n: number): string =>
	n === 1 ? first : `${first}#${n}`;

export const nextSegment = (id: FlowId): FlowId => {
	const { first, n } = segmentOf(id);
	return segmentAt(first, n + 1) as FlowId;
};

export const openedByEnd = (id: string): FlowId | undefined =>
	deliveryNameOf(segmentOf(id).first) === undefined
		? undefined
		: nextSegment(id as FlowId);

export const segmentsOf = (id: string): ReadonlyArray<string> => {
	const { first, n } = segmentOf(id);
	return Array.from({ length: n }, (_, at) => segmentAt(first, at + 1));
};

export const flowIdProblem = (id: string): string | undefined => {
	const reason = notFlowId(id);
	if (reason !== undefined) return reason;
	if (id.startsWith(FLOW)) {
		return "it begins flow:, a party's id, naming the flow at the id after it";
	}
	if (id.startsWith(OUTSIDE)) {
		return "it begins outside:, a party's id, whose delivery its first message starts";
	}
	const { n } = segmentOf(id);
	return n >= 2
		? `it ends #${n}, a segment of a longer conversation`
		: undefined;
};

export const startIdProblem = (id: string): string | undefined => {
	const problem = flowIdProblem(id);
	if (problem !== undefined) return problem;
	if (id.includes(FORK_SEPARATOR)) {
		return `it holds ${FORK_SEPARATOR}, which only a step's started child and a fork take`;
	}
	const bytes = new TextEncoder().encode(id).length;
	return bytes > MOST_START_BYTES
		? `it is ${bytes} bytes long, and a flow started from outside takes an id of at most ${MOST_START_BYTES}`
		: undefined;
};

export const flowOn = (flow: string, entity: string): string =>
	`${flow}:${entity}`;

export const standingOn = (flow: string): string => flowOn(flow, "standing");

export const entityOf = (id: string, flow: string): string | undefined =>
	id.startsWith(`${flow}:`) ? id.slice(flow.length + 1) : undefined;

export const inboxOf = (id: string): string =>
	`${segmentOf(id).first}${INBOX_SUFFIX}`;

export const inboxed = (entity: string): string | undefined =>
	entity.endsWith(INBOX_SUFFIX)
		? entity.slice(0, -INBOX_SUFFIX.length)
		: undefined;

export const threadOf = (first: string): string => `${first}${THREAD_SUFFIX}`;

export const threaded = (entity: string): string | undefined =>
	entity.endsWith(THREAD_SUFFIX)
		? entity.slice(0, -THREAD_SUFFIX.length)
		: undefined;

export const requestAt = (flow: string, name: string): string => {
	if (name === "") throw new Error("requestAt: a request's name is empty");
	return `${REQUEST}${flow}/${name.replace(/[%/]/g, (each) => (each === "%" ? "%25" : "%2F"))}`;
};

export const requestFlow = (request: string): string | undefined => {
	if (!isRequestId(request)) return undefined;
	const at = request.lastIndexOf("/");
	return at > REQUEST.length && at < request.length - 1
		? request.slice(REQUEST.length, at)
		: undefined;
};

export const MOST_REQUEST_ID_BYTES = 2676;

export const isRequestId = (entity: string): boolean =>
	entity.startsWith(REQUEST) && entity.length > REQUEST.length;

export const requestName = (
	request: string,
	flow: string,
): string | undefined => {
	const prefix = `${REQUEST}${flow}/`;
	const name = request.startsWith(prefix)
		? request.slice(prefix.length)
		: undefined;
	return name === undefined || name === "" || name.includes("/")
		? undefined
		: name.replace(/%(25|2F)/g, (_, code) => (code === "25" ? "%" : "/"));
};

export const childOf = (id: string, part: string | number): string =>
	`${id}${FORK_SEPARATOR}${part}`;

export const forkedFrom = (
	entity: string,
	part: string | number,
): string | undefined => {
	const suffix = `${FORK_SEPARATOR}${part}`;
	return entity.endsWith(suffix) ? entity.slice(0, -suffix.length) : undefined;
};

export const PARTY_KINDS = ["user", "flow", "agent", "outside"] as const;

type PartyKind = (typeof PARTY_KINDS)[number];

export type PartyId = `${PartyKind}:${string}`;

export type Recipient =
	| `user:${string}`
	| `outside:${string}`
	| `agent:${string}`
	| `flow:${string}`;

export const userParty = (id: string): `user:${string}` => `user:${id}`;

export const agentParty = (id: string): `agent:${string}` => `agent:${id}`;

export const flowParty = (id: string): `flow:${string}` | `agent:${string}` => {
	const { first } = segmentOf(id);
	return partyKindOf(first) === "agent"
		? (first as `agent:${string}`)
		: `flow:${first}`;
};

export const agentAt = (id: string): `agent:${string}` | undefined => {
	const party = flowParty(id);
	return partyKindOf(party) === "agent" && !party.includes(FORK_SEPARATOR)
		? (party as `agent:${string}`)
		: undefined;
};

export const partyKindOf = (text: unknown): PartyKind | undefined => {
	if (typeof text !== "string") return undefined;
	const kind = PARTY_KINDS.find((each) => text.startsWith(`${each}:`));
	return kind !== undefined && text.length > kind.length + 1 ? kind : undefined;
};

export const partyIn = (value: unknown): PartyId | undefined =>
	partyKindOf(value) === undefined ? undefined : (value as PartyId);

export const userOf = (party: unknown): string | undefined =>
	partyKindOf(party) === "user" ? (party as string).slice(5) : undefined;

export const personIn = (
	party: string | undefined,
): `user:${string}` | undefined =>
	party !== undefined && userOf(party) !== undefined
		? (party as `user:${string}`)
		: undefined;

export const recipientOf = (
	text: string,
): Recipient | { readonly problem: string } => {
	const kind = partyKindOf(text);
	if (kind === undefined) {
		return {
			problem: `it is no party id: one of ${PARTY_KINDS.map((each) => `${each}:<name>`).join(", ")}`,
		};
	}
	const at = flowOf(text as PartyId);
	if (at !== undefined) {
		const problem =
			notFlowId(at) ??
			(segmentOf(at).n > 1 ? `it ends #${segmentOf(at).n}` : undefined);
		if (problem !== undefined) {
			return { problem: `${problem}, so no flow is at it` };
		}
		if (kind === "flow" && partyKindOf(at) !== undefined) {
			return {
				problem: `it names ${at}, a party's own id; next: send to ${at}`,
			};
		}
	}
	const held = unstorable(text);
	if (held !== undefined) {
		return { problem: `it holds ${held}, which the store cannot hold` };
	}
	const outside = outsideOf(text);
	if (outside !== undefined && "problem" in outside) {
		return { problem: outside.problem };
	}
	return text as Recipient;
};

export const outsideOf = (
	text: string,
):
	| { readonly name: string; readonly destination: string }
	| { readonly problem: string }
	| undefined => {
	if (!text.startsWith(OUTSIDE)) return undefined;
	const slash = text.indexOf("/");
	if (slash <= OUTSIDE.length || slash === text.length - 1) {
		return {
			problem:
				"it names no gateway and destination: outside:<Module>.<gateway>/<destination>",
		};
	}
	const flowId =
		notFlowId(text) ?? (segmentOf(text).n > 1 ? "it ends #<n>" : undefined);
	if (flowId !== undefined) {
		return { problem: `${flowId}, so no delivery can be at it` };
	}
	return {
		name: text.slice(OUTSIDE.length, slash),
		destination: text.slice(slash + 1),
	};
};

export const deliveryNameOf = (party: string): string | undefined => {
	const outside = outsideOf(party);
	return outside !== undefined && "name" in outside ? outside.name : undefined;
};

export const flowOf = (party: PartyId): string | undefined => {
	const kind = partyKindOf(party);
	return kind === "agent"
		? party
		: kind === "flow"
			? party.slice("flow:".length)
			: undefined;
};

export const inboxOfParty = (party: Recipient): string => {
	const at = flowOf(party);
	return at === undefined ? `${party}${INBOX_SUFFIX}` : inboxOf(at);
};

const DELIVERY_SUFFIX = "/delivery";

export const deliveryOf = (party: Recipient): string =>
	`${party}${DELIVERY_SUFFIX}`;

const inboxParty = (entity: string): Recipient | undefined => {
	const first = inboxed(entity);
	if (first === undefined) return undefined;
	const party = recipientOf(
		partyKindOf(first) === undefined ? `flow:${first}` : first,
	);
	return typeof party === "string" && inboxOfParty(party) === entity
		? party
		: undefined;
};

export const recipientIn = (entity: string): Recipient | undefined => {
	const first = inboxed(entity);
	if (first !== undefined) {
		return partyKindOf(first) === undefined ? undefined : inboxParty(entity);
	}
	if (!entity.endsWith(DELIVERY_SUFFIX)) return undefined;
	const party = recipientOf(entity.slice(0, -DELIVERY_SUFFIX.length));
	return typeof party === "string" ? party : undefined;
};

export const addressedTo = (
	message: Pick<Fact, "entityId" | "kind">,
): Recipient | undefined =>
	message.kind === "message_received"
		? inboxParty(message.entityId)
		: undefined;

export const isDeliverySignal = (name: string): boolean =>
	name === RETRY || isEndedSignal(name);

export const isSignalTo = (to: Recipient, name: string): boolean =>
	flowOf(to) !== undefined
		? name !== MESSAGE_WAIT
		: deliveryNameOf(to) !== undefined && isDeliverySignal(name);

export const isSignal = (
	message: Pick<Fact, "entityId" | "kind" | "payload">,
): boolean => {
	if (message.kind !== "message_received") return false;
	const to = addressedTo(message);
	const { name } = message.payload;
	return to === undefined || (typeof name === "string" && isSignalTo(to, name));
};

const ENDED = "ended:";

export const endedSignal = (id: string): string => `${ENDED}${id}`;

export const startedOfEnd = (name: string): string => name.slice(ENDED.length);

export const isEndedSignal = (name: string): boolean => name.startsWith(ENDED);
