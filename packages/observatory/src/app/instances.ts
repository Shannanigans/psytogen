import { KEY_SEPARATOR, RUN_SEPARATOR } from "@psytogen/flow/separators";
import { endOf, refusalIn } from "@psytogen/flow/states";
import { HOLE } from "@psytogen/mapper/text";
import type { FlowDiagram, FlowRow } from "../diagram.js";
import {
	ENDED_STATES,
	type EndedState,
	HOLD_REASONS,
	type HoldReason,
	RUNNING_STATES,
	type RunningState,
} from "../frame.js";
import type {
	CountedRead,
	DeliveryRead,
	DueCountsRead,
	EndedCountsRead,
	FactRead,
	FlowCountsRead,
	HeldCountsRead,
	InstanceRow,
	KeptRead,
	OpenCountsRead,
} from "../reads.js";
import {
	BIN_EDGES,
	BINS,
	LABELLED_FIRST,
	LABELLED_SPANS,
	RULER_MOST,
	rulerAt,
	spanOf,
} from "../ruler.js";
import type { BarCost } from "./instance.js";

export type HeldChoice = `held:${HoldReason}`;

export type Chosen = "every" | "over" | RunningState | HeldChoice;

type OpenState = keyof OpenCountsRead;

const OPEN: readonly OpenState[] = RUNNING_STATES.filter(
	(state): state is OpenState => !ENDED_STATES.some((end) => end === state),
);

const NONE: CountedRead = { count: 0, more: false };

export const STRIP: readonly Chosen[] = ["every", ...OPEN, "over"];

export const OVER_TURN: readonly Chosen[] = ["over", ...ENDED_STATES];

export const heldChoice = (reason: HoldReason): HeldChoice => `held:${reason}`;

export const HELD_TURN: readonly Chosen[] = [
	"held",
	...HOLD_REASONS.map(heldChoice),
];

export const heldOf = (chosen: Chosen): HoldReason | undefined =>
	HOLD_REASONS.find((reason) => heldChoice(reason) === chosen);

export const stripWord = (chosen: Chosen): string => {
	const reason = heldOf(chosen);
	return chosen === "every"
		? "not over"
		: reason === undefined
			? chosen
			: `held · ${reason}`;
};

export const stateOf = (chosen: Chosen): RunningState | undefined =>
	heldOf(chosen) === undefined
		? RUNNING_STATES.find((state) => state === chosen)
		: "held";

export const endedOf = (chosen: Chosen): EndedState | "every" | undefined =>
	chosen === "over" ? "every" : ENDED_STATES.find((end) => end === chosen);

export const pressedOf = (
	place: number,
	chosen: Chosen,
): Chosen | undefined => {
	const to = STRIP[place];
	const turn =
		to === "over" ? OVER_TURN : to === "held" ? HELD_TURN : undefined;
	if (turn === undefined) return to;
	const at = turn.indexOf(chosen);
	return at < 0 ? to : turn[(at + 1) % turn.length];
};

export const heldLineOf = (
	held: HeldCountsRead | undefined,
	chosen: Chosen,
):
	| {
			readonly reasons: readonly {
				readonly chosen: HeldChoice;
				readonly reason: HoldReason;
				readonly count: string;
			}[];
			readonly none: string | undefined;
	  }
	| undefined => {
	if (held === undefined) return undefined;
	return {
		reasons: HOLD_REASONS.filter(
			(reason) => anyCounted(held.reasons[reason]) || heldOf(chosen) === reason,
		).map((reason) => ({
			chosen: heldChoice(reason),
			reason,
			count: countWords(held.reasons[reason]),
		})),
		none: anyCounted(held.none) ? countWords(held.none) : undefined,
	};
};

export const whole = (n: number): string => n.toLocaleString("en");

export const creditsWords = (credits: number, more = false): string =>
	`${credits >= 1 ? credits.toFixed(2) : credits.toFixed(4)}${more ? "+" : ""}`;

export const costLines = (cost: BarCost): readonly [string, string] => [
	`${cost.model} · ${cost.credits === undefined ? "unpriced" : `${creditsWords(cost.credits)} cr`}`,
	`${whole(cost.input)} in${cost.cached > 0 ? ` (${whole(cost.cached)} cached)` : ""} · ${whole(cost.output)} out`,
];

export const spendWords = (
	spend: {
		readonly credits: number;
		readonly input: number;
		readonly output: number;
	},
	more: boolean,
): string =>
	`${creditsWords(spend.credits, more)} cr · ${whole(spend.input)}${more ? "+" : ""} in · ${whole(spend.output)}${more ? "+" : ""} out`;

export const countWords = ({ count, more }: CountedRead): string =>
	`${whole(count)}${more ? "+" : ""}`;

export const anyCounted = ({ count, more }: CountedRead): boolean =>
	count > 0 || more;

export const added = (counts: readonly CountedRead[]): CountedRead =>
	counts.reduce<CountedRead>(
		(sum, each) => ({
			count: sum.count + each.count,
			more: sum.more || each.more,
		}),
		{ count: 0, more: false },
	);

export const summed = (ended: EndedCountsRead): CountedRead =>
	added(ENDED_STATES.map((end) => ended[end]));

const openIn = (
	open: OpenCountsRead,
	states: readonly OpenState[],
): CountedRead => added(states.map((state) => open[state]));

export const openAdded = (open: OpenCountsRead): CountedRead =>
	openIn(open, OPEN);

export const stripOf = (
	open: OpenCountsRead | undefined,
	ended: EndedCountsRead | undefined,
	all: CountedRead | undefined,
): {
	readonly places: readonly {
		readonly chosen: Chosen;
		readonly count: string;
	}[];
	readonly ended: readonly {
		readonly chosen: EndedState;
		readonly count: string;
	}[];
} => {
	const words = (count: CountedRead | undefined) =>
		count === undefined ? "–" : countWords(count);
	return {
		places: STRIP.map((chosen) => ({
			chosen,
			count: words(
				chosen === "over"
					? all
					: open &&
							(chosen === "every"
								? openAdded(open)
								: openIn(
										open,
										OPEN.filter((state) => state === chosen),
									)),
			),
		})),
		ended: ENDED_STATES.map((chosen) => ({
			chosen,
			count: words(ended?.[chosen]),
		})),
	};
};

export const STATE_MARKS: Readonly<
	Record<RunningState, { readonly mark: string; readonly needs: boolean }>
> = {
	open: { mark: "○", needs: false },
	running: { mark: "▷", needs: false },
	retrying: { mark: "▷", needs: false },
	waiting: { mark: "◇", needs: false },
	failing: { mark: "▲", needs: true },
	held: { mark: "▲", needs: true },
	completed: { mark: "●", needs: false },
	failed: { mark: "▲", needs: true },
	ended: { mark: "○", needs: false },
	closed: { mark: "○", needs: false },
};

export const markOf = (state: string): string =>
	STATE_MARKS[state as RunningState]?.mark ?? "";

export const RAIL_MARKS: readonly {
	readonly mark: string;
	readonly states: readonly OpenState[];
}[] = [...new Set(OPEN.map(markOf))].map((mark) => ({
	mark,
	states: OPEN.filter((s) => markOf(s) === mark),
}));

export type RailFlow = {
	readonly flow: string | undefined;
	readonly open: CountedRead;
	readonly ended: CountedRead | undefined;
	readonly marks: readonly {
		readonly mark: string;
		readonly needs: boolean;
		readonly count: CountedRead;
	}[];
};

const railRow = (
	flow: string | undefined,
	open: OpenCountsRead,
	ended: CountedRead | undefined,
): RailFlow => {
	const marks = RAIL_MARKS.map(({ mark, states }) => ({
		mark,
		needs: states.some((s) => STATE_MARKS[s].needs),
		count: openIn(open, states),
	}));
	return {
		flow,
		open: openAdded(open),
		ended,
		marks: marks.filter(
			(m) => anyCounted(m.count) || m.mark !== markOf("open"),
		),
	};
};

export const railOf = (
	page: FlowCountsRead | undefined,
	ended: CountedRead | undefined,
): RailFlow[] =>
	page === undefined
		? []
		: [
				railRow(undefined, page.every.open, ended),
				...page.flows.map((f) => railRow(f.flow, f.open, f.ended)),
			];

const ZERO = Object.fromEntries(
	OPEN.map((state) => [state, NONE]),
) as OpenCountsRead;

export const flowCountsOf = (
	page: FlowCountsRead,
	flow: string,
): Omit<FlowCountsRead["flows"][number], "flow"> | undefined =>
	page.flows.find((f) => f.flow === flow) ??
	(page.next === null ? { open: ZERO, ended: NONE } : undefined);

export const openCountsOf = (
	page: FlowCountsRead,
	flow: string,
): OpenCountsRead | undefined => flowCountsOf(page, flow)?.open;

export const openOf = (
	page: FlowCountsRead,
	flow: string,
): CountedRead | undefined => {
	const own = openCountsOf(page, flow);
	return own === undefined ? undefined : openAdded(own);
};

export const openOfFlows = (
	page: FlowCountsRead,
	flows: readonly string[],
): CountedRead =>
	added(flows.map((flow) => openOf(page, flow) ?? { count: 0, more: true }));

export const FLOW_SIDE: readonly {
	readonly states: readonly OpenState[];
	readonly always: boolean;
}[] = [
	{ states: ["open"], always: false },
	{ states: ["running"], always: true },
	{ states: ["retrying"], always: false },
	{ states: ["waiting"], always: true },
	{ states: ["failing", "held"], always: true },
];

export const flowSideOf = (
	open: OpenCountsRead,
): readonly {
	readonly words: string;
	readonly counts: string;
	readonly needs: boolean;
}[] =>
	FLOW_SIDE.flatMap(({ states, always }) => {
		const each = states.map((state) => open[state]);
		if (!always && !each.some(anyCounted)) return [];
		return [
			{
				words: states.join(" · "),
				counts: each.map(countWords).join(" · "),
				needs: states.some(
					(state, i) => STATE_MARKS[state].needs && anyCounted(each[i] ?? NONE),
				),
			},
		];
	});

const named = (fact: KeptRead | undefined, key: string): string | undefined => {
	const value = fact?.payload[key];
	return typeof value === "string" || typeof value === "number"
		? String(value)
		: undefined;
};

type Standing = Pick<InstanceRow, "life" | "stepAt" | "holdReason">;

export const standingOf = ({ life, stepAt }: Standing): string =>
	[
		stepAt,
		life.wait === undefined
			? undefined
			: `wait ${named(life.wait, "name") ?? ""}`.trim(),
		life.attempt === undefined
			? undefined
			: `attempt ${named(life.attempt, "attempt") ?? ""}`.trim(),
		life.failures === 0
			? undefined
			: `${life.failures} failed run${life.failures === 1 ? "" : "s"}`,
	]
		.filter((part) => part !== undefined)
		.join(" · ");

export type Place = { readonly name: string; readonly wait: boolean };

export const rowPlace = ({
	stepAt,
	life,
}: Pick<InstanceRow, "stepAt" | "life">): Place | undefined => {
	if (stepAt !== undefined) return { name: stepAt, wait: false };
	const wait = named(life.wait, "name");
	return wait === undefined ? undefined : { name: wait, wait: true };
};

export const factPlace = ({
	kind,
	payload,
}: Pick<FactRead, "kind" | "payload">): Place | undefined => {
	const wait = kind === "wait_started" || kind === "wait_ended";
	if (!wait && !kind.startsWith("step_")) return undefined;
	const name = payload[wait ? "name" : "step"];
	return typeof name === "string" ? { name, wait } : undefined;
};

const isStep = (n: FlowDiagram["nodes"][number]): boolean =>
	n.kind !== "wait" && n.step !== undefined;

const literal = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ASKED = `(${literal(KEY_SEPARATOR)}\\d+)?(${literal(RUN_SEPARATOR)}.+)?`;

export const isStepOf = (label: string, name: string, ask: boolean): boolean =>
	new RegExp(
		`^${label.split(HOLE).map(literal).join(".*")}${ask ? ASKED : ""}$`,
		"s",
	).test(name);

export const trackOf = (
	chain: FlowRow["chain"],
	row: Pick<InstanceRow, "stepAt" | "life">,
): readonly { readonly name: string; readonly at: boolean }[] => {
	const place = rowPlace(row)?.name;
	return chain.map(({ name, ask }) => ({
		name,
		at: place !== undefined && isStepOf(name, place, ask),
	}));
};

const stepOf = (n: FlowDiagram["nodes"][number], name: string): boolean =>
	isStep(n) && isStepOf(n.label, name, n.kind === "ask");

export const nodesAt = (
	diagram: FlowDiagram,
	place: Place | undefined,
): ReadonlySet<string> =>
	new Set(
		place === undefined
			? []
			: diagram.nodes
					.filter((n) =>
						place.wait
							? n.kind === "wait" && n.label === `wait ${place.name}`
							: stepOf(n, place.name),
					)
					.map((n) => n.id),
	);

export const hereIn = (
	diagram: FlowDiagram,
	row: Pick<InstanceRow, "stepAt" | "life">,
): ReadonlySet<string> => nodesAt(diagram, rowPlace(row));

export type Reached = {
	readonly done: ReadonlySet<string>;
	readonly unreached: ReadonlySet<string>;
};

export const reachedIn = (
	diagram: FlowDiagram,
	steps: { readonly steps: readonly string[]; readonly more: boolean },
	here: ReadonlySet<string>,
): Reached => {
	const nodes = diagram.nodes.filter(
		(n) =>
			(n.kind === "step" || n.kind === "ask") && isStep(n) && !here.has(n.id),
	);
	const ran = (n: FlowDiagram["nodes"][number]) =>
		steps.steps.some((name) => stepOf(n, name));
	return {
		done: new Set(nodes.filter(ran).map((n) => n.id)),
		unreached: new Set(
			steps.more ? [] : nodes.filter((n) => !ran(n)).map((n) => n.id),
		),
	};
};

export type PlaceOn =
	| { readonly drawn: "here"; readonly nodes: ReadonlySet<string> }
	| { readonly drawn: "ended" }
	| { readonly drawn: "off"; readonly place: Place | undefined };

export const placeOn = (
	diagram: FlowDiagram | undefined,
	row: Pick<InstanceRow, "stepAt" | "life">,
): PlaceOn => {
	if (row.life.end !== undefined) return { drawn: "ended" };
	const nodes = diagram === undefined ? undefined : hereIn(diagram, row);
	return nodes === undefined || nodes.size === 0
		? { drawn: "off", place: rowPlace(row) }
		: { drawn: "here", nodes };
};

export const stateWords = ({
	state,
	holdReason,
}: Pick<InstanceRow, "state" | "holdReason">): string =>
	[state, holdReason].filter((part) => part !== undefined).join(" · ");

export const atOf = (row: Standing): string =>
	[row.holdReason, standingOf(row)]
		.filter((part) => part !== undefined && part !== "")
		.join(" · ");

const two = (n: number): string => String(n).padStart(2, "0");

export const span = (ms: number): string => {
	const s = Math.floor(Math.max(0, ms) / 1000);
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	if (m < 60) return `${m}m ${two(s % 60)}s`;
	const h = Math.floor(m / 60);
	if (h < 24) return `${h}h ${two(m % 60)}m`;
	return `${Math.floor(h / 24)}d ${two(h % 24)}h`;
};

export const dueIn = (due: string | undefined, now: number): string => {
	if (due === undefined) return "–";
	const at = Date.parse(due) - now;
	return at <= 0 ? "now" : span(at);
};

export const clockOf = (at: string, ms = false): string => {
	const d = new Date(at);
	return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${ms ? `.${String(d.getMilliseconds()).padStart(3, "0")}` : ""}`;
};

export const deliveryWords = (delivery: DeliveryRead): string =>
	delivery.instance === null
		? "no delivery started"
		: delivery.next === null
			? `delivery ${delivery.instance}: nothing left to deliver`
			: `delivery ${delivery.next.state} at #${delivery.next.seq}`;

const textOf = (
	payload: KeptRead["payload"],
	key: string,
): string | undefined => {
	const value = payload[key];
	if (typeof value === "number") return String(value);
	if (typeof value !== "string" || value === "") return undefined;
	return value.split("\n", 1)[0];
};

const counted = (n: number, word: string): string =>
	`${whole(n)} ${word}${n === 1 ? "" : "s"}`;

const ITEMS_NAMED = 4;

const valueWords = (value: unknown): string | undefined => {
	if (value === undefined || value === null) return undefined;
	if (typeof value === "string") return value.split("\n", 1)[0];
	if (typeof value !== "object") return String(value);
	if (Array.isArray(value)) return counted(value.length, "item");
	const keys = Object.keys(value);
	if (keys.length === 0) return undefined;
	return `${keys.slice(0, ITEMS_NAMED).join(", ")}${keys.length > ITEMS_NAMED ? ", …" : ""}`;
};

const record = (value: unknown): KeptRead["payload"] | undefined =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as KeptRead["payload"])
		: undefined;

const joined = (
	...parts: readonly (string | undefined)[]
): string | undefined => {
	const kept = parts.filter((part) => part !== undefined && part !== "");
	return kept.length === 0 ? undefined : kept.join(" · ");
};

const when = (until: number, now: number | undefined): string =>
	now !== undefined && until > now
		? `in ${span(until - now)}`
		: `at ${clockOf(new Date(until).toISOString())}`;

const costWords = (
	cost: KeptRead["payload"] | undefined,
): string | undefined => {
	if (cost === undefined) return undefined;
	const input = cost.input;
	const output = cost.output;
	return joined(
		typeof input === "number" && typeof output === "number"
			? `${textOf(cost, "model") ?? ""} ${whole(input)} in / ${whole(output)} out`.trim()
			: undefined,
		typeof cost.credits === "number"
			? `${creditsWords(cost.credits)} cr`
			: undefined,
	);
};

const waitWords = (
	payload: KeptRead["payload"],
	now: number | undefined,
): string | undefined => {
	const kind = textOf(payload, "kind") ?? "timer";
	const until = payload.until;
	const or = Array.isArray(payload.or)
		? payload.or.filter((each) => typeof each === "string")
		: [];
	if (kind === "guard") return textOf(payload, "reason");
	return joined(
		or.length === 0 ? undefined : `or ${or.join(", ")}`,
		typeof until === "number" && until > 0
			? `${kind === "timer" ? "timer ends" : "deadline"} ${when(until, now)}`
			: undefined,
		textOf(payload, "from") === undefined
			? undefined
			: `from ${textOf(payload, "from")}`,
	);
};

type Told = Pick<FactRead, "kind" | "payload" | "erased">;

const FACT_WORDS: Readonly<
	Record<
		string,
		(
			payload: KeptRead["payload"],
			now: number | undefined,
		) => string | undefined
	>
> = {
	flow_started: (p) =>
		joined(
			textOf(p, "version") === undefined
				? undefined
				: `v${textOf(p, "version")}`,
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
			textOf(p, "from") === undefined ? undefined : `from ${textOf(p, "from")}`,
			textOf(p, "parent") === undefined
				? undefined
				: `child of ${textOf(p, "parent")}`,
		),
	step_completed: (p) => {
		const refusal = refusalIn(p);
		return joined(
			refusal === undefined ? undefined : `refused: ${refusal.reason}`,
			costWords(record(p.cost)),
		);
	},
	answer_misfit: (p) => costWords(record(p.cost)),
	answer_lost: (p) => costWords(record(p.cost)),
	model_called: (p) =>
		joined(
			textOf(p, "service"),
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
			costWords(record(p.cost)),
		),
	cost_corrected: (p) =>
		joined(
			`call #${textOf(p, "of") ?? "?"}${textOf(p, "from") === undefined ? "" : ` of ${textOf(p, "from")}`}`,
			typeof p.credits === "number"
				? `${creditsWords(p.credits)} cr`
				: undefined,
			p.byHand === true ? "by hand" : undefined,
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
			textOf(p, "reason"),
		),
	step_attempted: (p) =>
		joined(
			textOf(p, "attempt") === undefined
				? undefined
				: `attempt ${textOf(p, "attempt")}`,
			textOf(p, "error"),
		),
	step_failed: (p) =>
		joined(
			typeof p.attempts === "number"
				? `used its ${counted(p.attempts, "attempt")}`
				: undefined,
			textOf(p, "error"),
		),
	step_conflicted: (p) =>
		textOf(p, "entityId") === undefined
			? undefined
			: `${textOf(p, "entityId")} at #${textOf(p, "seq") ?? "?"}`,
	run_failed: (p) => textOf(p, "error"),
	flow_held: (p) => joined(textOf(p, "reason"), textOf(p, "error")),
	flow_resumed: (p) =>
		joined(
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
			textOf(p, "signal") === undefined
				? undefined
				: `its retry #${textOf(p, "signal")}`,
		),
	wait_started: waitWords,
	wait_ended: (p) =>
		p.timedOut === true
			? "timed out"
			: textOf(p, "signal") === undefined
				? undefined
				: [
						`took #${textOf(p, "signal")}`,
						textOf(p, "took"),
						textOf(p, "from") === undefined
							? undefined
							: `from ${textOf(p, "from")}`,
					]
						.filter((part) => part !== undefined)
						.join(" "),
	guard_refused: (p) =>
		joined(textOf(p, "reason"), p.timedOut === true ? "timed out" : undefined),
	flow_completed: (p) =>
		valueWords(p.result) === undefined
			? undefined
			: `result ${valueWords(p.result)}`,
	flow_failed: (p) => textOf(p, "error"),
	flow_closed: (p) =>
		joined(
			textOf(p, "to") === undefined
				? undefined
				: `continues as ${textOf(p, "to")}`,
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
			textOf(p, "reason"),
		),
	message_received: (p) =>
		joined(
			[
				textOf(p, "name"),
				textOf(p, "from") === undefined
					? undefined
					: `from ${textOf(p, "from")}`,
			]
				.filter((part) => part !== undefined)
				.join(" "),
			textOf(p, "key") === undefined ? undefined : `key ${textOf(p, "key")}`,
		),
	person_erased: (p) => `of ${textOf(p, "person")}, by ${textOf(p, "by")}`,
	thread_held: (p) =>
		textOf(p, "flow") === undefined
			? undefined
			: `held by ${textOf(p, "flow")}`,
	service_ran: (p) =>
		joined(
			textOf(p, "service"),
			textOf(p, "by") === undefined ? undefined : `by ${textOf(p, "by")}`,
		),
	rewound: (p) =>
		textOf(p, "to") === undefined ? undefined : `to #${textOf(p, "to")}`,
};

const KIND_WORDS: Readonly<Record<string, string>> = {
	flow_started: "started",
	flow_completed: "completed",
	flow_failed: "failed",
	flow_held: "held",
	flow_resumed: "resumed",
	flow_closed: "closed into next segment",
	step_started: "step started",
	step_attempted: "attempt failed",
	answer_misfit: "answer misfit",
	answer_lost: "answer lost",
	model_called: "model called",
	cost_corrected: "cost corrected",
	step_completed: "step completed",
	step_failed: "step failed",
	step_conflicted: "step conflicted",
	run_failed: "run failed",
	wait_started: "waiting",
	wait_ended: "wait over",
	guard_refused: "guard refused",
	message_received: "message",
	person_erased: "text erased",
	thread_held: "thread held",
	service_ran: "service ran",
	rewound: "rewound",
	request_opened: "request opened",
	request_notified: "request notified",
	request_granted: "request granted",
	request_declined: "request declined",
	request_withdrawn: "request withdrawn",
	request_ran: "request ran",
};

export const WORDED_KINDS: readonly string[] = Object.keys(KIND_WORDS);

export const kindWords = (fact: Pick<KeptRead, "kind" | "payload">): string =>
	endOf(fact) === "ended"
		? "ended"
		: Object.hasOwn(KIND_WORDS, fact.kind)
			? (KIND_WORDS[fact.kind] ?? fact.kind)
			: fact.kind;

const WAITED: ReadonlySet<string> = new Set([
	"wait_started",
	"wait_ended",
	"guard_refused",
]);

export const factStep = (
	fact: Pick<KeptRead, "kind" | "payload">,
): string | undefined =>
	WAITED.has(fact.kind)
		? textOf(fact.payload, "name") === undefined
			? undefined
			: `wait ${textOf(fact.payload, "name")}`
		: textOf(fact.payload, "step");

export const factSays = (fact: Told, now?: number): string | undefined =>
	joined(factStep(fact), factWords(fact, now));

export const factWords = (fact: Told, now?: number): string | undefined =>
	joined(
		Object.hasOwn(FACT_WORDS, fact.kind)
			? FACT_WORDS[fact.kind]?.(fact.payload, now)
			: undefined,
		fact.erased?.words,
	);

export const idEnds = (
	id: string,
): { readonly head: string; readonly tail: string } => {
	const at = id.lastIndexOf(":") + 1;
	return { head: id.slice(0, at), tail: id.slice(at) };
};

export const isMessage = ({ kind }: Pick<FactRead, "kind">): boolean =>
	kind === "message_received";

export const messageWords = (message: FactRead): string =>
	[
		!isMessage(message)
			? kindWords(message)
			: typeof message.payload.name === "string"
				? message.payload.name
				: "",
		`#${message.seq}`,
	]
		.filter((part) => part !== "")
		.join(" ");

export const dueWord = (
	row: Pick<InstanceRow, "state" | "life" | "due">,
): string => {
	if (row.state === "failing" || row.state === "retrying") return "retry";
	if (row.state !== "waiting") return "run";
	const wait = row.life.wait?.payload;
	if (wait?.kind === "timer") return "timer";
	return typeof wait?.until === "number" &&
		row.due !== undefined &&
		Date.parse(row.due) >= wait.until
		? "deadline"
		: "woken";
};

export type DueMark = {
	readonly row: InstanceRow;
	readonly at: number;
	readonly left: number;
};

export type DueBar = CountedRead & {
	readonly from: number;
	readonly to: number;
};

export type DueLine = {
	readonly marks: readonly DueMark[];
	readonly bars: readonly DueBar[];
	readonly due?: CountedRead;
	readonly more?: CountedRead;
	readonly later?: CountedRead;
};

export const LABELLED_WORDS = `labelled: the next ${LABELLED_FIRST}, then the first in each span`;

export function dueLineOf(
	rows: readonly InstanceRow[],
	counts: DueCountsRead | undefined,
	now: number,
): DueLine {
	const firsts = (counts?.firsts ?? []).filter(
		(first) => !rows.some((row) => row.id === first.id),
	);
	const cut = counts === undefined ? now : Date.parse(counts.at);
	const ahead = [...rows, ...firsts]
		.flatMap((row) => {
			const due = row.due === undefined ? Number.NaN : Date.parse(row.due);
			const left = due - now;
			return left > 0 && spanOf(left) < BINS
				? [{ row, left, read: due - cut }]
				: [];
		})
		.sort((a, b) => a.left - b.left);
	const picked = ahead.slice(0, LABELLED_FIRST);
	for (const [from, to] of LABELLED_SPANS) {
		const first = ahead.find(
			(d) => d.read >= from && d.read < to && !picked.includes(d),
		);
		if (first !== undefined) picked.push(first);
	}
	const marks = picked.map(({ row, left }) => ({
		row,
		at: rulerAt(left),
		left,
	}));
	if (counts === undefined) return { marks, bars: [] };
	const since = now - Date.parse(counts.at);
	const placed: CountedRead[][] = BIN_EDGES.slice(1).map(() => []);
	const due = [counts.overdue];
	placed[0]?.push(counts.overdue);
	counts.bins.forEach((count, i) => {
		const span = spanOf(
			((BIN_EDGES[i] ?? 0) + (BIN_EDGES[i + 1] ?? RULER_MOST)) / 2 - since,
		);
		if (span < 0) due.push(count);
		placed[Math.min(BINS - 1, Math.max(0, span))]?.push(count);
	});
	const ruled = added([counts.overdue, ...counts.bins]);
	const dueNow = added(due);
	return {
		marks,
		bars: placed.flatMap((each, i) => {
			const bar = added(each);
			return !anyCounted(bar)
				? []
				: [
						{
							...bar,
							from: rulerAt(BIN_EDGES[i] ?? 0),
							to: rulerAt(BIN_EDGES[i + 1] ?? RULER_MOST),
						},
					];
		}),
		due: dueNow,
		more: {
			count: Math.max(0, ruled.count - dueNow.count - picked.length),
			more: ruled.more,
		},
		later: counts.later,
	};
}

export const dueCountWords = (line: DueLine): string =>
	[
		...(line.due !== undefined && anyCounted(line.due)
			? [`${countWords(line.due)} due now`]
			: []),
		`${countWords(line.more ?? NONE)} more within 24h`,
		`${countWords(line.later ?? NONE)} later`,
	].join(" · ");
