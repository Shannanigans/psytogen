import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
	Acting,
	type ActsFor,
	ANSWERABLE,
	type AnyTool,
	agentAt,
	agentParty,
	answered,
	ask,
	askProblem,
	askUntil,
	childOf,
	continueAs,
	FileRef,
	FlowContext,
	type From,
	flow,
	flowParty,
	inStep,
	JournalStore,
	listedTools,
	type Migration,
	MOST_REQUEST_PEOPLE,
	type Model,
	ModelMessage,
	mayAnswer,
	now,
	type OfferedFlow,
	offer,
	type PartyId,
	partyKindOf,
	personIn,
	priced,
	type Rates,
	RENEW_WAIT,
	REQUEST_MOVES,
	REQUEST_WAIT,
	type Recipient,
	type Refusal,
	type RequestAddress,
	type RequestCall,
	type RequestedCall,
	type RequestState,
	type RoleOf,
	requestIdsOf,
	requestOf,
	routed,
	runGranted,
	type SentFile,
	type Service,
	type ServiceInput,
	type ServiceNeeds,
	type StepCost,
	StepRefused,
	type Store,
	segmentsOf,
	service,
	spend,
	stageMessage,
	standingRequests,
	started,
	step,
	type Turns,
	tool,
	unavailable,
	userOf,
	userParty,
	type WaitAnswer,
	type Writes,
} from "@psytogen/flow";
import { personal } from "@psytogen/flow/personal";
import { nameIn } from "@psytogen/flow/separators";
import {
	type Context,
	type Duration,
	Effect,
	Exit,
	Option,
	Schema,
} from "effect";
import { gatedTool } from "./gate.js";
import { type MemoryKey, memoriesOf, memoryAt } from "./memory.js";
import {
	CANDIDATES,
	fused,
	type Unheld,
	unheldOf,
	unheldWords,
} from "./retrieval.js";

const NONE = undefined;

const ALL = "all";

const ROLE = "role:";

export interface AgentTypeLimits {
	readonly BUDGET: number | undefined;
	readonly SUMMARY_BUDGET: number | undefined;
	readonly SEGMENTS: number | undefined;
	readonly TURNS: number | undefined;
	readonly RECENT: number | undefined;
	readonly MESSAGE_WITHIN: Duration.Input | undefined;
	readonly REPLY_WITHIN: Duration.Input | undefined;
	readonly DELEGATIONS: number | undefined;
	readonly OUTPUT_TOKENS: number | undefined;
	readonly MAX_ASK_FILE_BYTES: number | undefined;
}

export const AgentTypeConfiguration = Schema.Struct({
	persona: Schema.String,
	model: Schema.String,
	tools: Schema.Array(Schema.String),
	delegates: Schema.Array(Schema.String),
	responsibilities: Schema.NullOr(Schema.String),
	seq: Schema.Number,
});
export type AgentTypeConfiguration = typeof AgentTypeConfiguration.Type;

export const AgentTypeInput = Schema.Struct({
	id: Schema.String,
	agent: Schema.String,
	task: Schema.optional(personal(Schema.String)),
	configuration: Schema.optional(AgentTypeConfiguration),
	recent: Schema.optional(personal(Schema.Array(ModelMessage))),
	summary: Schema.optional(personal(Schema.String)),
	segment: Schema.optional(Schema.Number),
	delegations: Schema.optional(Schema.Number),
	summarised: Schema.optional(Schema.Number),
	turned: Schema.optional(Schema.Number),
	heard: Schema.optional(
		personal(
			Schema.Array(Schema.Tuple([Schema.String, Schema.Array(ModelMessage)])),
		),
	),
});
export type AgentTypeInput = typeof AgentTypeInput.Type;

export interface AgentState {
	readonly persona: string;
	readonly model: string;
	readonly tools: readonly string[];
	readonly delegates: readonly string[];
	readonly responsibilities: string | null;
	readonly role: string | null;
}

export type AgentStanding =
	| "unconfigured"
	| "usable"
	| "retired"
	| "unmodelled";

export type TalkInput = ServiceInput &
	Schema.Codec<{ readonly id: string }, unknown, never, never>;

export interface AgentTypeAgent<
	S extends AgentState,
	T extends TalkInput = TalkInput,
	R extends ServiceNeeds = ServiceNeeds,
> {
	readonly stateOf: (
		store: Store,
		id: string,
	) => Effect.Effect<{ readonly state: S; readonly seq: number }>;
	readonly standingOf: (state: S, models: readonly string[]) => AgentStanding;
	readonly entityId: (id: string) => string;
	readonly talk: Service<T, readonly string[], R>;
	readonly roleOf: RoleOf;
	readonly holdersOf: HoldersOf;
}

export type HoldersOf = (
	role: string,
	most: number,
) => Effect.Effect<ReadonlyArray<string>, never, JournalStore>;

export type Escalation = Readonly<
	Record<string, ReadonlyArray<RequestAddress>>
>;

export type Approvers = (
	call: RequestCall,
	party: string,
) => Effect.Effect<ReadonlyArray<RequestAddress>, Refusal, JournalStore>;

export interface AgentTypePage {
	readonly name: string;
	readonly reads: readonly string[];
	readonly tools: readonly string[];
}

export interface AgentTypeOptions<
	S extends AgentState,
	P extends AgentTypePage,
	I,
	T extends TalkInput = TalkInput,
	R extends ServiceNeeds = ServiceNeeds,
> {
	readonly tools: readonly AnyTool[];
	readonly models: Readonly<Record<string, Model<unknown>>>;
	readonly rates: Rates;
	readonly limits: AgentTypeLimits;
	readonly turns: number;
	readonly actsFor: ActsFor;
	readonly answers: {
		readonly end: WaitAnswer;
		readonly reply: "flow";
		readonly retry: WaitAnswer;
	};
	readonly agent: AgentTypeAgent<S, T, R>;
	readonly approvers?: Approvers | undefined;
	readonly escalation?: Escalation | undefined;
	readonly pages: ReadonlyMap<string, P>;
	readonly destinations: Context.Key<I, ReadonlyMap<string, P>>;
	readonly words?: Partial<AgentTypeWords> | undefined;
	readonly memory?: AgentTypeMemory | undefined;
	readonly migrations?:
		| Readonly<Record<string, Migration<AgentTypeInput>>>
		| undefined;
}

export type MemoryOutcome = "ran" | "unavailable" | "refused" | "requested";

export type MemorySaid = {
	readonly by: "person" | "agent";
	readonly text: string;
};

export type MemoryCall = {
	readonly tool: string;
	readonly input: Schema.Json;
	readonly outcome: MemoryOutcome;
};

export type MemoryKept = {
	readonly flow: string;
	readonly at: string;
	readonly said: readonly MemorySaid[];
	readonly calls: readonly MemoryCall[];
};

export type MemoryNote = {
	readonly text: string;
	readonly at: string;
	readonly flow: string;
};

export type MemoryDay = {
	readonly said: readonly (MemorySaid & {
		readonly at: string;
		readonly flow: string;
	})[];
	readonly calls: readonly (MemoryCall & {
		readonly at: string;
		readonly flow: string;
	})[];
	readonly notes: readonly MemoryNote[];
	readonly summary: string | null;
};

export type MemoryPlace = {
	readonly rank: number;
	readonly day: string;
	readonly kind: "said" | "note";
	readonly at: string;
	readonly agent: string;
	readonly n: number;
};

export type MemoryQuery = {
	readonly agents: ReadonlyArray<string>;
	readonly party: string;
	readonly from: string;
	readonly to: string;
	readonly query: string | undefined;
	readonly after: MemoryPlace | undefined;
	readonly k: number;
};

export type MemoryFound = {
	readonly day: string;
	readonly by: "person" | "agent" | "note";
	readonly text: string;
	readonly place: MemoryPlace;
};

export type MemoryVectors = {
	readonly model: string;
	readonly vectors: ReadonlyArray<ReadonlyArray<number>>;
} | null;

export interface MemoryMeaning {
	readonly dims: () => Effect.Effect<number | undefined, never, JournalStore>;
	readonly embed: (
		values: ReadonlyArray<string>,
		reason: string,
	) => Effect.Effect<
		{
			readonly vectors: ReadonlyArray<ReadonlyArray<number>>;
			readonly model: string;
			readonly cost?: StepCost | undefined;
		},
		unknown
	>;
	readonly nearest: (
		query: Omit<MemoryQuery, "query" | "after"> & {
			readonly vector: ReadonlyArray<number>;
			readonly model: string;
		},
	) => Effect.Effect<ReadonlyArray<MemoryFound>, never, JournalStore>;
}

export interface AgentTypeMemory {
	readonly recall: number | false;
	readonly earlier: number;
	readonly trail: number | false;
	readonly notes: number | false;
	readonly dayOf: (
		store: Store,
		key: MemoryKey,
	) => Effect.Effect<{ readonly entity: string; readonly day: MemoryDay }>;
	readonly keep: (
		key: MemoryKey,
		kept: MemoryKept,
		vectors?: MemoryVectors,
	) => Effect.Effect<void, never, JournalStore | Writes>;
	readonly summarise: (
		key: MemoryKey,
		summary: string,
	) => Effect.Effect<void, never, JournalStore | Writes>;
	readonly note: (
		key: MemoryKey,
		note: MemoryNote,
		vectors?: MemoryVectors,
	) => Effect.Effect<void, never, JournalStore | Writes>;
	readonly search: (
		query: MemoryQuery,
	) => Effect.Effect<ReadonlyArray<MemoryFound>, never, JournalStore>;
	readonly meaning?: MemoryMeaning | undefined;
}

interface Recalled {
	readonly day: string;
	readonly recall: number | false;
	readonly earlier: number;
	readonly trail: number | false;
	readonly days: readonly {
		readonly day: string;
		readonly agent?: string;
		readonly summary: string | null;
		readonly said: readonly MemorySaid[];
	}[];
	readonly today: readonly MemorySaid[];
	readonly left: number;
	readonly calls: MemoryDay["calls"];
	readonly notes?: number | false;
	readonly noted?: readonly MemoryNote[];
}

const DAY = 86_400_000;

const oldestFirst = <A extends { readonly at: string }>(
	held: readonly (readonly A[])[],
): A[] => held.flat().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

const dayAt = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const MEMORY_MOST = {
	recall: 30,
	earlier: 50,
	trail: 50,
	notes: 20,
} as const;

export const RECALL = { days: 31, k: 10, page: 5 } as const;

export const NOTE_CHARACTERS = 500;

export const NOTES_A_DAY = 50;

export const MEMORY_EMBED_WITHIN = 10_000;

export const AGENT_TYPE_RECALL = "recall";

export const AGENT_TYPE_NOTE = "note";

const SAID_CHARACTERS = 1_000;

const INPUT_CHARACTERS = 500;

const SUMMARY_CHARACTERS = 2_000;

const DAY_MESSAGES = 100;

const cut = (text: string, most: number): string => {
	const points = [...text];
	return points.length <= most ? text : `${points.slice(0, most).join("")}…`;
};

const keptInput = (input: unknown): Schema.Json => {
	const json = asJson(input);
	const text = JSON.stringify(json);
	return [...text].length <= INPUT_CHARACTERS
		? json
		: cut(text, INPUT_CHARACTERS);
};

const conversationOf = (flow: string): string => segmentsOf(flow)[0] ?? flow;

const OUTCOMES: Readonly<Record<string, MemoryOutcome>> = {
	tool_called: "ran",
	tool_unavailable: "unavailable",
	tool_refused: "refused",
	tool_requested: "requested",
};

const callsOf = (
	answers: ReadonlyArray<{ readonly type: string; readonly calls?: unknown }>,
): MemoryCall[] =>
	answers
		.flatMap((answer): readonly unknown[] =>
			answer.type === "tools_called"
				? (answer.calls as readonly unknown[])
				: [answer],
		)
		.flatMap((each) => {
			const { type, name, input } = each as {
				readonly type: string;
				readonly name?: string;
				readonly input?: unknown;
			};
			const outcome = OUTCOMES[type];
			return outcome === undefined || name === undefined
				? []
				: [{ tool: name, input: keptInput(input), outcome }];
		});

const MemoryKeyFields = {
	agent: Schema.String,
	party: Schema.String,
	day: Schema.String,
};

type Where = Pick<From, "page" | "entity">;

const TakenMessage = Schema.Struct({
	text: personal(Schema.String),
	files: Schema.optional(Schema.Array(FileRef)),
	from: Schema.optional(
		Schema.Struct({
			page: Schema.String,
			entity: Schema.optional(Schema.String),
		}),
	),
});

export const FILES_NOT_TAKEN =
	"a message sent here is its text alone, never files";

export const AgentTypeMessage = TakenMessage;
export type AgentTypeMessage = typeof AgentTypeMessage.Type;

const sameFile = (a: FileRef, b: FileRef): boolean =>
	a.sha256 === b.sha256 && a.mediaType === b.mediaType && a.size === b.size;

export const filesProblem = (
	message: AgentTypeMessage,
	store: { readonly kept?: ReadonlyArray<FileRef> },
): { readonly reason: string; readonly next: string } | undefined => {
	if (message.files === undefined) return undefined;
	const { kept } = store;
	if (kept === undefined) {
		return {
			reason: FILES_NOT_TAKEN,
			next: "send the message's text alone",
		};
	}
	const at = message.files.findIndex(
		(file) => !kept.some((own) => sameFile(file, own)),
	);
	return at === -1
		? undefined
		: {
				reason: `file ${at + 1} of the message is not among those checked as its sender's`,
				next: "upload the file, then send the reference it answers",
			};
};

export type AgentTypeEnding =
	| "end"
	| "budget"
	| "unpriced"
	| "idle"
	| "length"
	| "refused";

export interface AgentTypeEnded {
	readonly agent: string;
	readonly ended: AgentTypeEnding;
}

export const AgentTypeReply = Schema.Struct({
	agent: Schema.String,
	text: Schema.String,
});
export type AgentTypeReply = typeof AgentTypeReply.Type;

export const NOTES = {
	unnamed: (agent: string) =>
		`${agent} is not one of the agents I may delegate to.`,
	unknown: (agent: string) =>
		`${agent} is retired, no agent, or does not answer the person this conversation is for.`,
	late: (agent: string) => `${agent} did not answer in time.`,
	unanswered: (agent: string) => `${agent} ended without an answer.`,
	capped: (agent: string, most: number) =>
		`This conversation has reached its limit of delegations (${most}), so ${agent} was not asked.`,
	answered: (agent: string, text: string) => `${agent}: ${text}`,
	called: (answer: {
		readonly type?: string | undefined;
		readonly name?: string | undefined;
		readonly output?: unknown;
		readonly reason?: string | undefined;
		readonly next?: string | undefined;
	}) =>
		answer.type === "tool_called"
			? `You called ${answer.name}; it answered ${JSON.stringify(answer.output)}.`
			: `${answer.name} did not run: ${answer.reason}. Next: ${answer.next}.`,
	declined: (name: string, reason: string) =>
		reason === ""
			? `The request to call ${name} was declined.`
			: `The request to call ${name} was declined: ${reason}.`,
};

export const REQUESTS = {
	open: (
		calls: readonly { readonly name: string; readonly input: unknown }[],
	) =>
		`Requests still waiting for an answer, each not to be asked for again: ${calls.map((call) => `${call.name} ${JSON.stringify(call.input)}`).join("; ")}.`,
	direct: (name: string) => ({
		reason: `${name} runs only once a person grants it, and a grant is asked for with access alone`,
		next: `call access with name "${name}", input the input you gave ${name}, why the reason you need it, shown to whoever answers as your words, and notify the user:<id> of each person to notify, or none`,
	}),
	again: {
		reason: "a request for this same call is still waiting for an answer",
		next: "wait for its answer; tell the person it is still asked for, or name in notify someone who may make it",
	},
	unnotifiable: (party: string, may: readonly string[]) => ({
		reason: `${party} is no one who may make this call, so they are not notified of it`,
		next: `ask again naming in notify only who may make it: ${may.join(", ")}, all of them as ${ALL}, a holder of one of those roles as user:<id>, or nobody`,
	}),
	crowded: (most: number) => ({
		reason: `a request notifies at most ${most} people`,
		next: "ask again naming fewer people or roles to notify; everyone who may make it sees it in their list",
	}),
	pathless: (name: string) => ({
		reason: `${name} has no escalation path, so a request for it is not moved up one`,
		next: "name in notify whom to tell instead, or nobody",
	}),
	pathed: (name: string, path: readonly string[]) => ({
		reason: `a request for ${name} notifies its escalation path, ${path.join(" then ")}, one rung at a time, never whom you name`,
		next: "ask for it without notify; once it is open, only in an emergency ask again for the same call with escalate true, saying why, which notifies its next rung",
	}),
	misstated: (name: string, path: readonly string[], rung: string) => ({
		reason: `the escalation path of ${name}, ${path.join(" then ")}, names ${rung}, neither a person nor a role its rule admits, so a request for it is neither opened nor moved`,
		next: "tell the person it cannot be asked for here until the project's engineers correct that path",
	}),
	top: (name: string, path: readonly string[]) => ({
		reason: `the request for ${name} has reached the end of its escalation path, ${path.join(" then ")}, and notifies no one further`,
		next: "wait for its answer; everyone who may make it sees it in their list",
	}),
	once: (name: string) => ({
		reason: `a request for ${name} moves up its escalation path at most one rung a reply, and this reply already asked for it`,
		next: "wait for its answer; ask again with escalate true in a later message only if it is still needed",
	}),
	nobody: (name: string) => ({
		reason: `this agent acts for no person who could be asked for ${name}`,
		next: "tell the person no one can be asked for it here",
	}),
	further: {
		reason: "a delegated task hands no task on",
		next: "do the task yourself, with your other tools",
	},
	unlisted: (name: string) => ({
		reason: `${name} is none of the tools you are offered here`,
		next: "ask only for a call of one of your tools",
	}),
	access: {
		description:
			"Asks for a call of one of your tools that needs a person's grant, or that was refused because you may not make it: name the tool, its input, why (shown as your words to whoever answers), and in notify whom to notify among those who may make it, each person as user:<id>, the holders of a role as role:<name>, or all of them as all. Everyone who may make it sees the request in their list; only those named are notified, and with none named nobody is. A tool with an escalation path notifies its first rung instead and takes no notify; in an emergency, ask again for the same call with escalate true, saying why, to notify its next rung. The answer comes in a later message.",
		ran: {
			reason: "access is put to people, never run itself",
			next: "call access only as a request",
		},
	},
};

export const SUMMARY = {
	ask: "Summarise this conversation so far, so that it can be carried on from your summary and the last few messages alone: what was asked, what was decided, what is still open, and anything an earlier summary you were given holds that still matters. Answer with the summary alone.",
	shown: (summary: string) =>
		`A summary of this conversation before the messages that follow:\n\n${summary}`,
};

export const MEMORY = {
	days: (days: readonly { readonly day: string; readonly summary: string }[]) =>
		`What you and this person said on earlier days, summarised by day, oldest first:\n\n${days.map((each) => `${each.day}: ${each.summary}`).join("\n\n")}`,
	today: (said: readonly MemorySaid[], left: number) =>
		`What you and this person said earlier today in other conversations, oldest first:\n${left === 0 ? "" : "Earlier words of today were left out.\n"}${said.map((each) => `${each.by === "person" ? "They" : "You"}: ${each.text}`).join("\n")}`,
	trail: (calls: MemoryDay["calls"]) =>
		`The tools you called for this person today, oldest first, each with its input and whether it ran; what each answered is not kept, so call it again to read it:\n${calls.map((call) => `${call.at.slice(11, 16)} ${call.tool} ${JSON.stringify(call.input)}: ${call.outcome}`).join("\n")}`,
	summarise:
		"Summarise what you and this person said on this day, so that it can be carried on from your summary alone: what was asked, what was decided, what is still open. Answer with the summary alone.",
	notes: (notes: readonly MemoryNote[]) =>
		`The notes you kept for this person, oldest first, your own words to yourself:\n${notes.map((note) => `${note.at.slice(0, 10)} ${note.at.slice(11, 16)} ${note.text}`).join("\n")}`,
	embedded: "memory's embedding",
	recall: {
		description: `Searches what you and the person you are answering said, and the notes you kept for them, on the days from to to (YYYY-MM-DD, UTC; by default the ${RECALL.days} days to today, at most ${RECALL.days} a search): with a query, what matches its words, best first; without one, newest first. k items a page, 1 to ${RECALL.k}, ${RECALL.page} by default; to read on, call it again with the same query, from and to and the cursor an answer gives. What a tool answered is never kept: call that tool again to read it.`,
		searched: (
			from: string,
			to: string,
			query: string | undefined,
			meaning: boolean,
			unheld?: string,
			more = false,
		) =>
			query === undefined
				? `the days ${from} to ${to}, newest first`
				: meaning
					? `the days ${from} to ${to}, by the query's words and meaning, best first${more ? `, from its ${CANDIDATES} best by words and ${CANDIDATES} nearest by meaning; more items match its words than were searched, so search fewer days to find them` : ""}`
					: `the days ${from} to ${to}, by the query's words alone, not by meaning${unheld === undefined ? "" : ` (${unheld})`}, best first`,
	},
	unheld: {
		why: (unheld: Unheld) => unheldWords(unheld, "memory's index"),
		kept: (why: string) => `Kept, to be found by its words alone: ${why}.`,
	},
	note: {
		description: `Keeps a note for yourself about the person you are answering, at most ${NOTE_CHARACTERS} characters: shown to you at their next messages, in every conversation with them, and found by recall. Keep what you will need again, such as which pages you read and what mattered on them.`,
		kept: "Kept.",
	},
	refused: {
		nobody: {
			reason:
				"memory is kept only of a person or an outside party whose message you are answering",
			next: "answer from this conversation alone",
		},
		task: {
			reason: "a delegated task reads and keeps no memory",
			next: "do the task from what it says and your other tools",
		},
		k: (most: number) => ({
			reason: `k must be a whole number from 1 to ${most}`,
			next: `give k from 1 to ${most}, or leave it out`,
		}),
		day: (field: string) => ({
			reason: `${field} must be a day written YYYY-MM-DD`,
			next: `give ${field} as YYYY-MM-DD, or leave it out`,
		}),
		window: (most: number) => ({
			reason: `a search spans at most ${most} days, from on or before to`,
			next: "search a window of fewer days, then the next",
		}),
		cursor: {
			reason: "this cursor belongs to no search with this query, from and to",
			next: "pass a cursor only with the query, from and to of the search that gave it, or search without one",
		},
		unembedded: {
			reason:
				"this cursor continues a search by meaning, and the query could not be embedded now",
			next: "search again without the cursor, by its words",
		},
		long: (most: number) => ({
			reason: `a note holds at most ${most} characters`,
			next: "keep it shorter, or as two notes",
		}),
		empty: {
			reason: "a note holds some words",
			next: "write what to keep",
		},
		full: (most: number) => ({
			reason: `you keep at most ${most} notes a day for this person, and today's are kept`,
			next: "carry on from the notes you have, and keep a note again tomorrow",
		}),
		asked: (tool: string) => ({
			reason: `${tool} is your own memory of this person, which no one needs to grant`,
			next: `call ${tool} itself`,
		}),
	},
};

export const PAGE = {
	at: (page: string, id: string | undefined, entity: string | undefined) =>
		id === undefined
			? `The person is on the page ${page}.`
			: entity === undefined
				? `The person is on the page ${page}, for the id ${JSON.stringify(id)}.`
				: `The person is on the page ${page}, with the ${entity} whose id is ${JSON.stringify(id)} open.`,
	tools: (names: readonly string[]) =>
		names.length === 0
			? "None of your tools belong on this page."
			: `Of your tools, ${names.join(", ")} ${names.length === 1 ? "belongs" : "belong"} on this page.`,
	undeclared:
		"The person is on a page this application does not declare. None of your tools belong there.",
};

export const OFF_PAGE = {
	reason: (tool: string, page: string | undefined) =>
		page === undefined
			? `${tool} does not belong on the page the person is on, which this application does not declare`
			: `${tool} does not belong on the page ${page}, where the person is`,
	next: (tool: string, pages: readonly string[]) =>
		pages.length === 0
			? `tell the person ${tool} belongs on no page of this application, so you cannot use it for them here`
			: `tell the person ${tool} belongs on ${pages.join(", ")}; ask them to go there and send their message again`,
};

export const SENDER = {
	said: (party: PartyId | undefined, text: string) =>
		JSON.stringify({ from: party ?? null, text }),
};

const KIB = 1024;

const sizeOf = (bytes: number): string =>
	bytes < KIB
		? `${bytes} ${bytes === 1 ? "byte" : "bytes"}`
		: bytes < KIB * KIB
			? `${(bytes / KIB).toFixed(1)} KiB`
			: `${(bytes / (KIB * KIB)).toFixed(1)} MiB`;

export const FILES = {
	unsent: (files: readonly FileRef[], most: number) =>
		`[Not sent with this call: ${files.length === 1 ? "a file" : `${files.length} files`} of this message, ${files.map((file) => `${file.mediaType} of ${sizeOf(file.size)}`).join(", ")}. A call carries at most ${sizeOf(most)} of the conversation's files, the newest first; if you need one, ask whoever sent it to send it again.]`,
};

export interface AgentTypeWords {
	readonly sender: typeof SENDER;
	readonly notes: typeof NOTES;
	readonly requests: typeof REQUESTS;
	readonly summary: typeof SUMMARY;
	readonly page: typeof PAGE;
	readonly offPage: typeof OFF_PAGE;
	readonly memory: typeof MEMORY;
	readonly files: typeof FILES;
}

const WORDS: AgentTypeWords = {
	sender: SENDER,
	notes: NOTES,
	requests: REQUESTS,
	summary: SUMMARY,
	page: PAGE,
	offPage: OFF_PAGE,
	memory: MEMORY,
	files: FILES,
};

const withinFiles = (
	messages: readonly ModelMessage[],
	most: number | typeof NONE,
	words: AgentTypeWords["files"],
): ModelMessage[] => {
	const sent = [...messages];
	if (most === NONE) return sent;
	let left = most;
	let full = false;
	for (let at = sent.length - 1; at >= 0; at -= 1) {
		const message = sent[at] as ModelMessage;
		if (message.role !== "user" || message.files === undefined) continue;
		const kept: SentFile[] = [];
		const unsent: SentFile[] = [];
		for (const file of message.files) {
			full ||= file.size > left;
			if (full) {
				unsent.push(file);
			} else {
				kept.push(file);
				left -= file.size;
			}
		}
		if (unsent.length === 0) continue;
		const { files: _, ...rest } = message;
		sent[at] = {
			...rest,
			text: `${message.text}\n\n${words.unsent(unsent, most)}`,
			...(kept.length === 0 ? {} : { files: kept }),
		};
	}
	return sent;
};

const DELEGATE = "delegate";

export const AGENT_TYPE_ACCESS = "access";

const OWN_TOOLS = [AGENT_TYPE_ACCESS, AGENT_TYPE_RECALL, AGENT_TYPE_NOTE];

export const agentTypeCut = (
	tools: ReadonlyArray<string>,
): ReadonlyArray<string> => [
	...tools,
	...OWN_TOOLS.filter((each) => !tools.includes(each)),
];

const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (text: string): boolean => {
	const at = Date.parse(`${text}T00:00:00Z`);
	return DAY_FORM.test(text) && !Number.isNaN(at) && dayAt(at) === text;
};

const tagOf = (
	query: Omit<MemoryQuery, "after" | "k">,
	meaning: boolean,
): string =>
	createHash("sha256")
		.update(
			JSON.stringify([
				query.agents,
				query.party,
				query.from,
				query.to,
				query.query ?? null,
				meaning,
			]),
		)
		.digest("hex")
		.slice(0, 32);

const MemoryPlaceSchema = Schema.Struct({
	rank: Schema.Number,
	day: Schema.String,
	kind: Schema.Literals(["said", "note"]),
	at: Schema.String,
	agent: Schema.String,
	n: Schema.Number,
});

const PLACE_MOST = 2_147_483_647;

const keyOfPlace = ({ place }: MemoryFound): string =>
	`${place.agent}/${place.day}/${place.kind}/${place.n}`;

const placeOrder = (a: MemoryPlace, b: MemoryPlace): number =>
	a.rank - b.rank ||
	(a.day < b.day ? -1 : a.day > b.day ? 1 : 0) ||
	(a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
	(a.at < b.at ? -1 : a.at > b.at ? 1 : 0) ||
	(a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0) ||
	a.n - b.n;

const cursorOf = (tag: string, place: MemoryPlace): string =>
	`${tag}.${Buffer.from(JSON.stringify(place)).toString("base64url")}`;

const placeOf = (cursor: string, tag: string): MemoryPlace | undefined => {
	const [given, rest, ...more] = cursor.split(".");
	if (given !== tag || rest === undefined || more.length > 0) return undefined;
	try {
		const place = Option.getOrUndefined(
			Schema.decodeUnknownOption(MemoryPlaceSchema)(
				JSON.parse(Buffer.from(rest, "base64url").toString()),
			),
		);
		return place !== undefined &&
			Number.isFinite(place.rank) &&
			isDay(place.day) &&
			Number.isInteger(place.n) &&
			place.n >= 1 &&
			place.n <= PLACE_MOST
			? place
			: undefined;
	} catch {
		return undefined;
	}
};

const RecallInput = Schema.Struct({
	query: Schema.optional(Schema.String),
	from: Schema.optional(Schema.String),
	to: Schema.optional(Schema.String),
	k: Schema.optional(Schema.Number),
	cursor: Schema.optional(Schema.String),
});

const NoteInput = Schema.Struct({ text: Schema.String });

interface Embedded {
	readonly vectors: MemoryVectors;
	readonly cost?: StepCost | undefined;
	readonly unheld?: string | undefined;
}

const embeddedBy = (
	meaning: MemoryMeaning | undefined,
	texts: ReadonlyArray<string>,
	words: AgentTypeWords["memory"],
): Effect.Effect<Embedded, never, JournalStore> =>
	meaning === undefined || texts.length === 0
		? Effect.succeed({ vectors: null })
		: Effect.gen(function* () {
				const exit = yield* Effect.exit(
					Effect.timeout(
						meaning.embed(
							texts.map((text) => cut(text, SAID_CHARACTERS)),
							words.embedded,
						),
						MEMORY_EMBED_WITHIN,
					),
				);
				if (Exit.isFailure(exit)) return { vectors: null };
				const { vectors, model, cost } = exit.value;
				const unheld = unheldOf(vectors, texts.length, yield* meaning.dims());
				return unheld === undefined
					? { vectors: { model, vectors }, cost }
					: { vectors: null, cost, unheld: words.unheld.why(unheld) };
			});

const memoryCaller = Effect.gen(function* () {
	const context = Option.getOrUndefined(
		yield* Effect.serviceOption(FlowContext),
	);
	const acting = yield* Acting;
	return context === undefined ||
		acting === undefined ||
		!answerable(acting.sender)
		? undefined
		: { context, agent: acting.agent, party: acting.sender };
});

const memoryTools = (
	memory: AgentTypeMemory | undefined,
	{ memory: MEMORY }: AgentTypeWords,
): AnyTool[] => {
	if (memory === undefined || memory.recall === false) return [];
	const { refused } = MEMORY;
	const recall = tool({
		name: AGENT_TYPE_RECALL,
		description: MEMORY.recall.description,
		input: RecallInput,
		run: (input) =>
			Effect.gen(function* () {
				const caller = yield* memoryCaller;
				if (caller === undefined) {
					return unavailable(refused.nobody.reason, refused.nobody.next);
				}
				const k = input.k ?? RECALL.page;
				if (!Number.isInteger(k) || k < 1 || k > RECALL.k) {
					const { reason, next } = refused.k(RECALL.k);
					return unavailable(reason, next);
				}
				for (const field of ["from", "to"] as const) {
					const day = input[field];
					if (day !== undefined && !isDay(day)) {
						const { reason, next } = refused.day(field);
						return unavailable(reason, next);
					}
				}
				const to = input.to ?? dayAt(caller.context.cursor.at);
				const from =
					input.from ??
					dayAt(Date.parse(`${to}T00:00:00Z`) - (RECALL.days - 1) * DAY);
				const span =
					(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
					DAY;
				if (span < 0 || span >= RECALL.days) {
					const { reason, next } = refused.window(RECALL.days);
					return unavailable(reason, next);
				}
				const query =
					input.query === undefined || input.query.trim() === ""
						? undefined
						: input.query;
				const agents = memoriesOf(caller.agent);
				const asked = {
					agents,
					party: caller.party,
					from,
					to,
					query,
				};
				const meaning = query === undefined ? undefined : memory.meaning;
				const byWords = tagOf(asked, false);
				const byMeaning = tagOf(asked, true);
				const continued =
					input.cursor === undefined
						? undefined
						: (Option.fromUndefinedOr(placeOf(input.cursor, byWords)).pipe(
								Option.map((after) => ({ after, meaning: false })),
								Option.orElse(() =>
									meaning === undefined
										? Option.none()
										: Option.map(
												Option.fromUndefinedOr(
													placeOf(input.cursor ?? "", byMeaning),
												),
												(after) => ({ after, meaning: true }),
											),
								),
								Option.getOrUndefined,
							) ?? null);
				if (continued === null) {
					return unavailable(refused.cursor.reason, refused.cursor.next);
				}
				const embedded: Embedded =
					continued?.meaning === false || meaning === undefined
						? { vectors: null }
						: yield* embeddedBy(meaning, [query ?? ""], MEMORY).pipe(
								Effect.provideService(JournalStore, caller.context.store),
							);
				const vector = embedded.vectors?.vectors[0];
				if (continued?.meaning === true && vector === undefined) {
					return unavailable(
						refused.unembedded.reason,
						refused.unembedded.next,
					);
				}
				const after = continued?.after;
				const model = embedded.vectors?.model;
				const { found, more } = yield* (
					meaning !== undefined && vector !== undefined && model !== undefined
						? Effect.gen(function* () {
								const words = yield* memory.search({
									...asked,
									after: undefined,
									k: CANDIDATES,
								});
								const near = yield* meaning.nearest({
									agents,
									party: caller.party,
									from,
									to,
									k: CANDIDATES,
									vector,
									model,
								});
								return {
									more: words.length >= CANDIDATES,
									found: fused([words, near], keyOfPlace)
										.map(({ item, score }) => ({
											...item,
											place: { ...item.place, rank: score },
										}))
										.sort((a, b) => placeOrder(b.place, a.place))
										.filter(
											(each) =>
												after === undefined ||
												placeOrder(each.place, after) < 0,
										)
										.slice(0, k + 1),
								};
							})
						: Effect.map(
								memory.search({ ...asked, after, k: k + 1 }),
								(found) => ({
									more: false,
									found,
								}),
							)
				).pipe(Effect.provideService(JournalStore, caller.context.store));
				const searchedByMeaning = vector !== undefined;
				const page = found.slice(0, k);
				const last = page.at(-1);
				const output = {
					searched: MEMORY.recall.searched(
						from,
						to,
						query,
						searchedByMeaning,
						embedded.unheld,
						more,
					),
					found: page.map(({ day, by, text }) => ({
						day,
						by,
						text: cut(text, SAID_CHARACTERS),
					})),
					...(found.length > k && last !== undefined
						? {
								cursor: cursorOf(
									searchedByMeaning ? byMeaning : byWords,
									last.place,
								),
							}
						: {}),
				};
				return embedded.cost === undefined
					? output
					: answered(output, { cost: embedded.cost });
			}),
	});
	if (memory.notes === false) return [recall];
	const note = tool({
		name: AGENT_TYPE_NOTE,
		description: MEMORY.note.description,
		input: NoteInput,
		approval: false,
		run: ({ text }) =>
			Effect.gen(function* () {
				const caller = yield* memoryCaller;
				if (caller === undefined) {
					return unavailable(refused.nobody.reason, refused.nobody.next);
				}
				if (text.trim() === "") {
					return unavailable(refused.empty.reason, refused.empty.next);
				}
				if ([...text].length > NOTE_CHARACTERS) {
					const { reason, next } = refused.long(NOTE_CHARACTERS);
					return unavailable(reason, next);
				}
				const { at } = caller.context.cursor;
				const flow = caller.context.id;
				const key = {
					agent: memoryAt(caller.agent, flow),
					party: caller.party,
					day: dayAt(at),
				};
				const days = yield* Effect.forEach(memoriesOf(caller.agent), (agent) =>
					memory.dayOf(caller.context.store, { ...key, agent }),
				);
				if (days.flatMap(({ day }) => day.notes).length >= NOTES_A_DAY) {
					const { reason, next } = refused.full(NOTES_A_DAY);
					return unavailable(reason, next);
				}
				const embedded = yield* embeddedBy(memory.meaning, [text], MEMORY).pipe(
					Effect.provideService(JournalStore, caller.context.store),
				);
				const kept = {
					text,
					at: new Date(at).toISOString(),
					flow,
				};
				yield* (
					memory.meaning === undefined
						? memory.note(key, kept)
						: memory.note(key, kept, embedded.vectors)
				).pipe(Effect.provideService(JournalStore, caller.context.store));
				const answer =
					embedded.unheld === undefined
						? MEMORY.note.kept
						: MEMORY.unheld.kept(embedded.unheld);
				return embedded.cost === undefined
					? answer
					: answered(answer, { cost: embedded.cost });
			}),
	});
	return [recall, note];
};

const Access = Schema.Struct({
	name: Schema.String,
	input: Schema.Unknown,
	why: Schema.String,
	notify: Schema.optional(Schema.Array(Schema.String)),
	escalate: Schema.optional(Schema.Boolean),
});

interface Delegation {
	readonly agent: string;
	readonly task: string;
}

const mayDelegateTo = (
	agent: string,
	self: string,
	delegates: readonly string[],
): boolean => agent !== self && delegates.includes(agent);

interface Kit {
	readonly tools: readonly AnyTool[];
	readonly pages: ReadonlyMap<string, AgentTypePage>;
	readonly words: AgentTypeWords;
	readonly agent: AgentTypeAgent<AgentState>;
	readonly models: Readonly<Record<string, Model<unknown>>>;
}

const lastOf = (
	messages: readonly ModelMessage[],
	most: number | typeof NONE,
): ModelMessage[] => {
	if (most === NONE) return [...messages];
	if (most <= 0) return [];
	let from = messages.length;
	for (let counted = 0; from > 0 && counted < most; ) {
		from -= 1;
		if (!isTold(messages[from] as ModelMessage)) counted += 1;
	}
	while (from > 0 && isTold(messages[from - 1] as ModelMessage)) from -= 1;
	return messages.slice(from);
};

const noted = (text: string): ModelMessage => ({
	role: "model",
	parts: [{ type: "text", text }],
});

type Told = Extract<ModelMessage, { role: "user" }> & { readonly told: true };

const toldMessage = (text: string): Told => ({
	role: "user",
	text,
	told: true,
});

const isTold = (message: ModelMessage): boolean =>
	"told" in message && message.told === true;

const whereOf = (message: AgentTypeMessage): Where | undefined => {
	const { from } = message as { readonly from?: unknown };
	if (typeof from !== "object" || from === null) return undefined;
	const { page, entity } = from as { page?: unknown; entity?: unknown };
	if (typeof page !== "string") return undefined;
	return typeof entity === "string" ? { page, entity } : { page };
};

const toldOf = (where: Where, kit: Kit) =>
	Effect.gen(function* () {
		const { page: PAGE } = kit.words;
		const page = kit.pages.get(where.page);
		if (page === undefined) return { result: PAGE.undeclared };
		const { cut } = yield* FlowContext;
		const here = kit.tools
			.map((each) => each.name)
			.filter(
				(name) =>
					page.tools.includes(name) &&
					(cut === undefined || cut.includes(name)),
			);
		return {
			result: `${PAGE.at(page.name, where.entity, page.reads[0])} ${PAGE.tools(here)}`,
		};
	});

const refusalsOn = (
	where: Where | undefined,
	kit: Kit,
): ((tool: string) => Refusal | undefined) | undefined => {
	if (where === undefined) return undefined;
	const { pages } = kit;
	const { offPage: OFF_PAGE } = kit.words;
	const page = pages.get(where.page);
	return (tool) =>
		page?.tools.includes(tool)
			? undefined
			: {
					reason: OFF_PAGE.reason(tool, page?.name),
					next: OFF_PAGE.next(
						tool,
						[...pages.values()]
							.filter((each) => each.tools.includes(tool))
							.map((each) => each.name)
							.sort(),
					),
				};
};

const atItsParty = (id: string, agent: string): boolean =>
	agentAt(id) === agentParty(agent);

const configure = (input: AgentTypeInput, kit: Kit, several: boolean) =>
	Effect.gen(function* () {
		if (input.configuration !== undefined) {
			return { result: input.configuration };
		}
		const { store, id, cut } = yield* FlowContext;
		if (cut !== undefined && !cut.includes(AGENT_TYPE_ACCESS)) {
			return yield* Effect.fail(
				new Error(
					`${id} was started with a cut leaving out ${AGENT_TYPE_ACCESS}, the one way its agent asks for a call that needs a person; next: start it with agentTypeCut(<the agent's tools>)`,
				),
			);
		}
		if (!several && partyKindOf(flowParty(id)) === "agent") {
			return yield* Effect.fail(
				new Error(
					`${id} is the party id of another agent than ${input.agent}; next: start it at ${agentParty(input.agent)}, or at a conversation's id`,
				),
			);
		}
		const { state, seq } = yield* kit.agent.stateOf(store, input.agent);
		const reads = [kit.agent.entityId(input.agent)];
		const standing = kit.agent.standingOf(state, Object.keys(kit.models));
		if (standing !== "usable") {
			return yield* Effect.fail(
				new Error(
					standing === "unmodelled"
						? `agent ${input.agent} is unmodelled: it names the model ${state.model}, which backend/src/providers/models/models.ts does not hold`
						: `agent ${input.agent} is ${standing}`,
				),
			);
		}
		const configuration: AgentTypeConfiguration = {
			persona: state.persona,
			model: state.model,
			tools: state.tools,
			delegates: state.delegates,
			responsibilities: state.responsibilities,
			seq,
		};
		return { result: configuration, reads };
	});

const instructionsOf = (
	configuration: AgentTypeConfiguration,
	summary: string | undefined,
	{ summary: SUMMARY }: AgentTypeWords,
): string => {
	const persona =
		configuration.responsibilities === null
			? configuration.persona
			: `${configuration.persona}\n\nYour responsibilities: ${configuration.responsibilities}`;
	return summary === undefined
		? persona
		: `${persona}\n\n${SUMMARY.shown(summary)}`;
};

const textOf = (turns: Turns): string | undefined => {
	const last = turns.answers.at(-1);
	return last?.type === "model_answered" ? last.text : undefined;
};

const modelOf = (kit: Kit) =>
	routed({
		models: kit.models,
		rule: ({ hint }) => ({
			model: hint.model ?? "",
			reason: `configured by ${kit.agent.entityId(hint.agent ?? "")} at seq ${hint.seq}`,
		}),
	});

const VERSION = "11";

const REPLY = service({
	name: "reply",
	description:
		"Sends a person or an outside party the agent's answer to its message.",
	input: Schema.Struct({ to: Schema.String, text: Schema.String }),
	run: ({ to, text }) =>
		Effect.orDie(stageMessage(to as Recipient, "message", { text })),
});

const PASSED = {
	unread: {
		result: "passed over: its payload is no message the agent type reads",
	},
	nobody: {
		result:
			"passed over: no party sent it, and acting for the sender each memory is a sender's",
	},
	stranger: {
		result: "passed over: a conversation takes its starter's messages alone",
	},
	unowned: {
		result:
			"passed over: it carries files and no party sent it, so they are no one's to read",
	},
} as const;

const answerable = (
	party: PartyId | undefined,
): party is `user:${string}` | `outside:${string}` => {
	const kind = partyKindOf(party);
	return kind === "user" || kind === "outside";
};

const SUMMARY_STEP = "summary";

const Answered = Schema.Struct({
	request: Schema.String,
	granted: Schema.Boolean,
});

const Renewal = Schema.Struct({ without: Schema.String });

type Called = Parameters<typeof NOTES.called>[0];

const asJson = (value: unknown): Schema.Json =>
	JSON.parse(JSON.stringify(value ?? null));

const requested = (answers: Turns["answers"]): boolean =>
	answers.some(
		(answer) =>
			answer.type === "tool_requested" ||
			(answer.type === "tools_called" &&
				answer.calls.some((call) => call.type === "tool_requested")),
	);

type Read = {
	readonly state: RequestState;
	readonly request: string;
	readonly call: { readonly name: string; readonly input: unknown };
	readonly for: string;
	readonly reason: string;
} | null;

const REFUSED: ReadonlySet<RequestState> = new Set(["declined", "withdrawn"]);

const readRequest = (payload: unknown) =>
	Effect.gen(function* () {
		const { store, journal } = yield* FlowContext;
		const { request } = payload as { readonly request?: unknown };
		const unknown: { result: Read } = { result: null };
		if (
			typeof request !== "string" ||
			!requestIdsOf(journal.facts).includes(request)
		) {
			return unknown;
		}
		const read = requestOf(yield* Effect.orDie(store.load(request)));
		if (read === undefined) return unknown;
		const answer: Read = {
			state: read.state,
			request,
			call: read.opened.call,
			for: read.opened.for,
			reason: read.state === "declined" ? (read.reason ?? "") : "",
		};
		return { result: answer, whose: personIn(read.opened.for) };
	});

const openOf = (party: PartyId | undefined) =>
	Effect.gen(function* () {
		const { store, journal } = yield* FlowContext;
		const standing = yield* Effect.orDie(
			standingRequests(store, journal.facts),
		);
		return {
			result: standing
				.filter(
					({ request }) =>
						ANSWERABLE.has(request.state) && request.opened.for === party,
				)
				.map(({ request }) => request.opened.call),
			whose: personIn(party),
		};
	});

const sameCall = (
	a: { readonly name: string; readonly input: unknown },
	b: { readonly name: string; readonly input: unknown },
): boolean =>
	a.name === b.name && isDeepStrictEqual(asJson(a.input), asJson(b.input));

const askedEarlierInReply = (
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: unknown }>,
	id: string,
	call: { readonly name: string; readonly input: unknown },
): boolean => {
	for (let at = facts.length - 1; at >= 0; at -= 1) {
		const fact = facts[at] as (typeof facts)[number];
		if (fact.kind !== "step_completed") continue;
		const { result } = fact.payload as { readonly result?: unknown };
		const { type, calls } = (result ?? {}) as {
			readonly type?: unknown;
			readonly calls?: ReadonlyArray<{
				readonly name: string;
				readonly input: unknown;
				readonly id: string;
			}>;
		};
		if (type !== "tools_chosen" || calls === undefined) continue;
		const here = calls.findIndex((each) => each.id === id);
		if (here === -1) continue;
		return calls.slice(0, here).some((each) => {
			if (each.name !== AGENT_TYPE_ACCESS) return false;
			const given = each.input as {
				readonly name?: unknown;
				readonly input?: unknown;
			};
			return (
				typeof given?.name === "string" &&
				sameCall({ name: given.name, input: given.input }, call)
			);
		});
	}
	return false;
};

const DAY_STEP = "day";

export interface AgentTypeDefinition
	extends OfferedFlow<AgentTypeInput, unknown, unknown> {
	readonly approvers: Approvers;
	readonly unsaid: (step: string) => boolean;
}

const stated = (definition: object): Partial<AgentTypeDefinition> => definition;

const unsaid = (step: string): boolean =>
	[SUMMARY_STEP, DAY_STEP].includes(nameIn(step));

export const unsaidOf = (definition: object): ((step: string) => boolean) =>
	stated(definition).unsaid ?? (() => false);

export const approversOf = (definition: object): Approvers | undefined =>
	stated(definition).approvers;

export const agentType = <
	S extends AgentState,
	P extends AgentTypePage,
	I,
	T extends TalkInput,
	R extends ServiceNeeds,
>(
	name: string,
	options: AgentTypeOptions<S, P, I, T, R>,
): AgentTypeDefinition => {
	const { limits, turns: CALLS, answers, actsFor } = options;
	if (
		options.tools.some(
			(each) => each.name === DELEGATE && each.approval !== true,
		)
	) {
		throw new Error(
			`agent type ${name}: its tool ${DELEGATE} is not marked approval: true, so no delegation would be asked for or start; next: mark it approval: true`,
		);
	}
	if (actsFor !== "sender" && actsFor !== "itself") {
		throw new Error(
			`agent type ${name}: actsFor is ${JSON.stringify(actsFor)}; next: say for whom its agent acts, "sender" or "itself"`,
		);
	}
	const { memory } = options;
	for (const [switched, value] of [
		["recall", memory?.recall],
		["earlier", memory?.earlier],
		["trail", memory?.trail],
		["notes", memory?.notes],
	] as const) {
		const most = MEMORY_MOST[switched];
		if (
			memory !== undefined &&
			(switched === "earlier" || value !== false) &&
			(!Number.isInteger(value) ||
				(value as number) < 1 ||
				(value as number) > most)
		) {
			throw new Error(
				`agent type ${name}: memory's ${switched} is ${JSON.stringify(value)}; next: give a whole number from 1 to ${most}${switched === "earlier" ? "" : ", or false to keep and show none"}`,
			);
		}
	}
	if (
		memory !== undefined &&
		memory.recall === false &&
		memory.notes !== false
	) {
		throw new Error(
			`agent type ${name}: memory's notes are ${memory.notes} with recall false, and a note is memory across conversations, which recall off keeps from crossing; next: turn recall on, or notes to false`,
		);
	}
	const words: AgentTypeWords = { ...WORDS, ...options.words };
	const {
		sender: SENDER,
		notes: NOTES,
		requests: REQUESTS,
		summary: SUMMARY,
		memory: MEMORY,
	} = words;
	const TOOLS = options.tools.map(gatedTool);
	const kit: Kit = {
		tools: TOOLS,
		pages: options.pages,
		words,
		agent: options.agent as unknown as AgentTypeAgent<AgentState>,
		models: options.models,
	};
	const REMEMBERING = memoryTools(memory, words);
	const MEMORY_OFFERED: ReadonlySet<string> = new Set(
		REMEMBERING.map((each) => each.name),
	);
	for (const [own, whose, off] of [
		[AGENT_TYPE_ACCESS, "the tool every agent type offers", undefined],
		[AGENT_TYPE_RECALL, "the tool memory's recall offers", "recall"],
		[AGENT_TYPE_NOTE, "the tool memory's notes offers", "notes"],
	] as const) {
		if (
			(own === AGENT_TYPE_ACCESS || MEMORY_OFFERED.has(own)) &&
			TOOLS.some((each) => each.name === own)
		) {
			throw new Error(
				`agent type ${name}: one of its tools is named ${own}, ${whose}; next: give your tool another name${off === undefined ? "" : `, or turn memory's ${off} off`}`,
			);
		}
	}
	const OFFERED: readonly AnyTool[] = [
		...TOOLS,
		...REMEMBERING,
		tool({
			name: AGENT_TYPE_ACCESS,
			description: REQUESTS.access.description,
			input: Access,
			approval: true,
			run: () =>
				Effect.succeed(
					unavailable(REQUESTS.access.ran.reason, REQUESTS.access.ran.next),
				),
		}),
	];
	const withPages = Effect.provideService(options.destinations, options.pages);
	const approvers: Approvers =
		options.approvers ??
		((call, party) =>
			partyKindOf(party as PartyId) === "user"
				? Effect.succeed([party as RequestAddress])
				: Effect.fail(REQUESTS.nobody(call.name)));
	const escalation: Escalation = options.escalation ?? {};
	for (const [tool, path] of Object.entries(escalation)) {
		const wrong = !TOOLS.some((each) => each.name === tool)
			? `its escalation names ${tool}, none of its tools; next: state a path by one of its tools' names`
			: path.length === 0
				? `the escalation path of ${tool} has no rung; next: name its rungs in order, or remove it`
				: undefined;
		if (wrong !== undefined) throw new Error(`agent type ${name}: ${wrong}`);
	}
	const {
		BUDGET,
		SUMMARY_BUDGET,
		SEGMENTS,
		TURNS,
		RECENT,
		MESSAGE_WITHIN,
		REPLY_WITHIN,
		DELEGATIONS,
		OUTPUT_TOKENS,
		MAX_ASK_FILE_BYTES,
	} = limits;
	if (
		MAX_ASK_FILE_BYTES !== NONE &&
		!(Number.isSafeInteger(MAX_ASK_FILE_BYTES) && MAX_ASK_FILE_BYTES >= 0)
	) {
		throw new Error(
			`agent type ${name}: MAX_ASK_FILE_BYTES is ${MAX_ASK_FILE_BYTES}, no whole number of bytes of at least 0; next: set it to one, or NONE: as generated, in backend/src/modules/Journal/limits.ts`,
		);
	}
	const unaskable =
		askProblem(`agent type ${name}`, { turns: CALLS }) ??
		askProblem(
			`agent type ${name}'s TURNS`,
			TURNS === NONE ? {} : { turns: TURNS },
		) ??
		askProblem(`agent type ${name}'s SUMMARY_BUDGET`, {
			budget: { spent: 0, most: SUMMARY_BUDGET },
		}) ??
		askProblem(`agent type ${name}'s OUTPUT_TOKENS`, {
			maxOutputTokens: OUTPUT_TOKENS,
		});
	if (unaskable !== undefined) throw new Error(unaskable);
	const model = modelOf(kit);
	const remembers =
		memory === undefined
			? undefined
			: {
					trail: memory.trail,
					keep: service({
						name: "keep",
						description:
							"Keeps what a message said and which tools answering it called, on its party's memory of the day.",
						input: Schema.Struct({
							...MemoryKeyFields,
							flow: Schema.String,
							at: Schema.String,
							said: Schema.Array(
								Schema.Struct({
									by: Schema.Literals(["person", "agent"]),
									text: Schema.String,
								}),
							),
							calls: Schema.Array(
								Schema.Struct({
									tool: Schema.String,
									input: Schema.Json,
									outcome: Schema.Literals([
										"ran",
										"unavailable",
										"refused",
										"requested",
									]),
								}),
							),
						}),
						run: ({ agent, party, day, ...kept }) =>
							Effect.gen(function* () {
								const key = { agent: memoryAt(agent, kept.flow), party, day };
								const texts = kept.said.map((each) => each.text);
								if (memory.meaning === undefined || texts.length === 0) {
									return yield* memory.keep(key, kept);
								}
								const { vectors, cost, unheld } = yield* embeddedBy(
									memory.meaning,
									texts,
									words.memory,
								);
								if (cost !== undefined) yield* spend(cost);
								yield* memory.keep(key, kept, vectors);
								return unheld === undefined
									? undefined
									: words.memory.unheld.kept(unheld);
							}),
					}),
					summarise: service({
						name: "summarise",
						description: "Keeps the summary of a party's memory of a day.",
						input: Schema.Struct({
							...MemoryKeyFields,
							summary: Schema.String,
						}),
						run: ({ summary, ...key }) => memory.summarise(key, summary),
					}),
				};
	const recallOf = (key: MemoryKey, here: string) =>
		Effect.gen(function* () {
			if (memory === undefined) return { result: null };
			const { recall, earlier, trail, notes } = memory;
			if (recall === false && trail === false) return { result: null };
			const { store } = yield* FlowContext;
			const reads: string[] = [];
			const read = (day: string) =>
				Effect.forEach(memoriesOf(key.agent), (agent) =>
					Effect.map(memory.dayOf(store, { ...key, agent, day }), (held) => {
						reads.push(held.entity);
						return { ...held.day, agent };
					}),
				);
			const days: Array<Recalled["days"][number]> = [];
			const kept: MemoryNote[] = [];
			const today = Date.parse(`${key.day}T00:00:00Z`);
			for (let back = recall === false ? 0 : recall; back >= 1; back -= 1) {
				const day = dayAt(today - back * DAY);
				const held = yield* read(day);
				kept.push(...oldestFirst(held.map((each) => each.notes)));
				for (const { agent, summary, said } of held) {
					if (summary !== null) {
						days.push({
							day,
							agent,
							summary: cut(summary, SUMMARY_CHARACTERS),
							said: [],
						});
					} else if (said.length > 0) {
						days.push({
							day,
							agent,
							summary: null,
							said: said.slice(-DAY_MESSAGES).map(({ by, text }) => ({
								by,
								text: cut(text, SAID_CHARACTERS),
							})),
						});
					}
				}
			}
			const todays = yield* read(key.day);
			kept.push(...oldestFirst(todays.map((each) => each.notes)));
			const inHand = conversationOf(here);
			const crosses = (flow: string) => conversationOf(flow) !== inHand;
			const calls =
				trail === false
					? []
					: oldestFirst(todays.map((each) => each.calls))
							.filter(({ flow }) => recall !== false || !crosses(flow))
							.slice(-trail);
			const elsewhere =
				recall === false
					? []
					: oldestFirst(todays.map((each) => each.said)).filter(({ flow }) =>
							crosses(flow),
						);
			const words = elsewhere
				.slice(-earlier)
				.map(({ by, text }) => ({ by, text: cut(text, SAID_CHARACTERS) }));
			const result: Recalled | null = {
				day: key.day,
				recall,
				earlier,
				trail,
				days,
				today: words,
				left: elsewhere.length - words.length,
				calls,
				notes,
				noted:
					notes === false
						? []
						: kept.slice(-notes).map((note) => ({
								...note,
								text: cut(note.text, NOTE_CHARACTERS),
							})),
			};
			return { result, reads, whose: personIn(key.party) };
		});
	const talks = (agent: string) =>
		inStep(kit.agent.talk, { id: agent }, kit.agent.roleOf);
	const roleOfAgent = (store: Store, id: string) =>
		Effect.map(kit.agent.stateOf(store, id), ({ state }) => state.role);
	const standing = (agent: string) =>
		Effect.gen(function* () {
			const { store } = yield* FlowContext;
			const { state } = yield* kit.agent.stateOf(store, agent);
			const now = kit.agent.standingOf(state, Object.keys(kit.models));
			if (now !== "usable") {
				return yield* Effect.fail({
					reason: `agent ${agent} is ${now}`,
					next: "an admin configures it again, then retries it",
				} satisfies Refusal);
			}
		});
	const actingFor = (agent: string, sender: PartyId | undefined) => ({
		agent,
		acts: actsFor,
		roleOf: roleOfAgent,
		sender,
	});
	const version = [
		VERSION,
		...(actsFor === "sender" ? [] : [actsFor]),
		...(memory === undefined ? [] : ["memory"]),
	].join("-");
	const requestFor =
		(
			party: PartyId | undefined,
			self: string,
			delegates: readonly string[],
			where: Where | undefined,
			delegating: (agent: string) => Refusal | undefined,
		) =>
		(call: RequestedCall) =>
			Effect.gen(function* () {
				const { store, journal } = yield* FlowContext;
				if (call.name !== AGENT_TYPE_ACCESS) {
					return yield* Effect.fail(REQUESTS.direct(call.name));
				}
				const given = call.input as typeof Access.Type;
				if (MEMORY_OFFERED.has(given.name)) {
					return yield* Effect.fail(MEMORY.refused.asked(given.name));
				}
				const listed = (yield* listedTools(OFFERED)).find(
					(each) => each.name === given.name && each.name !== AGENT_TYPE_ACCESS,
				);
				if (listed === undefined) {
					return yield* Effect.fail(REQUESTS.unlisted(given.name));
				}
				const off = refusalsOn(where, kit)?.(given.name);
				if (off !== undefined) return yield* Effect.fail(off);
				const decoded = yield* Effect.result(
					Schema.decodeUnknownEffect(listed.input)(given.input),
				);
				if (decoded._tag === "Failure") {
					return yield* Effect.fail({
						reason: decoded.failure.message,
						next: `ask again with an input ${given.name} takes`,
					});
				}
				const asked = { name: given.name, input: given.input };
				if (asked.name === DELEGATE) {
					const { agent } = asked.input as Delegation;
					if (!mayDelegateTo(agent, self, delegates)) {
						return yield* Effect.fail({
							reason: NOTES.unnamed(agent),
							next: "delegate only to an agent you may delegate to",
						});
					}
					const refused = delegating(agent);
					if (refused !== undefined) return yield* Effect.fail(refused);
				}
				if (party === undefined) {
					return yield* Effect.fail(REQUESTS.nobody(asked.name));
				}
				const standing = yield* Effect.orDie(
					standingRequests(store, journal.facts),
				);
				const open = standing.find(
					({ request }) =>
						request.opened.for === party &&
						request.opened.call.name === asked.name &&
						isDeepStrictEqual(
							asJson(request.opened.call.input),
							asJson(asked.input),
						),
				);
				const may =
					open?.request.opened.may ??
					(yield* approvers(asked, party).pipe(
						Effect.provideService(JournalStore, store),
					));
				const addresses: ReadonlyArray<string> = may;
				const roleIn = (id: string) =>
					kit.agent.roleOf(id).pipe(Effect.provideService(JournalStore, store));
				const peopleOf = (
					address: string,
				): Effect.Effect<ReadonlyArray<`user:${string}`> | undefined> =>
					Effect.gen(function* () {
						if (address === ALL) {
							const each = yield* Effect.forEach(may, peopleOf);
							return each.flatMap((people) => people ?? []);
						}
						const id = userOf(address);
						if (id !== undefined) {
							return mayAnswer(may, id, yield* roleIn(id))
								? [userParty(id)]
								: undefined;
						}
						if (!address.startsWith(ROLE) || !addresses.includes(address)) {
							return undefined;
						}
						const held = yield* kit.agent
							.holdersOf(address.slice(ROLE.length), MOST_REQUEST_PEOPLE + 1)
							.pipe(Effect.provideService(JournalStore, store));
						return held.map((each) => userParty(each));
					});
				const path = escalation[asked.name];
				const named = [...new Set(given.notify ?? [])];
				if (path === undefined && given.escalate === true) {
					return yield* Effect.fail(REQUESTS.pathless(asked.name));
				}
				const stray = path?.find(
					(rung) => userOf(rung) === undefined && !addresses.includes(rung),
				);
				if (path !== undefined && stray !== undefined) {
					return yield* Effect.fail(
						REQUESTS.misstated(asked.name, path, stray),
					);
				}
				if (
					path !== undefined &&
					given.escalate === true &&
					askedEarlierInReply(journal.facts, call.id, asked)
				) {
					return yield* Effect.fail(REQUESTS.once(asked.name));
				}
				if (
					path !== undefined &&
					(named.length > 0 || (open !== undefined && given.escalate !== true))
				) {
					return yield* Effect.fail(REQUESTS.pathed(asked.name, path));
				}
				if (named.length > MOST_REQUEST_PEOPLE) {
					return yield* Effect.fail(REQUESTS.crowded(MOST_REQUEST_PEOPLE));
				}
				const notified = open?.request.notified ?? [];
				const notify = new Set<`user:${string}`>();
				if (path === undefined) {
					for (const each of named) {
						const people = yield* peopleOf(each);
						if (people === undefined) {
							return yield* Effect.fail(REQUESTS.unnotifiable(each, may));
						}
						for (const person of people) notify.add(person);
					}
				} else {
					for (const rung of path) {
						const fresh = ((yield* peopleOf(rung)) ?? []).filter(
							(each) => !notified.includes(each),
						);
						for (const person of fresh) notify.add(person);
						if (fresh.length > 0) break;
					}
				}
				if (notify.size > MOST_REQUEST_PEOPLE) {
					return yield* Effect.fail(REQUESTS.crowded(MOST_REQUEST_PEOPLE));
				}
				if (open !== undefined) {
					const fresh = [...notify].filter((each) => !notified.includes(each));
					if (fresh.length === 0) {
						return yield* Effect.fail(
							path === undefined
								? REQUESTS.again
								: REQUESTS.top(asked.name, path),
						);
					}
					return { request: open.id, notify: fresh };
				}
				const asking = userOf(party);
				const forMayAnswer =
					asking !== undefined && mayAnswer(may, asking, yield* roleIn(asking));
				return {
					call: asked,
					for: party,
					may,
					why: given.why,
					notify: [...notify],
					forMayAnswer,
				};
			});
	const defined: OfferedFlow<AgentTypeInput, unknown, unknown> = priced(
		offer(
			flow(
				name,
				(input, { waitFor }) =>
					Effect.gen(function* () {
						const { id, by: starter } = yield* FlowContext;
						const several = atItsParty(id, input.agent);
						const configuration = yield* step(
							"configure",
							configure(input, kit, several),
							{
								attempts: 1,
								final: true,
							},
						);
						const instructions = instructionsOf(
							configuration,
							input.summary,
							words,
						);
						const hint = {
							model: configuration.model,
							agent: input.agent,
							seq: String(configuration.seq),
						};
						const ran = (request: string, key: number, party: PartyId) =>
							runGranted("request", request, { key, tools: OFFERED }).pipe(
								withPages,
								Effect.provideService(Acting, actingFor(input.agent, party)),
							);
						if (input.task !== undefined) {
							const told: ModelMessage[] = [{ role: "user", text: input.task }];
							const request = requestFor(
								starter,
								input.agent,
								configuration.delegates,
								undefined,
								() => REQUESTS.further,
							);
							const unremembered = (name: string) =>
								MEMORY_OFFERED.has(name) ? MEMORY.refused.task : undefined;
							const whose = personIn(starter);
							let asked = yield* askUntil("task", model, {
								whose,
								instructions,
								messages: [...told],
								tools: OFFERED,
								refuse: unremembered,
								turns: CALLS,
								maxOutputTokens: OUTPUT_TOKENS,
								hint,
								request,
							});
							for (let k = 1; requested(asked.answers); k += 1) {
								const text = textOf(asked);
								if (text !== undefined) told.push(noted(text));
								const woke = yield* waitFor(REQUEST_WAIT, {
									within: REPLY_WITHIN,
								});
								if ("timedOut" in woke) break;
								const read = yield* step("request", readRequest(woke.payload), {
									key: k,
								});
								if (
									read !== null &&
									REQUEST_MOVES.request_ran.from.includes(read.state) &&
									read.call.name !== DELEGATE
								) {
									const answer = yield* ran(
										read.request,
										k,
										read.for as PartyId,
									);
									told.push(noted(NOTES.called(answer as Called)));
								} else if (read !== null && REFUSED.has(read.state)) {
									told.push(noted(NOTES.declined(read.call.name, read.reason)));
								} else {
									continue;
								}
								asked = yield* askUntil("again", model, {
									key: k,
									whose,
									instructions,
									messages: [...told],
									tools: OFFERED,
									refuse: unremembered,
									turns: CALLS,
									maxOutputTokens: OUTPUT_TOKENS,
									hint,
									request,
								});
							}
							const text = textOf(asked);
							return text === undefined
								? { agent: input.agent }
								: ({ agent: input.agent, text } satisfies AgentTypeReply);
						}
						const apart = several && actsFor === "sender";
						const heard = new Map<string, ModelMessage[]>(
							apart
								? (input.heard ?? []).map(([party, said]) => [party, [...said]])
								: [["", [...(input.recent ?? [])]]],
						);
						const spoke = new Set<string>();
						let messages: ModelMessage[] = heard.get("") ?? [];
						const note = (text: string) => messages.push(noted(text));
						const noteTo = (party: string, text: string) => {
							const key = apart ? party : "";
							const said = heard.get(key) ?? [];
							heard.set(key, said);
							if (apart) spoke.add(key);
							said.push(noted(text));
						};
						let delegations = input.delegations ?? 0;
						const { journal } = yield* FlowContext;
						const starts = journal.facts.filter(
							(fact) => fact.kind === "flow_started",
						);
						let asking = requestIdsOf(starts).length > 0;
						const before = input.turned ?? 0;
						let renewal:
							| { readonly without: string; readonly turned: number }
							| undefined;
						for (
							let turn = 1;
							TURNS === NONE || before + turn <= TURNS;
							turn += 1
						) {
							const next = yield* waitFor("message", {
								or: several
									? ["end", REQUEST_WAIT, RENEW_WAIT]
									: ["end", REQUEST_WAIT],
								within: several ? NONE : MESSAGE_WITHIN,
							}).pipe(
								Effect.catchTag("PayloadUnread", () =>
									Effect.succeed({ passed: PASSED.unread }),
								),
							);
							if ("passed" in next) {
								yield* step("passed", Effect.succeed(next.passed), {
									key: turn,
								});
								continue;
							}
							if ("timedOut" in next) {
								return {
									agent: input.agent,
									ended: "idle",
								} satisfies AgentTypeEnded;
							}
							if (next.took === "end") {
								return {
									agent: input.agent,
									ended: "end",
								} satisfies AgentTypeEnded;
							}
							if (next.took === RENEW_WAIT) {
								renewal = { ...next.payload, turned: before + turn - 1 };
								break;
							}
							if (next.took === REQUEST_WAIT) {
								const read = yield* step("request", readRequest(next.payload), {
									key: turn,
								});
								if (read !== null && REFUSED.has(read.state)) {
									noteTo(read.for, NOTES.declined(read.call.name, read.reason));
								}
								if (
									read === null ||
									!REQUEST_MOVES.request_ran.from.includes(read.state)
								) {
									continue;
								}
								const party = read.for as PartyId;
								const answer = yield* ran(read.request, turn, party);
								if (remembers !== undefined && answerable(party)) {
									const at = yield* now();
									yield* step(
										"kept",
										remembers.trail === false
											? Effect.succeed({ result: null })
											: inStep(remembers.keep, {
													agent: input.agent,
													party,
													day: dayAt(at),
													flow: id,
													at: new Date(at).toISOString(),
													said: [],
													calls: callsOf([answer]),
												}),
										{ key: turn },
									);
								}
								if (
									read.call.name !== DELEGATE ||
									answer.type !== "tool_called"
								) {
									noteTo(party, NOTES.called(answer as Called));
									continue;
								}
								const { agent, task } = read.call.input as Delegation;
								if (DELEGATIONS !== NONE && delegations >= DELEGATIONS) {
									noteTo(
										party,
										yield* step(
											"refuse",
											Effect.succeed({
												result: NOTES.capped(agent, DELEGATIONS),
											}),
											{ key: turn },
										),
									);
									continue;
								}
								const child = yield* step(
									"delegate",
									Effect.gen(function* () {
										const { id } = yield* FlowContext;
										const reads = [kit.agent.entityId(agent)];
										const talked = yield* Effect.result(talks(agent));
										if (talked._tag === "Failure") return { result: "", reads };
										const at = childOf(id, turn);
										yield* started(
											defined,
											at,
											{ id: input.id, agent, task },
											{ by: party, cut: agentTypeCut(talked.success.result) },
										);
										return { result: at, reads };
									}),
									{ key: turn },
								);
								if (child === "") {
									noteTo(party, NOTES.unknown(agent));
									continue;
								}
								delegations += 1;
								const reply = yield* waitFor("reply", {
									from: child,
									within: REPLY_WITHIN,
								});
								const result =
									"ended" in reply && reply.ended === "completed"
										? reply.result
										: undefined;
								noteTo(
									party,
									"timedOut" in reply
										? NOTES.late(agent)
										: Schema.is(AgentTypeReply)(result)
											? NOTES.answered(agent, result.text)
											: NOTES.unanswered(agent),
								);
								continue;
							}
							const sender = next.from ?? (several ? undefined : starter);
							const owner = next.from;
							const files = next.payload.files ?? [];
							const passed =
								!several && sender !== starter
									? PASSED.stranger
									: apart && sender === undefined
										? PASSED.nobody
										: files.length > 0 && owner === undefined
											? PASSED.unowned
											: undefined;
							if (passed !== undefined) {
								yield* step("passed", Effect.succeed(passed), { key: turn });
								continue;
							}
							const party = apart && sender !== undefined ? sender : "";
							messages = heard.get(party) ?? [];
							heard.set(party, messages);
							spoke.add(party);
							const where = whereOf(next.payload);
							if (where !== undefined) {
								messages.push(
									toldMessage(
										yield* step("page", toldOf(where, kit), { key: turn }),
									),
								);
							}
							if (asking) {
								const open = yield* step("requests", openOf(sender), {
									key: turn,
								});
								if (open.length > 0) {
									messages.push(toldMessage(REQUESTS.open(open)));
								}
							}
							messages.push({
								role: "user",
								text:
									several && !apart
										? SENDER.said(sender, next.payload.text)
										: next.payload.text,
								...(files.length === 0 || owner === undefined
									? {}
									: {
											files: files.map(({ sha256, mediaType, size }) => ({
												by: owner,
												sha256,
												mediaType,
												size,
											})),
										}),
							});
							const remembered =
								remembers !== undefined && answerable(sender)
									? {
											...remembers,
											key: {
												agent: input.agent,
												party: sender,
												day: dayAt(yield* now()),
											},
										}
									: undefined;
							const recalled =
								remembered === undefined
									? null
									: yield* step("memory", recallOf(remembered.key, id), {
											key: turn,
										});
							const summaries: { day: string; summary: string }[] = [];
							for (const [k, each] of (recalled?.days ?? []).entries()) {
								if (each.summary !== null) {
									summaries.push({ day: each.day, summary: each.summary });
									continue;
								}
								if (remembered === undefined) continue;
								const day = yield* ask(DAY_STEP, model, {
									key: `${turn}-${k + 1}`,
									whose: personIn(sender),
									instructions: instructionsOf(configuration, NONE, words),
									maxOutputTokens: OUTPUT_TOKENS,
									messages: [
										...each.said.map(
											(said): ModelMessage =>
												said.by === "person"
													? { role: "user", text: said.text }
													: noted(said.text),
										),
										{ role: "user", text: MEMORY.summarise },
									],
									hint,
								});
								if (day.type === "ask_refused") {
									return {
										agent: input.agent,
										ended: day.reason,
									} satisfies AgentTypeEnded;
								}
								if (day.type !== "model_answered" || day.text.trim() === "") {
									continue;
								}
								const summary = cut(day.text, SUMMARY_CHARACTERS);
								yield* step(
									"summarised",
									inStep(remembered.summarise, {
										...remembered.key,
										agent: each.agent ?? remembered.key.agent,
										day: each.day,
										summary,
									}),
									{ key: `${turn}-${k + 1}` },
								);
								summaries.push({ day: each.day, summary });
							}
							const recollection = [
								...(summaries.length === 0 ? [] : [MEMORY.days(summaries)]),
								...(recalled === null || recalled.today.length === 0
									? []
									: [MEMORY.today(recalled.today, recalled.left)]),
								...(recalled === null || recalled.calls.length === 0
									? []
									: [MEMORY.trail(recalled.calls)]),
								...(recalled === null || (recalled.noted ?? []).length === 0
									? []
									: [MEMORY.notes(recalled.noted ?? [])]),
							].join("\n\n");
							const onPage = refusalsOn(where, kit);
							const sent = withinFiles(
								messages,
								MAX_ASK_FILE_BYTES,
								words.files,
							);
							const asked = yield* askUntil("turn", model, {
								key: turn,
								whose: personIn(sender),
								instructions,
								messages:
									recollection === ""
										? sent
										: [
												...sent.slice(0, -1),
												toldMessage(recollection),
												...sent.slice(-1),
											],
								tools: OFFERED,
								refuse: (name) =>
									name === AGENT_TYPE_ACCESS || MEMORY_OFFERED.has(name)
										? undefined
										: onPage?.(name),
								turns: CALLS,
								maxOutputTokens: OUTPUT_TOKENS,
								hint,
								request: requestFor(
									sender,
									input.agent,
									configuration.delegates,
									where,
									(agent) =>
										DELEGATIONS !== NONE && delegations >= DELEGATIONS
											? {
													reason: NOTES.capped(agent, DELEGATIONS),
													next: "answer it yourself",
												}
											: undefined,
								),
							}).pipe(
								withPages,
								Effect.provideService(Acting, actingFor(input.agent, sender)),
							);
							const last = asked.answers.at(-1);
							if (last?.type === "ask_refused") {
								return {
									agent: input.agent,
									ended: last.reason,
								} satisfies AgentTypeEnded;
							}
							if (requested(asked.answers)) asking = true;
							const text = textOf(asked);
							if (text !== undefined) note(text);
							if (several && text !== undefined && answerable(sender)) {
								yield* step("reply", inStep(REPLY, { to: sender, text }), {
									key: turn,
								});
							}
							if (remembered !== undefined && recalled !== null) {
								const said: MemorySaid[] =
									recalled.recall === false
										? []
										: [
												{ by: "person", text: next.payload.text },
												...(text === undefined
													? []
													: [{ by: "agent" as const, text }]),
											];
								yield* step(
									"kept",
									inStep(remembered.keep, {
										...remembered.key,
										flow: id,
										at: new Date(yield* now()).toISOString(),
										said,
										calls:
											recalled.trail === false ? [] : callsOf(asked.answers),
									}),
									{ key: turn },
								);
							}
						}
						const segment = input.segment ?? 1;
						if (!several && SEGMENTS !== NONE && segment >= SEGMENTS) {
							return {
								agent: input.agent,
								ended: "length",
							} satisfies AgentTypeEnded;
						}
						if (apart) {
							const parties =
								renewal === undefined
									? [...spoke]
									: [
											...[...heard.keys()].filter((each) => !spoke.has(each)),
											...spoke,
										]
											.filter((party) => userOf(party) !== renewal?.without)
											.slice(TURNS === NONE ? 0 : -TURNS);
							return yield* step(
								"close",
								continueAs(
									{
										id: input.id,
										agent: input.agent,
										configuration,
										segment: segment + 1,
										heard: parties.map(
											(party) =>
												[
													party,
													lastOf(heard.get(party) ?? [], RECENT),
												] as const,
										),
									} satisfies AgentTypeInput,
									{ whose: parties },
								),
							);
						}
						const spent = input.summarised ?? 0;
						const handing = { [SUMMARY_STEP]: spent };
						if (renewal !== undefined) {
							return yield* step(
								"close",
								continueAs(
									{
										id: input.id,
										agent: input.agent,
										configuration,
										summary: input.summary,
										recent: messages,
										segment: segment + 1,
										delegations,
										turned: renewal.turned,
									} satisfies AgentTypeInput,
									{ whose: [], handing },
								),
							);
						}
						const summarised = yield* ask(SUMMARY_STEP, model, {
							whose: several ? [] : personIn(starter),
							instructions,
							maxOutputTokens: OUTPUT_TOKENS,
							messages: [
								...withinFiles(messages, MAX_ASK_FILE_BYTES, words.files),
								{ role: "user", text: SUMMARY.ask },
							],
							hint,
							budget: { spent, most: SUMMARY_BUDGET },
						});
						if (summarised.type === "ask_refused") {
							return {
								agent: input.agent,
								ended: summarised.reason,
							} satisfies AgentTypeEnded;
						}
						const summary =
							summarised.type === "model_answered" &&
							summarised.text.trim() !== ""
								? summarised.text
								: input.summary;
						return yield* step(
							"close",
							continueAs(
								{
									id: input.id,
									agent: input.agent,
									configuration,
									summary,
									recent: lastOf(messages, RECENT),
									segment: segment + 1,
									delegations,
								} satisfies AgentTypeInput,
								several ? { whose: [], handing } : { handing },
							),
						);
					}).pipe(
						Effect.catchIf(
							(error) => error instanceof StepRefused,
							() =>
								Effect.succeed({
									agent: input.agent,
									ended: "refused",
								} satisfies AgentTypeEnded),
						),
						Effect.provideServiceEffect(
							Acting,
							Effect.gen(function* () {
								const { by } = yield* FlowContext;
								return actingFor(input.agent, by);
							}),
						),
					),
				{
					version,
					input: AgentTypeInput,
					...(options.migrations === undefined
						? {}
						: { migrations: options.migrations }),
					may: (input) =>
						Effect.gen(function* () {
							const { id } = yield* FlowContext;
							if (!atItsParty(id, input.agent)) {
								return yield* talks(input.agent);
							}
							return yield* standing(input.agent);
						}),
					waits: {
						message: { answer: "flow", payload: TakenMessage },
						end: { answer: answers.end, payload: Schema.Struct({}) },
						[REQUEST_WAIT]: { answer: "flow", payload: Answered },
						[RENEW_WAIT]: { answer: "flow", payload: Renewal },
						reply: { answer: answers.reply, payload: AgentTypeReply },
						retry: { answer: answers.retry },
					},
				},
			),
			OFFERED,
		),
		{ rates: options.rates, budget: BUDGET },
	);
	return { ...defined, approvers, unsaid };
};
