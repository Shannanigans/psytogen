import { Schema } from "effect";
import type { WaitPayload } from "./door.js";
import type { Waits } from "./flow.js";
import {
	agentAt,
	deliveryNameOf,
	inboxed,
	isEndedSignal,
	segmentOf,
	startedOfEnd,
	userOf,
} from "./id.js";
import { type People, personIdOf, personOf, UNNAMED } from "./people.js";
import {
	type Asked,
	ownedMarks,
	statedOf,
	type Takes as TakesMarked,
} from "./personal.js";
import type { RequestOpened } from "./request.js";
import type { Snapshot } from "./snapshot.js";
import type { Fact, NewFact } from "./store.js";

export interface MarkedFlow {
	readonly name: string;
	readonly input: WaitPayload;
	readonly waits: Waits;
}

export interface Started {
	readonly flow: string;
	readonly by: string | null;
}

export interface Place {
	readonly flow: MarkedFlow | undefined;
	readonly by: string | undefined;
	readonly for?: string | undefined;
	readonly startedBy: (child: string) => string | undefined;
	readonly party?: string | undefined;
	readonly shared?: boolean;
	readonly turn?: string | undefined;
	readonly carried?: ReadonlyArray<string> | undefined;
	readonly unsaid?: boolean;
	readonly erasing?: number;
	readonly person?: string;
}

export type Withheld =
	| "nobodys"
	| "memory"
	| "several"
	| "unnamed"
	| "unstated"
	| "anothers"
	| "turn";

export interface TextAsked extends Asked {
	readonly fact?: NewFact;
	readonly passedAt?: number;
	readonly withheld?: Withheld | undefined;
}

export type Takes = (person: string | undefined, asked: TextAsked) => boolean;

interface Text {
	readonly field: string;
	readonly emptied: (fact: NewFact, at: Place, takes: Takes) => unknown;
}

interface Whose {
	readonly owners: ReadonlyArray<unknown>;
	readonly beside?: ReadonlyArray<unknown>;
	readonly writer?: unknown;
	readonly withheld?: Withheld | undefined;
}

const personIn = (owner: unknown): string | undefined =>
	typeof owner === "string" ? personOf(owner) : undefined;

const peopleOf = (owners: ReadonlyArray<unknown>): ReadonlyArray<unknown> =>
	owners.filter((owner) => personIn(owner) !== undefined);

const takenOf = (
	{ owners, beside = [], writer, withheld }: Whose,
	asked: TextAsked,
	takes: Takes,
): boolean => {
	const each = new Map(owners.map((owner) => [personIn(owner), owner]));
	const alone =
		new Set(peopleOf([...owners, ...beside, writer]).map(personIn)).size < 2;
	const wrote = personIn(writer);
	return [...each]
		.map(([person, owner]) => {
			const why =
				withheld ??
				(alone || person === wrote
					? undefined
					: wrote === undefined
						? "several"
						: "anothers");
			return takes(
				owner as string | undefined,
				why === undefined ? asked : { ...asked, withheld: why },
			);
		})
		.includes(true);
};

const ofAny = <A>(
	whose: Whose,
	value: unknown,
	empty: A,
	takes: Takes,
	text = value,
): unknown =>
	value !== empty &&
	takenOf(
		{ ...whose, owners: peopleOf(whose.owners) },
		{ at: "", value: text },
		takes,
	)
		? empty
		: value;

const standing = ({ by, shared }: Place, ...said: Array<unknown>): Whose => ({
	owners: [...said, by],
	withheld: shared && peopleOf(said).length === 0 ? "turn" : undefined,
});

const refusalEmptied = (
	refusal: object,
	whose: Whose,
	takes: Takes,
): unknown => {
	const { reason, next } = refusal as Record<string, unknown>;
	return reason === "" && next === ""
		? refusal
		: ofAny(whose, refusal, { ...refusal, reason: "", next: "" }, takes, {
				reason,
				next,
			});
};

const namedIn = (value: unknown, person: string): boolean =>
	typeof value === "object" && value !== null
		? Object.values(value).some((each) => namedIn(each, person))
		: typeof value === "string" && personIdOf(value) === person;

const markedEmptied = (
	schema: WaitPayload | undefined,
	value: unknown,
	whose: Whose,
	{ person }: Place,
	takes: Takes,
	reads = schema,
): unknown => {
	const stated = statedOf(reads, value);
	const { emptied } = ownedMarks(schema);
	const marked: TakesMarked = (owner, asked) =>
		owner === undefined
			? takenOf(whose, asked, takes)
			: takes(owner, { withheld: whose.withheld, ...asked });
	if (stated === value) return emptied(value, undefined, marked);
	const named = person !== undefined && namedIn(value, person) ? [person] : [];
	const kept = ofAny(
		{ owners: [...whose.owners, ...named], withheld: "unstated" },
		value,
		stated,
		takes,
	);
	return stated === null ? kept : emptied(kept, undefined, marked);
};

const words = (field: string): Text => ({
	field,
	emptied: (fact, at, takes) =>
		ofAny({ ...standing(at), writer: fact.by }, fact[field], "", takes),
});

const endEmptied = (
	name: string,
	payload: unknown,
	at: Place,
	takes: Takes,
): unknown => {
	const end = payload as { readonly result?: unknown; readonly error?: string };
	const starter = at.startedBy(startedOfEnd(name));
	const whose = starter === undefined ? standing(at) : { owners: [starter] };
	const field = Object.hasOwn(end, "error") ? "error" : "result";
	const value = ofAny(whose, end[field], field === "error" ? "" : null, takes);
	return value === end[field] ? payload : { ...end, [field]: value };
};

const holdsNothing = (value: unknown): boolean =>
	value === null ||
	value === undefined ||
	value === "" ||
	(typeof value === "object" && Object.keys(value).length === 0);

const payload: Text = {
	field: "payload",
	emptied: ({ name, took, payload, from }, at, takes) => {
		if (holdsNothing(payload)) return payload;
		if (at.party !== undefined) {
			return ofAny(
				{ owners: [from, at.party], writer: from },
				payload,
				null,
				takes,
			);
		}
		const sent = String(took ?? name);
		if (isEndedSignal(sent)) return endEmptied(sent, payload, at, takes);
		return markedEmptied(
			at.flow?.waits[sent]?.payload,
			payload,
			{ owners: [typeof from === "string" ? from : undefined] },
			at,
			takes,
		);
	},
};

const snapshotEmptied = (
	snapshot: Snapshot,
	at: Place,
	takes: Takes,
): Snapshot => {
	let turn: string | undefined;
	const passed = snapshot.passed.map((each) => {
		turn = turnAfter(turn, each.payload);
		const payload = engineEmptied(each.payload, { ...at, turn }, (who, asked) =>
			takes(who, { ...asked, passedAt: each.at }),
		);
		return payload === each.payload
			? each
			: {
					...each,
					payload,
					...(at.erasing === undefined ? {} : { erased: at.erasing }),
				};
	});
	return passed.every((each, i) => each === snapshot.passed[i])
		? snapshot
		: { ...snapshot, passed };
};

export const startWhose = ({
	whose,
}: Readonly<Record<string, unknown>>): ReadonlyArray<string> | undefined =>
	Array.isArray(whose) ? whose : undefined;

export const carriesMemory = (fact: NewFact, flow: MarkedFlow): boolean =>
	startWhose(fact)?.length === 0 &&
	JSON.stringify(
		ownedMarks(flow.input).emptied(fact.input, undefined, () => true),
	) !== JSON.stringify(fact.input);

export const turnAfter = (
	turn: string | undefined,
	fact: NewFact,
): string | undefined => {
	if (fact.type === "flow_started") {
		return carriedIn(fact).reduce(turnAfter, undefined);
	}
	if (fact.type === "step_completed") {
		return typeof fact.whose === "string" ? fact.whose : turn;
	}
	if (
		fact.type !== "wait_ended" ||
		fact.timedOut === true ||
		isEndedSignal(String(fact.took ?? fact.name))
	) {
		return turn;
	}
	return typeof fact.from === "string" ? fact.from : undefined;
};

const reasonGiven: Text = {
	field: "reason",
	emptied: ({ reason, by }, at, takes) =>
		ofAny({ owners: [by, at.for], writer: by }, reason, "", takes),
};

/** Every field of the engine's facts that can hold a person's text: one not here is never erased. */
export const ENGINE_TEXT: Readonly<
	Record<string, ReadonlyArray<Text> | string>
> = {
	flow_started: [
		{
			field: "input",
			emptied: ({ input }, at, takes) => {
				const { flow } = at;
				if (flow === undefined) return input;
				const owners = at.carried ?? [at.by];
				if (owners.length === 0) return input;
				return markedEmptied(
					flow.input,
					input,
					{ owners, withheld: at.unsaid ? "memory" : undefined },
					at,
					takes,
					Schema.toType(flow.input),
				);
			},
		},
		{
			field: "snapshot",
			emptied: ({ snapshot }, at, takes) =>
				snapshotEmptied(snapshot as Snapshot, at, takes),
		},
	],
	message_received: [payload],
	model_called: "a service's name, a party's id and a cost",
	wait_ended: [payload],
	step_completed: [
		{
			field: "result",
			emptied: ({ result, whose }, at, takes) => {
				const type = (result as { readonly type?: unknown } | null)?.type;
				if (type === "ask_refused") return result;
				if (type === "tool_unavailable") {
					return refusalEmptied(result as object, standing(at, whose), takes);
				}
				const nobodys = (whose ?? null) === null;
				return nobodys && (!at.shared || type === undefined)
					? result
					: ofAny(
							nobodys
								? { owners: [at.person], withheld: "nobodys" }
								: { owners: [whose].flat() },
							result,
							null,
							takes,
						);
			},
		},
		{
			field: "instructions",
			emptied: ({ instructions, whose }, at, takes) =>
				instructions === null
					? null
					: ofAny(
							at.shared
								? {
										owners: at.carried ?? [],
										beside: [whose, at.by].flat(),
										withheld: at.unsaid ? "memory" : undefined,
									}
								: { owners: [whose, at.by].flat() },
							instructions,
							"",
							takes,
						),
		},
		{
			field: "refused",
			emptied: ({ refused }, at, takes) =>
				refusalEmptied(refused as object, standing(at), takes),
		},
	],
	flow_completed: [
		{
			field: "result",
			emptied: ({ result }, at, takes) =>
				ofAny(standing(at), result, null, takes),
		},
	],
	flow_failed: [words("error"), words("reason")],
	flow_held: [words("error")],
	run_failed: [words("error")],
	step_attempted: [words("error")],
	step_failed: [
		words("error"),
		{
			field: "failure",
			emptied: (fact, at, takes) =>
				ofAny({ ...standing(at), writer: fact.by }, fact.failure, null, takes),
		},
	],
	guard_refused: [words("reason")],
	answer_lost: "a step's name and a cost",
	answer_misfit: "a step's name and a cost",
	cost_corrected: [words("reason")],
	delivered: "a seq",
	fed: "a feed's place",
	flow_closed: "the next segment's id, or a migration's own words",
	flow_resumed: "a party's id and a seq",
	person_erased: "two ids",
	request_opened: [
		{
			field: "opened",
			emptied: ({ opened }, _at, takes) => {
				const { call, why, ...rest } = opened as RequestOpened;
				return (call.input ?? null) === null && why === ""
					? opened
					: ofAny(
							{ owners: [rest.for] },
							opened,
							{ ...rest, call: { ...call, input: null }, why: "" },
							takes,
							{ input: call.input, why },
						);
			},
		},
	],
	request_declined: [reasonGiven],
	request_withdrawn: [reasonGiven],
	service_ran: [
		{
			field: "result",
			emptied: ({ result, by, for: concerned }, _at, takes) =>
				ofAny({ owners: [by, concerned] }, result, null, takes),
		},
	],
	request_granted: "a party's id and a role",
	request_notified: "ids",
	request_ran: "ids and a role",
	rewound: "a seq",
	step_conflicted: "ids and a seq",
	step_started: "a step's name",
	wait_started: "names, ids and times",
};

const fieldsOf = (kind: string): ReadonlyArray<Text> => {
	const text = Object.hasOwn(ENGINE_TEXT, kind) ? ENGINE_TEXT[kind] : undefined;
	return typeof text === "object" ? text : [];
};

export const engineEmptied = (
	fact: NewFact,
	place: Place,
	takes: Takes,
): NewFact => {
	const at =
		place.shared && fact.type !== "flow_started"
			? { ...place, by: place.turn }
			: place;
	let made = fact;
	for (const { field, emptied } of fieldsOf(fact.type)) {
		if (!Object.hasOwn(fact, field)) continue;
		const value = emptied(fact, at, (owner, asked) =>
			takes(
				owner,
				asked.fact === undefined
					? { ...asked, fact, at: [field, asked.at].filter(Boolean).join(".") }
					: asked,
			),
		);
		if (JSON.stringify(value) !== JSON.stringify(fact[field])) {
			made = { ...made, [field]: value };
		}
	}
	return made;
};

const carriedIn = (fact: NewFact): ReadonlyArray<NewFact> =>
	fact.type === "flow_started"
		? ((fact.snapshot as Snapshot | undefined)?.passed ?? []).map(
				({ payload }) => payload,
			)
		: [];

export const OWNED_KINDS = [
	"request_declined",
	"request_opened",
	"request_withdrawn",
	"service_ran",
];

/** How each kind's facts were read, kept in `person_marks`: words changed here make the kind due a backfill again. */
export const KIND_TEXTS: ReadonlyMap<string, string> = new Map([
	["message_received", "on a party's inbox its sender's and the person's own"],
	...OWNED_KINDS.map(
		(kind) => [kind, "its for, with text or none, and its by"] as const,
	),
]);

export const instancesRead = ({
	entityId,
	kind,
	payload,
}: Pick<Fact, "entityId" | "kind" | "payload">): ReadonlyArray<string> =>
	OWNED_KINDS.includes(kind)
		? []
		: [
				segmentOf(inboxed(entityId) ?? entityId).first,
				...[payload, ...carriedIn(payload)].flatMap(({ name, took }) => {
					const sent = took ?? name;
					return typeof sent === "string" && isEndedSignal(sent)
						? [startedOfEnd(sent)]
						: [];
				}),
			];

const READ = ["message_received", "wait_ended"];

export const namesSomebody = ({
	kind,
	payload,
}: Pick<Fact, "kind" | "payload">): boolean =>
	kind === "flow_started" ||
	OWNED_KINDS.includes(kind) ||
	(kind === "step_completed" && payload.whose !== undefined) ||
	(READ.includes(kind) && !holdsNothing(payload.payload));

export const FLOW_KINDS = ["flow_started", "wait_ended"];

export const isShared = (id: string): boolean =>
	agentAt(inboxed(id) ?? id) !== undefined;

export const partyAt = (id: string): string | undefined => {
	const party = inboxed(id);
	return party !== undefined &&
		(userOf(party) !== undefined || deliveryNameOf(party) !== undefined)
		? party
		: undefined;
};

export const placeOf = (
	id: string,
	flow: MarkedFlow | undefined,
	by: string | null | undefined,
	rows: ReadonlyMap<string, Started>,
): Place => ({
	flow,
	by: by ?? undefined,
	shared: isShared(id),
	party: partyAt(id),
	startedBy: (child) => rows.get(child)?.by ?? undefined,
});

export const enginePeople = (fact: NewFact, at: Place): People => {
	const found = new Map<string, boolean>();
	const starter = personOf(at.by);
	const asked =
		fact.type === "request_opened"
			? personOf((fact.opened as RequestOpened).for)
			: undefined;
	if (asked !== undefined) found.set(asked, true);
	if (fact.type === "flow_started" && starter !== undefined) {
		found.set(starter, at.shared !== true);
	}
	if (namesSomebody({ kind: fact.type, payload: fact })) {
		engineEmptied(fact, at, (owner) => {
			found.set(personOf(owner) ?? UNNAMED, true);
			return false;
		});
	}
	return found;
};

export const readByMarks = (fact: NewFact): boolean =>
	fact.type === "flow_started" ||
	(READ.includes(fact.type) &&
		!holdsNothing(fact.payload) &&
		!isEndedSignal(String(fact.took ?? fact.name)));

export const flowMarksText = ({ input, waits }: MarkedFlow): string =>
	[
		"started by a person",
		...ownedMarks(input).marks.map(({ mark, at }) => `${mark} input.${at}`),
		...Object.entries(waits).flatMap(([name, rule]) =>
			ownedMarks(rule.payload).marks.map(
				({ mark, at }) => `${mark} ${name}.${at}`,
			),
		),
	]
		.sort()
		.join("\n");

export const flowMarkKey = (flow: string): string => `flow:${flow}`;
