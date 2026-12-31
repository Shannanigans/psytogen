import { Context, Effect, Schema, Stream } from "effect";
import { AT } from "../test/fixtures/callers.ts";
import {
	Caller,
	CallerRead,
	type Calling,
	type Engine,
	flowBody,
	JournalStore,
	stage,
	Writes,
} from "./door.js";
import {
	flow,
	holderOf,
	type RepeatedStep,
	type StepRefused,
	signal,
	step,
	waitFor,
} from "./flow.js";
import { memoryStore } from "./memory.js";
import {
	agentTool,
	gateway,
	inStep,
	query,
	refuse,
	repository,
	runService,
	runUnitOfWork,
	type Service,
	type ServiceInput,
	service,
	stageStatement,
} from "./service.js";
import type { StaleWrite, StoreError } from "./store.js";
import type { Refusal } from "./tool.js";
import { unavailable } from "./tool.js";

class Db extends Context.Service<
	Db,
	{ readonly query: Effect.Effect<string> }
>()("Db") {}

const input = Schema.Struct({ id: Schema.String });

export const needsDb = service({
	name: "needsDb",
	description: "Reads the database itself.",
	input,
	run: () =>
		// @ts-expect-error a service's run may require the caller, the store, the unit of work, where it reports a cost and the send's check alone
		Effect.gen(function* () {
			const db = yield* Db;
			return yield* db.query;
		}),
});

export const writes = service({
	name: "writes",
	description: "Writes one fact.",
	input,
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			yield* JournalStore;
			yield* stage({ entityId: `Thing:${id}`, facts: [{ type: "Made" }] });
			return caller.source;
		}),
});

export const forgetsTheCaller = Effect.runPromise(
	// @ts-expect-error an offer that leaves the caller out does not compile
	writes
		.run({ id: "1" })
		.pipe(
			Effect.provideService(JournalStore, memoryStore()),
			Effect.provideService(Writes, { stage: () => undefined }),
		),
);

const readOnly =
	<S extends ServiceInput, O>(
		svc: Service<S, O, Caller | JournalStore>,
		calling: Calling,
	) =>
	(value: S["Type"]) =>
		svc
			.run(value)
			.pipe(
				Effect.provideService(CallerRead, Effect.succeed(calling)),
				Effect.provideService(JournalStore, memoryStore()),
			);

// @ts-expect-error a writing service, no third argument
export const unmarkedWrite = agentTool(writes);

export const markedWrite = agentTool(writes, undefined, { approval: false });

// @ts-expect-error a run requiring the unit of work is refused by an offer that does not provide it
export const cannotCommit = readOnly(writes, {
	source: "http",
	address: AT,
	user: undefined,
});

// @ts-expect-error a repository function may require the store and the unit of work alone
export const asksTheCaller = repository((id: string) =>
	Effect.gen(function* () {
		const caller = yield* Caller;
		return `${id}:${caller.source}`;
	}),
);

export const readsTheJournal = gateway(
	// @ts-expect-error a gateway needs nothing a surface provides
	(id: string) =>
		Effect.gen(function* () {
			const store = yield* JournalStore;
			return yield* Effect.orDie(store.highest(id));
		}),
	{ sends: false, reaches: "the outside" },
);

export const stagesFromOutside = gateway(
	// @ts-expect-error a gateway needs nothing a surface provides
	(id: string) => stage({ entityId: `Thing:${id}`, facts: [{ type: "Made" }] }),
	{ sends: false, reaches: "the outside" },
);

const mail = gateway((id: string) => Effect.succeed({ id }), {
	sends: true,
	reaches: "mail",
});

const sending = service({
	name: "sending",
	description: "Sends the id it is given.",
	input,
	run: ({ id }) => mail(id),
});

// @ts-expect-error a service that sends takes approval
export const unmarkedSend = agentTool(sending);

export const markedSend = agentTool(sending, undefined, { approval: true });

// @ts-expect-error a gateway states whether it sends
export const statesNothing = gateway((id: string) => Effect.succeed(id));

declare const sends: boolean;
export const sendsABoolean = gateway((id: string) => Effect.succeed(id), {
	// @ts-expect-error sends is true or false, not a boolean
	sends,
	reaches: "mail",
});

// @ts-expect-error a gateway names the system it reaches
export const reachesNothing = gateway((id: string) => Effect.succeed(id), {
	sends: false,
});

export const reachesEmpty = gateway((id: string) => Effect.succeed(id), {
	sends: false,
	// @ts-expect-error the system it reaches is named, never empty
	reaches: "",
});

declare const somewhere: string;
export const reachesAName = gateway((id: string) => Effect.succeed(id), {
	sends: false,
	// @ts-expect-error the system it reaches is a literal in place
	reaches: somewhere,
});

// @ts-expect-error a repository function may require the store and the unit of work alone
export const sendsFromData = repository((id: string) => mail(id));

// @ts-expect-error a gateway needs nothing a surface provides
export const wrapsASend = gateway((id: string) => mail(id), {
	sends: false,
	reaches: "mail",
});

export const bodySends = flowBody(
	// @ts-expect-error a step's own effect reaches a sending gateway only through inStep
	step(
		"s",
		Effect.map(mail("1"), (sent) => ({ result: sent })),
	),
);

export const bodyRunsAService = flowBody(
	// @ts-expect-error a service runs in a flow only inside a step
	inStep(writes, { id: "1" }),
);

export const mappedAnswer = flowBody(
	step(
		"s",
		Effect.map(inStep(writes, { id: "1" }), ({ result }) => ({
			result: result.length,
		})),
	),
);

type StepsOwn = StepRefused | RepeatedStep | StaleWrite | StoreError;

export const stagesNothing: Effect.Effect<number, StepsOwn, Engine> = step(
	"n",
	Effect.succeed({ result: 1 }),
);

// @ts-expect-error a step whose effect runs a service may fail with its commit's refusal
export const refusalCaught: Effect.Effect<string, StepsOwn, Engine> = step(
	"c",
	inStep(writes, { id: "1" }).pipe(
		Effect.catch(() => Effect.succeed({ result: "caught" })),
	),
);

// @ts-expect-error a sending service is refused by an offer that provides no send
export const readOnlySends = readOnly(sending, {
	source: "http",
	user: undefined,
});

export const appendsItself = Effect.gen(function* () {
	const store = yield* JournalStore;
	// @ts-expect-error a service's store holds its reads alone; its writes are staged
	return store.append;
});

export const misspelt: Calling = {
	// @ts-expect-error a source is one of the seven surfaces
	source: "trcp",
	user: undefined,
};

export const plain: Refusal = { reason: "no", next: "ask later" };
export const marked: Refusal = unavailable("no", "ask later");

export const narrowed: Effect.Effect<string, Refusal> = runService(
	writes,
	{ id: "1" },
	{ source: "trpc", address: AT, user: { id: "ada" } },
	memoryStore(),
).pipe(
	Effect.catchTag(["StaleWrite", "StoreError"], () => Effect.succeed("store")),
);

export const addressless = runService(
	writes,
	{ id: "1" },
	// @ts-expect-error a request's caller names the address it came from
	{ source: "trpc", user: undefined },
	memoryStore(),
);

export const followed = Effect.gen(function* () {
	const store = yield* JournalStore;
	return yield* holderOf(store, "Probe.thread:1");
});

export const failsOtherwise = service({
	name: "failsOtherwise",
	description: "Fails with an error of its own.",
	input,
	// @ts-expect-error a service's typed failure is its refusal alone
	run: () => Effect.fail(new Error("no")),
});

export const refusing = service({
	name: "refusing",
	description: "Refuses every caller.",
	input,
	run: () => refuse("no", "ask later"),
});

export const aStatement = repository((id: string) =>
	stageStatement((sql) => sql`DELETE FROM note WHERE id = ${id}`),
);

export const notAStatement = stageStatement(
	// @ts-expect-error a staged statement answers one statement under its tag, never another effect
	(sql) => Effect.asVoid(sql`DELETE FROM note`),
);

const noting = service({
	name: "noting",
	description: "Stages one statement.",
	input,
	run: ({ id }) => aStatement(id),
});

// @ts-expect-error a run staging a statement is refused by an offer that does not provide the unit of work
export const cannotCommitAStatement = readOnly(noting, {
	source: "http",
	user: undefined,
});

export const aHeldStatement = repository((id: string) =>
	stageStatement((sql) => sql`INSERT INTO note (id) VALUES (${id})`, {
		held: { reason: "held", next: "add another", kind: "conflict" },
	}),
);

export const aRefusalSaysNext = stageStatement(
	(sql) => sql`UPDATE note SET n = 1`,
	// @ts-expect-error a statement's refusal says what the caller should do next
	{ none: { reason: "none" } },
);

export const aQuery: Effect.Effect<
	ReadonlyArray<{ readonly id: string }>,
	never,
	JournalStore
> = query((sql) => sql<{ readonly id: string }>`SELECT id FROM note`);

const reading = service({
	name: "reading",
	description: "Reads notes.",
	input,
	run: () => aQuery,
});

export const readTool = agentTool(reading);

const streaming = service({
	name: "streaming",
	description: "Answers a stream.",
	input,
	run: () => Effect.succeed(Stream.make(1)),
});

// @ts-expect-error a tool's answer is written in the journal, so a stream is no agent's tool
export const streamTool = agentTool(streaming);
// @ts-expect-error a step's answer is written in the journal, so a stream is none
export const streamInStep = inStep(streaming, { id: "a" });

const perhaps = service({
	name: "perhaps",
	description: "Answers a stream, or nothing.",
	input,
	run: ({ id }) => Effect.succeed(id === "" ? undefined : Stream.make(1)),
});

// @ts-expect-error an answer that may be a stream is no tool's either
export const perhapsTool = agentTool(perhaps);

export const aQueryNeedsNoUnitOfWork = readOnly(reading, {
	source: "http",
	address: AT,
	user: undefined,
});

const answered = flow("answered", () => waitFor("go"), {
	version: "1",
	input: Schema.Null,
	waits: { go: { answer: "anyone" } },
});
const sent = signal(memoryStore(), answered, "answered:1", "go", null);
// @ts-expect-error a signal sends as who is calling, so one run with no caller does not compile
export const sentByNobody = () => Effect.runPromise(sent);

export const unitNeedsNoCaller = runUnitOfWork(
	// @ts-expect-error a unit of work never runs an effect requiring the caller
	Effect.asVoid(Caller),
	memoryStore(),
);

export const unitCommits: Effect.Effect<
	void,
	Refusal | StaleWrite | StoreError
> = runUnitOfWork(aStatement("x"), memoryStore());
