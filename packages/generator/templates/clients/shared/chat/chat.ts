import type {
	AgentTypeEnding,
	FollowEvent,
	FollowState,
} from "@psytogen/runtime";
import {
	type Conversation,
	type ConversationWait,
	conversationOf,
} from "@psytogen/runtime/conversation";

export type ChatFrom = { page: string; entity?: string };

export const MESSAGE = "message";

export const REQUEST = "request";

export function withFrom(payload: unknown, from: ChatFrom): unknown {
	return typeof payload === "object" &&
		payload !== null &&
		!Array.isArray(payload)
		? { ...payload, from }
		: payload;
}

export type Answering = {
	signal: {
		mutate(input: {
			id: string;
			name: string;
			payload: unknown;
			key?: string;
		}): Promise<unknown>;
	};
	send?: {
		mutate(input: { id: string; payload: unknown }): Promise<unknown>;
	};
};

export function answered(
	flow: Answering,
	id: string,
	name: string,
	payload: unknown,
	key: string | undefined,
): Promise<unknown> {
	return name === MESSAGE && flow.send !== undefined
		? flow.send.mutate({ id, payload })
		: flow.signal.mutate({
				id,
				name,
				payload,
				...(key === undefined ? {} : { key }),
			});
}

export type Sent = { readonly flows: readonly string[]; readonly seq: number };

export function sentAt(events: readonly FollowEvent[]): Sent | undefined {
	if (conversationOf(events).answers === undefined) return undefined;
	const flows = [...new Set(events.map((event) => event.flow))];
	const last = flows.at(-1);
	const seqs = events.flatMap((event) =>
		"seq" in event && event.flow === last ? [event.seq] : [],
	);
	return { flows, seq: Math.max(0, ...seqs) };
}

function recordedAfter(
	sent: Sent | undefined,
	flow: string,
	seq: number,
): boolean {
	if (sent === undefined) return false;
	return sent.flows.includes(flow)
		? flow === sent.flows.at(-1) && seq > sent.seq
		: true;
}

export function movedTo(
	sent: Sent | undefined,
	event: FollowEvent,
): string | undefined {
	if (event.type !== "navigation") return undefined;
	if (!recordedAfter(sent, event.flow, event.seq)) return undefined;
	return /^\/(?![/\\])/.test(event.path) && !/[\t\n\r]/.test(event.path)
		? event.path
		: undefined;
}

export function waitsAfter(
	sent: Sent | undefined,
	event: FollowEvent,
): boolean {
	return (
		event.type === "state" &&
		event.state === "waiting" &&
		recordedAfter(sent, event.flow, event.seq)
	);
}

export function navigations(): {
	began(): void;
	sending(events: readonly FollowEvent[]): () => void;
	saw(event: FollowEvent): string | undefined;
} {
	let sent: Sent | undefined;
	return {
		began: () => {
			sent = undefined;
		},
		sending: (events) => {
			const before = sent;
			const mark = sentAt(events);
			if (mark === undefined) return () => {};
			sent = mark;
			return () => {
				if (sent === mark) sent = before;
			};
		},
		saw: (event) => {
			const to = movedTo(sent, event);
			if (to !== undefined || waitsAfter(sent, event)) sent = undefined;
			return to;
		},
	};
}

export function answering(view: ChatView): string | undefined {
	const name = view.answers;
	if (
		view.end !== undefined ||
		name === undefined ||
		name === MESSAGE ||
		name === REQUEST
	) {
		return undefined;
	}
	return view.wait?.kind === "timer" ? undefined : name;
}

export function keyFor(
	wait: ConversationWait | undefined,
	name: string,
): string | undefined {
	return wait !== undefined && wait.name === name ? wait.key : undefined;
}

export function startedAlready(
	events: readonly FollowEvent[],
	error: unknown,
): boolean {
	const held = error as { data?: { code?: unknown } | null } | null;
	return (
		held?.data?.code === "CONFLICT" &&
		events.some((event) => event.type === "started")
	);
}

export type ChatState = FollowState["state"];

export type ChatView = Omit<Conversation, "state"> & {
	state: ChatState | undefined;
	end: FollowState["end"];
	why: string | undefined;
};

export const ENDINGS: Readonly<Record<AgentTypeEnding, string>> = {
	end: "The conversation was ended.",
	budget: "The conversation has spent its budget, so it has ended.",
	unpriced: "The agent's model has no price, so it was not asked.",
	idle: "The conversation was left too long without a message.",
	length: "The conversation has reached its full length.",
	refused: "You may no longer use this, so it has ended.",
};

export const ERASED_FILE = "[a file that has been erased]";

export function erasedOn(what: string, erased: string): string {
	const day = new Date(erased.slice("erased ".length)).toLocaleDateString();
	return `${what} was erased on ${day}.`;
}

export function sizeOf(bytes: number): string {
	if (bytes < 1024) return `${bytes} bytes`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const NO_CONVERSATION =
	"No conversation of yours is at this address. Start one to talk to the agent.";

export const STOPPED = {
	failing: "This went wrong and will be tried again.",
	failed: "This stopped before it finished.",
	held: "This is held until an operator resumes it.",
	resumable: "This is held: send retry to resume it.",
};

function isEnding(word: string): word is AgentTypeEnding {
	return Object.hasOwn(ENDINGS, word);
}

function whyOf(event: FollowState | undefined): string | undefined {
	if (event === undefined) return undefined;
	const { state } = event;
	switch (state) {
		case "open":
		case "running":
		case "retrying":
		case "waiting":
		case "closed":
			return undefined;
		case "failing":
		case "failed":
			return STOPPED[state];
		case "held":
			return event.resume === undefined ? STOPPED.held : STOPPED.resumable;
		case "completed":
			return event.word !== undefined && isEnding(event.word)
				? ENDINGS[event.word]
				: undefined;
		case "ended":
			return ENDINGS.end;
		default:
			return state satisfies never;
	}
}

export function chatView(events: readonly FollowEvent[]): ChatView {
	const { state, ...shown } = conversationOf(events);
	return { ...shown, state: state?.state, end: state?.end, why: whyOf(state) };
}
