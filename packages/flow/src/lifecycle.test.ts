import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";
import { expect, test } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { conditionsOf } from "./condition.js";
import {
	continueAs,
	endFlow,
	flow,
	runFlow,
	signal,
	step,
	waitFor,
} from "./flow.js";
import { inboxOf, threadOf } from "./id.js";
import { lifecycleOf, stepAt } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { flowStateOf, follow, followers } from "./progress.js";
import { failureFacts, runnable } from "./runner.js";
import { type Store, StoreError, visible } from "./store.js";

const ROOT = join(import.meta.dirname, "../../..");

const KINDS =
	"flow_completed|flow_failed|flow_closed|flow_held|flow_resumed|run_failed";
const NAMED = new RegExp(`["'\`](?:${KINDS})["'\`]`);
const WRITTEN = new RegExp(
	`(?:\\btype:\\s*|(?<!payload)\\.type\\s*[!=]==\\s*)["'](?:${KINDS})["']`,
	"g",
);

const ALLOWED: Readonly<Record<string, string>> = {
	"packages/flow/src/lifecycle.ts": "the lifecycle itself",
	"packages/flow/src/states.ts":
		"how each kind ends a flow, which the lifecycle and the pages both read",
	"packages/flow/src/condition.ts":
		"the kinds of a run's progress a cell's worker is read from",
	"packages/flow/src/trace.ts": "the attributes a fact's span event carries",
	"packages/flow/src/eval.ts":
		"the facts a failed run leaves, which an eval's comparison passes over",
	"packages/flow/src/guarantees/guarantees.parity.ts":
		"the parity harness's checks of the journals its cases write",
};

const isSource = (name: string) =>
	/\.tsx?$/.test(name) && !/\.(?:test\.tsx?|typetest\.ts|d\.ts)$/.test(name);

function sourcesUnder(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === "dist") continue;
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...sourcesUnder(path));
		else if (isSource(entry.name)) out.push(path);
	}
	return out;
}

const sources = (): string[] => {
	const packages = join(ROOT, "packages");
	const roots = readdirSync(packages, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(packages, entry.name, "src"));
	roots.push(join(packages, "generator", "templates"));
	return roots.filter(existsSync).flatMap(sourcesUnder);
};

const readings = (file: string): string[] =>
	readFileSync(file, "utf8")
		.split("\n")
		.map((line, at) => ({ line, at: at + 1 }))
		.filter(({ line }) => {
			const text = line.trim();
			if (/^(?:\/\/|\/\*|\*)/.test(text)) return false;
			return NAMED.test(text.replace(WRITTEN, ""));
		})
		.map(({ line, at }) => `${relative(ROOT, file)}:${at}: ${line.trim()}`);

test("no source but lifecycle.ts and states.ts reads a fact's kind against the kinds that end or hold a flow, or a failed run; each file allowed besides it still names one", () => {
	const all = sources();
	expect(all).toContain(join(ROOT, "packages/flow/src/runner.ts"));
	const outside = all
		.filter((file) => !Object.hasOwn(ALLOWED, relative(ROOT, file)))
		.flatMap(readings);
	expect(outside).toEqual([]);
	const stale = Object.keys(ALLOWED).filter(
		(file) => readings(join(ROOT, file)).length === 0,
	);
	expect(stale).toEqual([]);
});

test("a held flow is at the step its hold names before the step it left open: under Effect.all with concurrency a step used up without final holds the flow while the other is left open, on its journal and its row alike", async () => {
	const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
	const store = memoryStore();
	const id = "L.both:1";
	const both = flow(
		"L.both",
		() =>
			Effect.all(
				[
					step(
						"a",
						Effect.sleep("10 millis").pipe(Effect.andThen(Effect.fail("no"))),
						{ attempts: 1 },
					),
					step(
						"b",
						Effect.sleep("300 millis").pipe(Effect.as({ result: "b" })),
					),
				],
				{ concurrency: 2 },
			),
		{ version: "1", input: Schema.Undefined },
	);
	const exit = await run(
		Effect.exit(runFlow(both, { store, id, input: undefined, worker: "w0" })),
	);
	const journal = await run(store.load(id));
	await run(
		store.append([
			{
				entityId: id,
				facts: failureFacts(
					visible(journal),
					Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
					"w0",
					0,
				),
				after: journal.at(-1)?.seq ?? 0,
			},
		]),
	);
	const life = lifecycleOf(visible(await run(store.load(id))));
	const [row] = await run(store.rows([id]));
	expect({
		state: life.state,
		open: life.step?.payload.step,
		hold: life.state === "held" ? life.hold.payload : undefined,
		at: stepAt(life),
		row: row === undefined ? undefined : stepAt(row.life),
	}).toMatchObject({
		state: "held",
		open: "b",
		hold: { reason: "step", step: "a" },
		at: "a",
		row: "a",
	});
});

test("a close is one append holding the segment's end: a run that dies the moment it lands leaves the segment ended closed to every reader, and a store that refuses the end refuses the close whole", async () => {
	const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
	const fail = <A, E>(effect: Effect.Effect<A, E>) =>
		Effect.runPromise(Effect.flip(effect));
	const segmented = flow(
		"L.closing",
		(input) =>
			Effect.gen(function* () {
				if (input?.segment === 2) return yield* waitFor("msg");
				return yield* step("close", continueAs({ segment: 2 }));
			}),
		{
			version: "1",
			input: Schema.Union([
				Schema.Struct({ segment: Schema.optional(Schema.Number) }),
				Schema.Undefined,
			]),
			waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	const id = "L.closing:1";
	const next = `${id}#2`;
	const inner = memoryStore();
	let dead = false;
	const dying: Store = {
		...inner,
		append: (writes, options) =>
			dead
				? Effect.die(new Error("the process died"))
				: inner.append(writes, options).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								dead = writes.some((write) =>
									write.facts.some((fact) => fact.type === "thread_held"),
								);
							}),
						),
					),
	};
	const ran = await run(
		Effect.exit(
			runFlow(segmented, { store: dying, id, input: undefined, worker: "w0" }),
		),
	);
	const facts = await run(inner.load(id));
	const life = lifecycleOf(visible(facts));
	const followed = await run(
		Stream.runCollect(follow(inner, id, followers())).pipe(
			Effect.timeoutOption("1 second"),
		),
	);
	expect({
		ran: Exit.isSuccess(ran) ? ran.value : "died",
		state: life.state,
		how: life.state === "ended" ? life.how : undefined,
		signal: await run(signal(inner, segmented, id, "msg", 1).pipe(sentBy())),
		condition: (await run(conditionsOf(inner, [id])))[0]?.state,
		follow: flowStateOf(facts).state,
		end: await run(endFlow(inner, id, { by: "user:ada", reason: "stuck" })),
		runs: await run(runnable(inner, id)),
		failure: failureFacts(visible(facts), new Error("boom"), "w0", 0),
		followed: Option.match(followed, {
			onNone: () => "did not end",
			onSome: (events) =>
				[...events].flatMap((event) =>
					event.type === "fact" ? [event.fact.kind] : [],
				),
		}),
	}).toEqual({
		ran: next,
		state: "ended",
		how: "closed",
		signal: expect.objectContaining({ entityId: `${id}/inbox`, seq: 1 }),
		condition: "closed",
		follow: "closed",
		end: expect.objectContaining({ entityId: next, kind: "flow_failed" }),
		runs: false,
		failure: [],
		followed: ["flow_started", "step_started", "step_completed", "flow_closed"],
	});
	expect(facts.at(-1)?.payload).toEqual({
		type: "flow_closed",
		to: next,
		worker: "w0",
	});

	const other = memoryStore();
	const refusing: Store = {
		...other,
		append: (writes, options) =>
			writes.some((write) =>
				write.facts.some((fact) => fact.type === "flow_closed"),
			)
				? Effect.fail(new StoreError({ cause: new Error("refused") }))
				: other.append(writes, options),
	};
	const options = { store: refusing, id, input: undefined, worker: "w0" };
	expect(await fail(runFlow(segmented, options))).toBeInstanceOf(StoreError);
	expect({
		state: lifecycleOf(visible(await run(other.load(id)))).state,
		next: await run(other.load(next)),
		thread: await run(other.load(threadOf(id))),
		inbox: await run(other.load(inboxOf(id))),
	}).toEqual({ state: "running", next: [], thread: [], inbox: [] });
	expect(await run(runFlow(segmented, { ...options, store: other }))).toBe(
		next,
	);
	expect(lifecycleOf(visible(await run(other.load(id))))).toMatchObject({
		state: "ended",
		how: "closed",
	});
});
