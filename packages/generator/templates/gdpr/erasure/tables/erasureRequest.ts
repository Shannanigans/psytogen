import { randomUUID } from "node:crypto";
import {
	type JournalStore,
	query,
	type Refusal,
	repository,
	type StatementRefusals,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { marksOf, person } from "@psytogen/flow/personal";
import { type HeldPage, landNow, type Unerased } from "@psytogen/runtime";
import { type Duration, Effect, Schema } from "effect";
import { nextOf, type Page, type Paged } from "../../Journal/page.ts";
import {
	endOf,
	isOpen,
	type Move,
	moveOf,
	OPEN,
	STATES,
	type State,
} from "../request.ts";
import { runsAt } from "../waiting.ts";

export const ErasureRequest = Schema.Struct({
	id: Schema.String,
	person: Schema.NullOr(person(Schema.String)),
	state: Schema.Literals(STATES),
	asked_at: Schema.String,
	runs_at: Schema.String,
	walked: Schema.Boolean,
	still_left: Schema.Array(
		Schema.Struct({ id: Schema.String, why: Schema.String }),
	),
});
export type ErasureRequest = typeof ErasureRequest.Type;

export const marks = marksOf(ErasureRequest);

const CHANGED: StatementRefusals = {
	held: {
		reason: "the request to be erased changed meanwhile",
		next: "read it, then call again",
		kind: "conflict",
	},
	none: {
		reason: "the request to be erased changed meanwhile",
		next: "read it, then call again",
		kind: "conflict",
	},
};

export const requestAt = repository(
	(
		id: string,
	): Effect.Effect<ErasureRequest | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<ErasureRequest>`SELECT * FROM "erasure_request" WHERE id = ${id}`,
			);
			return row;
		}),
);

export const requestOf = repository(
	(
		whose: string,
	): Effect.Effect<ErasureRequest | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<ErasureRequest>`SELECT * FROM "erasure_request" WHERE person = ${whose}`,
			);
			return row;
		}),
);

export const openRequests = repository(
	(page: Page): Effect.Effect<Paged<ErasureRequest>, never, JournalStore> =>
		Effect.gen(function* () {
			const items = yield* query(
				(sql) =>
					sql<ErasureRequest>`SELECT * FROM "erasure_request" WHERE state = ANY(${OPEN}::text[]) AND id > ${page.before ?? ""} ORDER BY id LIMIT ${page.limit}`,
			);
			return { items, ...nextOf(items, page.limit) };
		}),
);

export const insertRequest = repository(
	(
		request: Omit<ErasureRequest, "walked" | "still_left">,
	): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`INSERT INTO "erasure_request" ${sql.insert(request)}`,
			CHANGED,
		),
);

const stageMove = (
	id: string,
	move: Move,
	to: Omit<ErasureRequest, "state">,
	refusals: StatementRefusals,
): Effect.Effect<void, never, Writes> =>
	stageStatement(
		(sql) =>
			sql`UPDATE "erasure_request" SET id = ${to.id}, person = ${to.person}, state = ${moveOf(move).to}, asked_at = ${to.asked_at}, runs_at = ${to.runs_at}, walked = ${to.walked}, still_left = ${sql.json(to.still_left)} WHERE id = ${id} AND state = ANY(${moveOf(move).from}::text[])`,
		refusals,
	);

export const moveRequest = repository(
	(
		held: ErasureRequest,
		move: "ask" | "cancel" | "run",
		also: Partial<Omit<ErasureRequest, "state" | "still_left">> = {},
	): Effect.Effect<ErasureRequest, never, Writes> =>
		Effect.gen(function* () {
			const to = { ...held, ...also, still_left: [] };
			yield* stageMove(held.id, move, to, CHANGED);
			return { ...to, state: moveOf(move).to };
		}),
);

export const fileRequest = repository(
	(
		whose: string,
		held: ErasureRequest | undefined,
		waiting: Duration.Input,
	): Effect.Effect<ErasureRequest, never, Writes> =>
		Effect.gen(function* () {
			const after = held === undefined ? 0 : Date.parse(held.asked_at) + 1;
			const now = new Date(Math.max(Date.now(), after));
			const asked = {
				id: randomUUID(),
				person: whose,
				asked_at: now.toISOString(),
				runs_at: runsAt(now, waiting),
			};
			if (held !== undefined) return yield* moveRequest(held, "ask", asked);
			const filed = { ...asked, state: moveOf("ask").to };
			yield* insertRequest(filed);
			return { ...filed, walked: false, still_left: [] };
		}),
);

export const fileNow = repository(
	(
		...asked: Parameters<typeof fileRequest>
	): Effect.Effect<ErasureRequest, Refusal, JournalStore | Writes> =>
		landNow(fileRequest(...asked)),
);

export const finishLater = repository(
	(person: string): Effect.Effect<void, never, JournalStore | Writes> =>
		Effect.gen(function* () {
			const held = yield* requestOf(person);
			if (held !== undefined && isOpen(held.state)) return;
			yield* moveRequest(yield* fileRequest(person, held, 0), "run");
		}),
);

const UNDER_WAY = "15 minutes";

export const runRequest = repository(
	(
		held: ErasureRequest,
		walked: boolean,
	): Effect.Effect<
		ErasureRequest | undefined,
		Refusal,
		JournalStore | Writes
	> =>
		landNow(
			moveRequest(held, "run", {
				runs_at: runsAt(new Date(), UNDER_WAY),
				walked,
			}),
		).pipe(
			Effect.catch((refusal) =>
				Effect.flatMap(requestAt(held.id), (now) =>
					now?.state === moveOf("finish").to
						? Effect.succeed(undefined)
						: Effect.fail(refusal),
				),
			),
		),
);

export const takeRequest = repository(
	(
		held: ErasureRequest,
	): Effect.Effect<ErasureRequest | undefined, never, JournalStore | Writes> =>
		runRequest(held, true).pipe(Effect.catch(() => Effect.succeed(undefined))),
);

export const endRequest = repository(
	(
		held: ErasureRequest,
		left: ReadonlyArray<Unerased>,
	): Effect.Effect<void, never, Writes> => {
		const done = endOf(left) === "erased";
		return stageMove(
			held.id,
			done ? "finish" : "leave",
			{
				...held,
				person: done ? null : held.person,
				runs_at: new Date().toISOString(),
				still_left: left,
			},
			{},
		);
	},
);

export const forgetCancelled = repository(
	(whose: string): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) =>
				sql`UPDATE "erasure_request" SET person = NULL WHERE person = ${whose} AND state = ${"cancelled" satisfies State}`,
		),
);

export const settleRequest = repository(
	(
		whose: string,
		{
			left,
			running,
		}: {
			readonly left: ReadonlyArray<Unerased>;
			readonly running: ErasureRequest | undefined;
		},
	): Effect.Effect<undefined, never, Writes> =>
		Effect.gen(function* () {
			if (running !== undefined) yield* endRequest(running, left);
			else if (endOf(left) === "erased") yield* forgetCancelled(whose);
			return undefined;
		}),
);

export const exportRequest = repository(
	(whose: string): Effect.Effect<HeldPage, never, JournalStore> =>
		Effect.map(requestOf(whose), (held) => ({
			items:
				held === undefined
					? []
					: [
							{
								id: held.id,
								at: held.asked_at,
								data: { state: held.state, runsAt: held.runs_at },
							},
						],
		})),
);
