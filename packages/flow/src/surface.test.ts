import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { describeFailure } from "./describe.js";
import { Caller, JournalStore, stage } from "./door.js";
import { flow } from "./flow.js";
import { memoryStore } from "./memory.js";
import { noJournal } from "./no-journal.js";
import {
	refuse,
	runService,
	type ServiceInput,
	type ServiceNeeds,
	service,
	stageStatement,
} from "./service.js";
import type { Store } from "./store.js";
import { type CommandIo, perform, type Whole } from "./surface.js";
import type { RefusalKind } from "./tool.js";

let runs = 0;

const asking = service({
	name: "asking",
	description: "Answers who called it.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			runs += 1;
			const caller = yield* Caller;
			return { source: caller.source, user: caller.user };
		}),
});

const echo = service({
	name: "echo",
	description: "Answers the id it is given.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.sync(() => {
			runs += 1;
			return id;
		}),
});

const refusingAs = (kind: RefusalKind | undefined) =>
	service({
		name: "refusing",
		description: "Refuses every caller.",
		input: Schema.Struct({}),
		run: () => refuse("nobody may", "ask someone else", kind),
	});

const reading = service({
	name: "reading",
	description: "Counts one entity's facts.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const store = yield* JournalStore;
			return (yield* Effect.orDie(store.load(id))).length;
		}),
});

const noting = service({
	name: "noting",
	description: "Writes one fact at seq 1, the first run only.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			runs += 1;
			if (runs === 1) {
				yield* stage({ entityId: id, facts: [{ type: "noted" }], after: 0 });
			}
			return runs;
		}),
});

const statement = service({
	name: "statement",
	description: "Stages one statement.",
	input: Schema.Struct({}),
	run: () => stageStatement((sql) => sql`UPDATE t SET n = 1`),
});

async function performed<S extends ServiceInput, O, R extends ServiceNeeds>(
	args: string[],
	svc: Whole<S, O, R>,
	io: Partial<Pick<CommandIo, "user" | "store" | "flows">> = {},
) {
	let out = "";
	let err = "";
	runs = 0;
	const code = await perform(
		{
			args,
			stdout: { write: (text: string) => (out += text) },
			stderr: { write: (text: string) => (err += text) },
			...io,
		},
		svc,
		(input, calling, store) => runService(svc, input, calling, store),
	);
	return { code, out, err, runs };
}

describe("a command's run offering a service", () => {
	test("runs it as the command, for the user it is handed with their role or for nobody, and writes the answer as one line of JSON, exit 0", async () => {
		expect(await performed([], asking, { store: noJournal })).toMatchObject({
			code: 0,
			out: '{"source":"command"}\n',
		});
		const { out } = await performed([], asking, {
			store: noJournal,
			user: { id: "u-1" },
		});
		expect(JSON.parse(out)).toEqual({
			source: "command",
			user: { id: "u-1", role: null },
		});
		const admin = await performed([], asking, {
			store: noJournal,
			user: { id: "u-2", role: "admin" },
		});
		expect(JSON.parse(admin.out)).toEqual({
			source: "command",
			user: { id: "u-2", role: "admin" },
		});
	});

	test("says a refusal in one line naming the service and exits its kind's code, none or a kind outside the five as forbidden", async () => {
		const exits = {
			none: 1,
			forbidden: 1,
			"not found": 1,
			conflict: 1,
			invalid: 2,
			unavailable: 75,
			toString: 1,
		};
		for (const [named, exit] of Object.entries(exits)) {
			const kind = named === "none" ? undefined : (named as RefusalKind);
			expect(await performed([], refusingAs(kind)), named).toMatchObject({
				code: exit,
				out: "",
				err: "refusing: nobody may; next: ask someone else\n",
			});
		}
	});

	test("refuses an input that is not one JSON argument, or does not decode, with exit 2, the service not run", async () => {
		for (const args of [["x"], ['{"id":5}'], ['{"id":"x"}', "{}"]]) {
			const { code, out, err, runs } = await performed(args, echo);
			expect([args, code, out, runs]).toEqual([args, 2, "", 0]);
			expect(err).toContain("echo: give its input as one JSON argument");
		}
	});

	test("refuses a commit gone stale as a conflict, run once whatever the record's id ends with; one stale on the inbox of a flow it is handed runs again", async () => {
		const flows = [
			flow("Order.fulfil", () => Effect.void, {
				version: "1",
				input: Schema.Null,
			}),
		];
		const held = async (id: string): Promise<Store> => {
			const store = memoryStore();
			await Effect.runPromise(
				store.append([{ entityId: id, facts: [{ type: "noted" }], after: 0 }]),
			);
			return store;
		};
		for (const id of ["Note:1", "Note:x/inbox"]) {
			expect(
				await performed([JSON.stringify({ id })], noting, {
					store: await held(id),
					flows,
				}),
			).toMatchObject({
				code: 1,
				err: "noting: what this call read changed before its writes landed; next: call it again\n",
				runs: 1,
			});
		}
		const inbox = "Order.fulfil:1/inbox";
		expect(
			await performed([JSON.stringify({ id: inbox })], noting, {
				store: await held(inbox),
				flows,
			}),
		).toMatchObject({ code: 0, out: "2\n", runs: 2 });
		expect(
			await performed([JSON.stringify({ id: inbox })], noting, {
				store: await held(inbox),
			}),
		).toMatchObject({ code: 1, runs: 1 });
	});

	test("on a project that keeps no journal, a read answers none and a staged write or statement throws one line naming it, nothing landing", async () => {
		expect(
			await performed(['{"id":"Note:1"}'], reading, { store: noJournal }),
		).toMatchObject({ code: 0, out: "0\n" });
		const thrown = await performed(['{"id":"Note:1"}'], noting, {
			store: noJournal,
		}).catch((error: unknown) => describeFailure(error));
		expect(thrown).toBe(
			"no journal: a write of noted was staged, and this project keeps no journal; next: reach the system that keeps it through a gateway, or give the project a journal",
		);
		await expect(
			performed([], statement, { store: noJournal }),
		).rejects.toMatchObject({
			cause: { message: expect.stringMatching(/^no journal: a statement/) },
		});
	});

	test("a service that answers nothing writes no line, exit 0; one answering null writes null", async () => {
		const answering = (answer: null | undefined) =>
			service({
				name: "answering",
				description: "Answers what it was made with.",
				input: Schema.Struct({}),
				run: () =>
					Effect.sync(() => {
						runs += 1;
						return answer;
					}),
			});
		expect(await performed([], answering(undefined))).toEqual({
			code: 0,
			out: "",
			err: "",
			runs: 1,
		});
		expect(await performed([], answering(null))).toEqual({
			code: 0,
			out: "null\n",
			err: "",
			runs: 1,
		});
	});

	test("handed no store, a service touching none answers and one reading the store dies saying it was handed none", async () => {
		expect(await performed(['{"id":"x"}'], echo)).toMatchObject({
			code: 0,
			out: '"x"\n',
		});
		await expect(performed(['{"id":"x"}'], reading)).rejects.toThrow(
			"the command was handed no store",
		);
	});
});
