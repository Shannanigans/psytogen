import {
	agentTool,
	anyOf,
	Caller,
	type Fact,
	flatRate,
	flow,
	hasRole,
	inStep,
	isListed,
	isOwner,
	JournalStore,
	type Model,
	provideCaller,
	type Recipient,
	type RoleOf,
	rates,
	refuse,
	rule,
	type StoreReads,
	service,
	stage,
	stageMessage,
	step,
	tool,
	unavailable,
} from "@psytogen/flow";
import { Context, Effect, Option, Schema } from "effect";
import type {
	AgentStanding,
	AgentTypeLimits,
	AgentTypeMemory,
	AgentTypePage,
	HoldersOf,
	MemoryDay,
	MemoryFound,
	MemoryPlace,
} from "../../src/agent-type.ts";
import { memoryOf as dayId, type MemoryKey } from "../../src/memory.ts";

export const sentBy = (id: string, role?: string) =>
	provideCaller({
		source: "command",
		user: role === undefined ? { id } : { id, role },
	});

export const TEST_MODEL = "default";

export const RATES = rates({
	[TEST_MODEL]: flatRate({ input: 0.3, output: 2.5 }),
});

export interface AgentRecord {
	readonly id: string | null;
	readonly persona: string;
	readonly model: string;
	readonly tools: readonly string[];
	readonly delegates: readonly string[];
	readonly responsibilities: string | null;
	readonly role: string | null;
	readonly callers: readonly string[];
	readonly retired: boolean;
}

const INITIAL: AgentRecord = {
	id: null,
	persona: "",
	model: "",
	tools: [],
	delegates: [],
	responsibilities: null,
	role: null,
	callers: [],
	retired: false,
};

export const agentId = (id: string): string => `Agent:${id}`;

export const AGENT_VERSIONS = { AgentConfigured: 1, AgentRetired: 1 };

const folded = (state: AgentRecord, fact: Fact): AgentRecord => {
	const { payload } = fact;
	if (payload.type === "AgentRetired") return { ...state, retired: true };
	if (payload.type !== "AgentConfigured") return state;
	const read = payload as unknown as Partial<AgentRecord> & {
		readonly id: string;
	};
	return {
		...state,
		id: read.id,
		persona: read.persona ?? "",
		model: read.model ?? "",
		tools: read.tools ?? [],
		delegates: read.delegates ?? [],
		responsibilities: read.responsibilities ?? null,
		role: read.role ?? null,
		callers: read.callers ?? [],
	};
};

export const stateOf = (store: StoreReads, id: string) =>
	Effect.map(Effect.orDie(store.load(agentId(id))), (held) => ({
		state: held.reduce(folded, INITIAL),
		seq: held.at(-1)?.seq ?? 0,
	}));

export const standingOf = (
	state: AgentRecord,
	models?: readonly string[],
): AgentStanding => {
	if (state.id === null) return "unconfigured";
	if (state.retired) return "retired";
	if (models !== undefined && !models.includes(state.model)) {
		return "unmodelled";
	}
	return "usable";
};

const mayTalk = rule(isListed);

export const TALK_REFUSED = {
	reason: (id: string) => `the agent ${id} does not answer you`,
	next: "ask an admin to add you, or a role you hold, to the agent's callers",
};

export const talk = service({
	name: "talk",
	description:
		"Answers the tools agent `id` offers a conversation with its caller, refusing a caller its callers do not hold.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const { state } = yield* stateOf(yield* JournalStore, id);
			const callers = standingOf(state) === "usable" ? state.callers : [];
			if (!mayTalk(caller, { callers })) {
				return yield* refuse(TALK_REFUSED.reason(id), TALK_REFUSED.next);
			}
			return state.tools;
		}),
});

export const userId = (id: string): string => `User:${id}`;

export const roleOf: RoleOf = (id) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const held = yield* Effect.orDie(store.load(userId(id)));
		const role = held.at(-1)?.payload.role;
		return typeof role === "string" ? role : null;
	});

export const PEOPLE = ["ada", "bob", "carol", "dan", "erin"];

export const holdersOf: HoldersOf = (role, most) =>
	Effect.map(
		Effect.forEach(PEOPLE, (id) =>
			Effect.map(roleOf(id), (held) => (held === role ? [id] : [])),
		),
		(each) => each.flat().slice(0, most),
	);

export const MODULE = "Order";

export const NAME = `${MODULE}.triage`;

export const entityId = (id: string): string => `${MODULE}:${id}`;

export const mayRead = rule(anyOf(hasRole("admin"), isOwner));

export const REFUSED = {
	reason: (id: string) =>
		`the person you are talking with may not read ${MODULE} ${id} now`,
	next: "tell them they may not read it now; look it up again only when they ask again",
};

const lookup = service({
	name: "lookup",
	description: `Looks up one ${MODULE} by its id: its state and the seq of its last fact.`,
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const store = yield* JournalStore;
			const [first] = yield* Effect.orDie(
				store.load(entityId(id), { after: 0, upTo: 1 }),
			);
			const by = first?.payload.by;
			if (
				!mayRead(caller, { owner: typeof by === "string" ? by : undefined })
			) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			const held = yield* Effect.orDie(store.load(entityId(id)));
			if (held.length === 0) {
				return yield* refuse(
					`no entity ${id}`,
					"ask the person for its id",
					"not found",
				);
			}
			return { id, state: { open: true }, seq: held.at(-1)?.seq ?? 0 };
		}),
});

export const delegate = tool({
	name: "delegate",
	description:
		"Hands one task to another agent, one you may delegate to, and waits for its answer. A person approves it first.",
	input: Schema.Struct({ agent: Schema.String, task: Schema.String }),
	approval: true,
	run: ({ agent, task }) => Effect.succeed({ agent, task }),
});

export interface Page extends AgentTypePage {
	readonly path: string;
}

export class Destinations extends Context.Service<
	Destinations,
	ReadonlyMap<string, Page>
>()("Test/Destinations") {}

export const NOT_A_DESTINATION = {
	undeclared: "the page you named is not one this application declares",
	declared: (pages: readonly string[]) =>
		`name one of its pages, as you were told them: ${pages.join(", ")}`,
	nobody: "no person follows this conversation to a page",
	inWords: "answer in words",
};

export const navigate = tool({
	name: "navigate",
	description: "Takes the person to one page of this application.",
	input: Schema.Struct({
		page: Schema.String,
		id: Schema.optional(Schema.String),
	}),
	run: ({ page, id }) =>
		Effect.map(Effect.serviceOption(Destinations), (pages) => {
			if (Option.isNone(pages)) {
				return unavailable(NOT_A_DESTINATION.nobody, NOT_A_DESTINATION.inWords);
			}
			const declared = pages.value.get(page);
			if (declared === undefined) {
				return unavailable(
					NOT_A_DESTINATION.undeclared,
					NOT_A_DESTINATION.declared([...pages.value.keys()].sort()),
				);
			}
			return {
				page: declared.name,
				id,
				path: declared.path.replace(":id", encodeURIComponent(id ?? "")),
			};
		}),
});

export const runs = { amend: 0 };

const amend = service({
	name: "amend",
	description: "Amends a note.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			runs.amend += 1;
			yield* stage({
				entityId: `Note:${id}`,
				facts: [{ type: "Noted" }],
				after: 0,
			});
			return { id };
		}),
});

export const TOOLS = [
	agentTool(lookup, roleOf),
	delegate,
	navigate,
	agentTool(amend, roleOf, { approval: true }),
];

export const optionsOf = (
	models: Readonly<Record<string, Model<unknown>>>,
	limits: AgentTypeLimits,
	pages: readonly Page[] = [],
) => ({
	tools: TOOLS,
	models,
	rates: RATES,
	limits,
	turns: 4,
	actsFor: "sender" as const,
	answers: {
		end: "starter",
		reply: "flow",
		retry: "role:admin",
	} as const,
	agent: { stateOf, standingOf, entityId: agentId, talk, roleOf, holdersOf },
	pages: new Map(pages.map((page) => [page.name, page])),
	destinations: Destinations,
});

export const AGENT = "agent:support";

export const ORDER = "Order-1";

export const LOOK = "look it up";

export const post = service({
	name: "post",
	description:
		"Sends a message to the agent support, or to the party it names.",
	input: Schema.Struct({
		text: Schema.String,
		to: Schema.optional(Schema.String),
		from: Schema.optional(Schema.Unknown),
		files: Schema.optional(Schema.Unknown),
	}),
	run: ({ text, to, from, files }) =>
		Effect.orDie(
			stageMessage((to ?? AGENT) as Recipient, "message", {
				text,
				...(from === undefined ? {} : { from }),
				...(files === undefined ? {} : { files }),
			}),
		),
});

export const tick = flow(
	"Clock.tick",
	(input) => step("send", inStep(post, input)),
	{ version: "1", input: Schema.Struct({ text: Schema.String }) },
);

export const atAgentId = (actsFor: "sender" | "itself") => ({
	limits: {
		BUDGET: undefined,
		SUMMARY_BUDGET: undefined,
		SEGMENTS: undefined,
		TURNS: 2,
		RECENT: 4,
		MESSAGE_WITHIN: undefined,
		REPLY_WITHIN: undefined,
		DELEGATIONS: undefined,
		OUTPUT_TOKENS: undefined,
		MAX_ASK_FILE_BYTES: undefined,
	},
	tools: [TOOLS[0] as (typeof TOOLS)[0]],
	actsFor,
	answers: {
		end: "role:admin",
		reply: "flow",
		retry: "role:admin",
	} as const,
});

export const memoryId = (key: MemoryKey): string => `Memory:${dayId(key)}`;

const MEMORY_VERSIONS = { MemoryKept: 1, DaySummarised: 1, NoteKept: 1 };

const NO_DAY: MemoryDay = { said: [], calls: [], notes: [], summary: null };

const foldedDay = (day: MemoryDay, fact: Fact): MemoryDay => {
	const payload = fact.payload as {
		readonly type: string;
		readonly at?: string;
		readonly flow?: string;
		readonly said?: ReadonlyArray<{
			readonly by: "person" | "agent";
			readonly text: string;
		}>;
		readonly calls?: ReadonlyArray<
			Omit<MemoryDay["calls"][number], "at" | "flow">
		>;
		readonly summary?: string;
	};
	if (payload.type === "DaySummarised") {
		return { ...day, summary: payload.summary ?? null };
	}
	if (payload.type === "NoteKept") {
		const { text, at, flow } =
			fact.payload as unknown as MemoryDay["notes"][number];
		return { ...day, notes: [...day.notes, { text, at, flow }] };
	}
	if (payload.type !== "MemoryKept") return day;
	return {
		...day,
		said: [
			...day.said,
			...(payload.said ?? []).map((said) => ({
				...said,
				at: payload.at ?? "",
				flow: payload.flow ?? "",
			})),
		],
		calls: [
			...day.calls,
			...(payload.calls ?? []).map((call) => ({
				...call,
				at: payload.at ?? "",
				flow: payload.flow ?? "",
			})),
		],
	};
};

const heldDay = (store: StoreReads, key: MemoryKey) =>
	Effect.map(Effect.orDie(store.load(memoryId(key))), (held) => ({
		day: held.reduce(foldedDay, NO_DAY),
		seq: held.at(-1)?.seq ?? 0,
	}));

const DAY_MS = 86_400_000;

const wordsOf = (text: string): string[] =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((each) => each !== "");

const before = (a: MemoryPlace, b: MemoryPlace): boolean =>
	a.rank !== b.rank
		? a.rank < b.rank
		: a.day !== b.day
			? a.day < b.day
			: a.kind !== b.kind
				? a.kind < b.kind
				: a.at !== b.at
					? a.at < b.at
					: a.agent !== b.agent
						? a.agent < b.agent
						: a.n < b.n;

export const searches: Array<Parameters<AgentTypeMemory["search"]>[0]> = [];

export const memoryOf = (
	recall: number | false,
	trail: number | false,
	earlier = 12,
	notes: number | false = false,
): AgentTypeMemory => ({
	recall,
	earlier,
	trail,
	notes,
	dayOf: (store, key) =>
		Effect.map(heldDay(store, key), ({ day }) => ({
			entity: memoryId(key),
			day,
		})),
	keep: (key, kept) =>
		Effect.gen(function* () {
			const { seq } = yield* heldDay(yield* JournalStore, key);
			yield* stage({
				entityId: memoryId(key),
				facts: [{ type: "MemoryKept", ...key, ...kept }],
				after: seq,
				versions: MEMORY_VERSIONS,
			});
		}),
	summarise: (key, summary) =>
		Effect.gen(function* () {
			const { day, seq } = yield* heldDay(yield* JournalStore, key);
			if (day.summary !== null) return;
			yield* stage({
				entityId: memoryId(key),
				facts: [{ type: "DaySummarised", summary }],
				after: seq,
				versions: MEMORY_VERSIONS,
			});
		}),
	note: (key, note) =>
		Effect.gen(function* () {
			const { seq } = yield* heldDay(yield* JournalStore, key);
			yield* stage({
				entityId: memoryId(key),
				facts: [{ type: "NoteKept", ...key, ...note }],
				after: seq,
				versions: MEMORY_VERSIONS,
			});
		}),
	search: (query) =>
		Effect.gen(function* () {
			searches.push(query);
			const store = yield* JournalStore;
			const wanted = query.query === undefined ? [] : wordsOf(query.query);
			const found: MemoryFound[] = [];
			for (
				let at = Date.parse(`${query.from}T00:00:00Z`);
				at <= Date.parse(`${query.to}T00:00:00Z`);
				at += DAY_MS
			) {
				const day = new Date(at).toISOString().slice(0, 10);
				const items: Array<
					Pick<MemoryFound, "by" | "text"> & Omit<MemoryPlace, "rank" | "day">
				> = [];
				for (const agent of query.agents) {
					const { day: held } = yield* heldDay(store, { ...query, agent, day });
					items.push(
						...held.said.map(({ by, text, at }, n) => ({
							by,
							text,
							at,
							kind: "said" as const,
							n: n + 1,
							agent,
						})),
						...held.notes.map(({ text, at }, n) => ({
							by: "note" as const,
							text,
							at,
							kind: "note" as const,
							n: n + 1,
							agent,
						})),
					);
				}
				for (const { by, text, kind, n, at, agent } of items) {
					const words = wordsOf(text);
					if (!wanted.every((each) => words.includes(each))) continue;
					const rank = wanted.reduce(
						(sum, each) => sum + words.filter((word) => word === each).length,
						0,
					);
					const place = { rank, day, kind, at, agent, n };
					if (query.after !== undefined && !before(place, query.after)) {
						continue;
					}
					found.push({ day, by, text, place });
				}
			}
			found.sort((a, b) =>
				before(a.place, b.place) ? 1 : before(b.place, a.place) ? -1 : 0,
			);
			return found.slice(0, query.k);
		}),
});
