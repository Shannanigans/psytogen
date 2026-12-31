import type { FollowEvent, FollowState } from "./follow.js";

export type ConversationFile = {
	sha256: string;
	mediaType: string;
	size: number;
	erased: boolean;
};

export type ConversationLine = {
	key: string;
	flow: string;
	from: "person" | "agent" | "tool";
	text: string;
	done: boolean;
	erased?: string;
	files?: ConversationFile[];
};

export type ConversationStep = {
	flow: string;
	step: string;
	state: Extract<FollowEvent, { type: "step" }>["state"];
	erased?: string;
};

export type ConversationWait = {
	name: string;
	kind: NonNullable<FollowState["wait"]>["kind"];
	reason?: string;
	key?: string;
};

export type Conversation = {
	state: FollowState | undefined;
	lines: ConversationLine[];
	steps: ConversationStep[];
	wait: ConversationWait | undefined;
	answers: string | undefined;
};

export type LastSaid = {
	readonly from: "person" | "agent";
	readonly text: string;
	readonly erased?: string;
};

type Seqd = Exclude<FollowEvent, { type: "progress" }>;

const erasedOf = ({ erased }: { readonly erased?: string | undefined }) =>
	erased === undefined ? {} : { erased };

function flowView(
	flow: string,
	events: readonly Seqd[],
	pieces: ReadonlyMap<string, readonly string[]>,
): Conversation {
	const ordered = [...events].sort((a, b) => a.seq - b.seq);
	const lines: ConversationLine[] = [];
	const steps = new Map<string, ConversationStep>();
	const settled = new Set<string>();
	const erased = new Set(
		ordered.flatMap((event) => (event.type === "erased" ? event.files : [])),
	);
	let state: FollowState | undefined;
	for (const event of ordered) {
		if (event.type === "step") {
			steps.set(event.step, {
				flow,
				step: event.step,
				state: event.state,
				...erasedOf(event),
			});
			if (event.state !== "running") settled.add(event.step);
		} else if (event.type === "said") {
			settled.add(event.step);
			lines.push({
				key: `${flow} ${event.seq}`,
				flow,
				from: "agent",
				text: event.text,
				done: true,
			});
		} else if (event.type === "message") {
			lines.push({
				key: `${flow} ${event.seq}`,
				flow,
				from: "person",
				text: event.text,
				done: true,
				...erasedOf(event),
				...(event.files === undefined
					? {}
					: {
							files: event.files.map(({ sha256, mediaType, size }) => ({
								sha256,
								mediaType,
								size,
								erased: erased.has(sha256),
							})),
						}),
			});
		} else if (event.type === "tool") {
			lines.push({
				key: `${flow} ${event.seq} tool`,
				flow,
				from: "tool",
				text: event.name,
				done: event.done,
			});
		} else if (event.type === "state") {
			state = event;
		}
	}
	for (const [step, held] of pieces) {
		if (!settled.has(step)) {
			lines.push({
				key: `${flow} ${step} …`,
				flow,
				from: "agent",
				text: held.join(""),
				done: false,
			});
		}
	}
	const open = state?.wait;
	const wait: ConversationWait | undefined =
		open === undefined
			? undefined
			: {
					name: open.name,
					kind: open.kind,
					...(open.reason === undefined ? {} : { reason: open.reason }),
					...(open.kind === "guard" ? { key: `${flow}@${open.seq}` } : {}),
				};
	return {
		state,
		lines,
		steps: [...steps.values()],
		wait,
		answers: wait?.name ?? state?.resume?.name,
	};
}

export function conversationOf(events: readonly FollowEvent[]): Conversation {
	const flows = new Map<
		string,
		{ events: Map<string, Seqd>; pieces: Map<string, string[]> }
	>();
	for (const event of events) {
		let held = flows.get(event.flow);
		if (held === undefined) {
			held = { events: new Map(), pieces: new Map() };
			flows.set(event.flow, held);
		}
		if (event.type === "progress") {
			held.pieces.set(event.step, [
				...(held.pieces.get(event.step) ?? []),
				event.text,
			]);
		} else {
			held.events.set(`${event.type} ${event.seq}`, event);
		}
	}
	const views = [...flows].map(([flow, held]) =>
		flowView(flow, [...held.events.values()], held.pieces),
	);
	const last = views.at(-1);
	return {
		state: last?.state,
		lines: views.flatMap((view) => view.lines),
		steps: views.flatMap((view) => view.steps),
		wait: last?.wait,
		answers: last?.answers,
	};
}

export function lastSaidOf(
	events: readonly FollowEvent[],
): LastSaid | undefined {
	const line = conversationOf(events).lines.findLast(
		(each): each is ConversationLine & LastSaid =>
			each.from !== "tool" && each.done,
	);
	return line === undefined
		? undefined
		: { from: line.from, text: line.text, ...erasedOf(line) };
}
