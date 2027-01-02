import { Readable } from "node:stream";
import {
	type Address,
	type AnyFlow,
	type CallerStatement,
	type Calling,
	type Calls,
	describeFailure,
	type FileStore,
	ipOf,
	type MarkedFacts,
	notBackfilled,
	type PostgresStore,
	type Projection,
	postgresStore,
	type ReadModelRebuild,
	type Refusal,
	type RefusalKind,
	type RequiredTable,
	runService,
	SchemaMismatch,
	type Service,
	type ServiceInput,
	type ServiceNeeds,
	type Store,
	type StoreError,
	said,
	staleRefused,
	type Whole,
} from "@psytogen/flow";
import {
	type CodedRefusal,
	callTraced,
	countCall,
	countRefusal,
	type Download,
	databasePause,
	type FollowHeld,
	type Gate,
	type HealthCheck,
	isDownload,
	isTyped,
	type Listed,
	provenCall,
	type StopWork,
	savedAs,
	spendCounted,
	TooManyRequests,
	Tracked,
	throughGate,
	type Ungated,
	useCallStore,
	useGate,
	useHealthStore,
	type Webhook,
	watchModules,
	watchPause,
	wordsOf,
} from "@psytogen/runtime";
import { type TRPCError, tracked } from "@trpc/server";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import type { Duration, Redacted, Scope } from "effect";
import { Cause, Deferred, Effect, Fiber, Schema, Stream } from "effect";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
	type Context,
	needsSignIn,
	RefusalError,
	type Session,
	tooManyCalls,
} from "../procedures/trpc.ts";

const MIGRATIONS = new URL("../../../prisma/migrations/", import.meta.url);

let current: Store | undefined;

export function useFlowStore(store: Store | undefined): void {
	current = store;
}

export function flowStore(): Store {
	if (current === undefined) {
		throw new Error("no flow store: the server has not opened its store");
	}
	return current;
}

let registered: readonly AnyFlow[] = [];

export function useFlows(list: readonly AnyFlow[] | undefined): void {
	registered = list ?? [];
}

export function registeredFlow(name: string): AnyFlow {
	const definition = registered.find((each) => each.name === name);
	if (definition === undefined) {
		throw new Error(
			`no flow ${name} is registered: list its module's registration in backend/src/wiring/worker/registrations.ts`,
		);
	}
	return definition;
}

const unset: Store = new Proxy({} as Store, {
	get: () => flowStore(),
	has: () => flowStore() !== undefined,
});

export const callingOf = (
	source: "trpc" | "http" | "mcp" | "page",
	session: Session,
	address: Address,
): Calling => ({
	source,
	user:
		session === null
			? undefined
			: { id: session.user.id, role: session.user.role ?? null },
	address,
});

const ANSWERS = {
	forbidden: { trpc: "FORBIDDEN", http: 403 },
	"not found": { trpc: "NOT_FOUND", http: 404 },
	conflict: { trpc: "CONFLICT", http: 409 },
	invalid: { trpc: "BAD_REQUEST", http: 400 },
	unavailable: { trpc: "SERVICE_UNAVAILABLE", http: 503 },
} as const satisfies Record<
	RefusalKind,
	{
		readonly trpc: TRPCError["code"];
		readonly http: number;
	}
>;

const codeOf = (refusal: Refusal): { readonly code?: string } =>
	"code" in refusal ? { code: (refusal as CodedRefusal).code } : {};

const answerOf = (refusal: Refusal) =>
	refusal.kind !== undefined && Object.hasOwn(ANSWERS, refusal.kind)
		? ANSWERS[refusal.kind]
		: ANSWERS.forbidden;

export const ran = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calls,
	signIn = false,
): Effect.Effect<O, Refusal> =>
	staleRefused(
		Effect.suspend(() => {
			const store = current ?? unset;
			return throughGate(svc, calling, store, signIn, (who) =>
				spendCounted(svc, (counted) =>
					callTraced(counted, store, (within, through) =>
						runService(within, input, who, through),
					),
				),
			);
		}),
		registered,
	).pipe(
		Effect.tapError(({ kind }) =>
			Effect.sync(() => countRefusal(kind ?? "forbidden")),
		),
	);

type TrpcCall<I> = {
	readonly input: I;
	readonly ctx: Context;
	readonly signal?: AbortSignal | undefined;
};

const trpc = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	call: TrpcCall<S["Type"]>,
): Effect.Effect<O, TRPCError> =>
	ran(
		svc,
		call.input,
		callingOf(call.ctx.source ?? "trpc", call.ctx.session, call.ctx.ip),
		call.ctx.signIn,
	).pipe(
		Effect.mapError(
			(refusal) =>
				new RefusalError({
					code: answerOf(refusal).trpc,
					message: said(refusal),
					refused: codeOf(refusal).code,
				}),
		),
		Effect.catchDefect((defect) =>
			defect instanceof TooManyRequests
				? Effect.fail(tooManyCalls(defect))
				: Effect.die(defect),
		),
	);

export const serve =
	<S extends ServiceInput, O, R extends ServiceNeeds>(svc: Whole<S, O, R>) =>
	(call: TrpcCall<S["Type"]>): Promise<O> =>
		Effect.runPromise(trpc(svc, call));

export const aborted = (signal: AbortSignal): Effect.Effect<void> =>
	Effect.callback<void>((resume) => {
		if (signal.aborted) return resume(Effect.void);
		const onAbort = () => resume(Effect.void);
		signal.addEventListener("abort", onAbort, { once: true });
		return Effect.sync(() => signal.removeEventListener("abort", onAbort));
	});

/** tRPC sends its tracked form as `id` and `data`, so the type sent stays the event's. */
const asSent = <A>(event: A): A =>
	event instanceof Tracked
		? (tracked(event.id, event.data) as unknown as A)
		: event;

/**
 * tRPC ends a stream that throws an `AbortError` with neither an error nor the
 * event that says it is over, and a browser opens such a stream again, naming
 * the last tracked event it had.
 */
const cutAfter = (time: Duration.Input): Effect.Effect<never> =>
	Effect.andThen(
		Effect.sleep(time),
		Effect.die(new DOMException("the follow's time is over", "AbortError")),
	);

const UNREAD = "10 seconds";

const held = <A>(
	events: Stream.Stream<A, TRPCError>,
	hold: NonNullable<Context["hold"]>,
): Stream.Stream<A, TRPCError> =>
	Stream.unwrap(
		Effect.acquireRelease(
			Effect.try({
				try: hold,
				catch: (error) => {
					if (error instanceof TooManyRequests) return tooManyCalls(error);
					throw error;
				},
			}),
			({ release }) => Effect.sync(release),
		).pipe(
			Effect.tap(({ time, drop }) =>
				time === undefined
					? Effect.void
					: Effect.sleep(time).pipe(
							Effect.andThen(Effect.sleep(UNREAD)),
							Effect.andThen(Effect.sync(drop)),
							Effect.forkScoped,
						),
			),
			Effect.map(({ time }) =>
				time === undefined
					? events
					: events.pipe(Stream.interruptWhen(cutAfter(time))),
			),
			Effect.map(Stream.map(asSent)),
		),
	);

export const serveStream =
	<S extends ServiceInput, A, R extends ServiceNeeds>(
		svc: Service<S, Stream.Stream<A>, R>,
	) =>
	(call: TrpcCall<S["Type"]>): AsyncIterable<A> => {
		const { hold } = call.ctx;
		const sent = Stream.unwrap(trpc(svc, call));
		const events = hold === undefined ? sent : held(sent, hold);
		return Stream.toAsyncIterable(
			call.signal === undefined
				? events
				: events.pipe(Stream.interruptWhen(aborted(call.signal))),
		);
	};

export const tooMany = (reply: FastifyReply, error: unknown) => {
	if (!(error instanceof TooManyRequests)) throw error;
	const message = wordsOf(error);
	const { wait } = error;
	if (wait !== undefined) reply.header("retry-after", wait);
	return reply.code(429).send(
		isTyped(reply.request)
			? {
					error: {
						message,
						code: TRPC_ERROR_CODES_BY_KEY.TOO_MANY_REQUESTS,
						data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 },
					},
				}
			: { message },
	);
};

export type Sent = { readonly type: string; readonly cache: string };

/** Saved, never shown: a person's file is not to run as a page of this origin, nor be cached once erased. */
const asFile = (
	request: FastifyRequest,
	reply: FastifyReply,
	answer: Download,
): Readable => {
	const { type, size, name } = answer.file;
	let place: FollowHeld | undefined;
	try {
		place = request.server.sessions.hold?.(request);
	} catch (error) {
		answer.close();
		throw error;
	}
	reply.headers({
		"content-type": type,
		"content-length": size,
		"content-disposition": savedAs(name),
		"x-content-type-options": "nosniff",
		"cache-control": "private, no-store",
	});
	return Readable.from(Stream.toAsyncIterable(answer)).once("close", () => {
		answer.close();
		place?.release();
	});
};

type Routed<S extends ServiceInput, O, R extends ServiceNeeds> = Service<
	S,
	O,
	R
> &
	([O] extends [Download] ? unknown : Whole<S, O, R>);

export const handle =
	<S extends ServiceInput, O, R extends ServiceNeeds>(
		svc: Routed<S, O, R>,
		sent?: Sent,
	) =>
	async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
		const body =
			request.body instanceof Uint8Array
				? { bytes: request.body }
				: (request.body as object | null | undefined);
		const decoded = Schema.decodeUnknownResult(svc.input as unknown as S)({
			...(request.query as object | undefined),
			...(body ?? {}),
			...(request.params as object | undefined),
		});
		if (decoded._tag === "Failure") {
			return reply.code(400).send({ message: decoded.failure.message });
		}
		const address = ipOf(request);
		const calling = Effect.promise(() =>
			request.server.sessions.getSession(request),
		).pipe(Effect.map((session) => callingOf("http", session, address)));
		return Effect.runPromise(
			ran(svc, decoded.success, calling, needsSignIn(request)).pipe(
				Effect.map((answer) => {
					if (isDownload(answer)) return asFile(request, reply, answer);
					if (sent !== undefined) {
						reply.type(sent.type).header("cache-control", sent.cache);
					}
					return answer;
				}),
				Effect.catch((refusal) =>
					Effect.sync(() =>
						reply
							.code(answerOf(refusal).http)
							.send({ message: said(refusal), ...codeOf(refusal) }),
					),
				),
			),
		).catch((error) => tooMany(reply, error));
	};

export const receive =
	<S extends ServiceInput, O, R extends ServiceNeeds>(
		url: string,
		hook: Webhook,
		svc: Whole<S, O, R>,
	) =>
	async (scope: FastifyInstance): Promise<void> => {
		scope.removeAllContentTypeParsers();
		scope.addContentTypeParser(
			"*",
			{ parseAs: "buffer" },
			(_request, body, done) => done(null, body),
		);
		const bound = hook.limits.MAX_SIGNAL_BYTES;
		scope.route({
			method: "POST",
			url,
			...(bound === undefined || bound === 0 ? {} : { bodyLimit: bound }),
			onRequest: async (request, reply) => {
				try {
					countCall(ipOf(request), hook.limits);
				} catch (error) {
					return tooMany(reply, error);
				}
				if (bound === 0) {
					return reply.code(413).send({ message: "Request body is too large" });
				}
			},
			handler: async (request, reply) => {
				const call = provenCall(hook, svc.input as unknown as S, {
					headers: request.headers,
					body: request.body,
					address: ipOf(request),
				});
				if ("refused" in call) {
					return reply.code(call.status).send({ message: call.refused });
				}
				return Effect.runPromise(
					ran(svc, call.input, call.caller).pipe(
						Effect.catch((refusal) =>
							Effect.sync(() =>
								reply
									.code(answerOf(refusal).http)
									.send({ message: said(refusal) }),
							),
						),
					),
				).catch((error) => tooMany(reply, error));
			},
		});
	};

type Projecting = {
	readonly inline: readonly ((sql: PostgresStore["sql"]) => Projection)[];
};

export const projected = (
	raw: PostgresStore,
	registrations: readonly Projecting[],
): PostgresStore => {
	const inline = registrations.flatMap((each) =>
		each.inline.map((project) => project(raw.sql)),
	);
	return {
		...raw,
		append: (writes, options) =>
			raw.append(writes, {
				...options,
				inline: [...inline, ...(options?.inline ?? [])],
			}),
	};
};

type Registered = Projecting & {
	readonly flows: readonly AnyFlow[];
	readonly facts?: MarkedFacts;
	readonly gate?: Gate;
	readonly ungated?: readonly Ungated[];
	readonly health?: Readonly<Record<string, HealthCheck>>;
	readonly verify?: (registrations: readonly Listed[]) => void;
	readonly rebuilds: Readonly<Record<string, ReadModelRebuild>>;
};

const identity = (store: PostgresStore): PostgresStore => store;

export const mismatchLines = (mismatch: SchemaMismatch): string[] => [
	...mismatch.message.split("\n").map((piece) => `database: ${piece}`),
	"database: run pnpm --filter ./backend db:deploy; a piece a migration removed is restored in backend/prisma/schema.prisma first (pnpm db:migrate); then start the server again",
];

export const storeOpenFailure = (error: unknown): string =>
	error instanceof SchemaMismatch
		? mismatchLines(error).join("\n")
		: `store: ${describeFailure(error)}`;

export const openStore = (
	url: string | Redacted.Redacted<string>,
	registrations: readonly Registered[],
	options?: {
		readonly callerStatement?: CallerStatement | undefined;
		readonly required?: readonly RequiredTable[] | undefined;
		readonly served?: ((store: PostgresStore) => Store) | undefined;
		readonly server?: boolean | undefined;
	},
): Effect.Effect<
	{
		readonly raw: PostgresStore;
		readonly store: PostgresStore;
		readonly flows: readonly AnyFlow[];
	},
	StoreError | SchemaMismatch,
	Scope.Scope
> =>
	Effect.gen(function* () {
		for (const { verify } of registrations) verify?.(registrations);
		const facts = registrations.flatMap((each) => each.facts ?? []);
		const flows = registrations.flatMap((each) => each.flows);
		const raw = yield* postgresStore(url, {
			callerStatement: options?.callerStatement,
			facts,
			rebuilds: registrations.flatMap((each) => Object.values(each.rebuilds)),
			flows,
		});
		if (options?.required !== undefined) yield* raw.verify(options.required);
		const due = notBackfilled(raw, { facts, flows });
		const left = yield* options?.server === true
			? due
			: Effect.orElseSucceed(due, () => []);
		if (left.length > 0) {
			console.error(
				`database: whose personal data the facts of ${left.join(", ")} hold is not known of every one, so nobody's can be erased; next: stop every server of older code, then run pnpm psytogen backfill`,
			);
		}
		const store = projected(raw, registrations);
		yield* Effect.addFinalizer(() =>
			Effect.sync(() => {
				useFlowStore(undefined);
				useFlows(undefined);
				useCallStore(undefined);
				useGate([]);
				useHealthStore(undefined);
			}),
		);
		useFlowStore((options?.served ?? identity)(store));
		useFlows(flows);
		useCallStore(store);
		useGate(registrations);
		if (options?.server === true) {
			useHealthStore(raw);
			yield* watchPause(databasePause(raw.sql, MIGRATIONS));
			yield* watchModules(registrations);
		}
		return { raw, store, flows };
	});

export type StoreHost<R> = {
	readonly url: string | Redacted.Redacted<string>;
	readonly sessions: boolean;
	readonly callerStatement?: CallerStatement | undefined;
	readonly closing: (stop: () => Promise<void>) => unknown;
	readonly stopping?: ((stop: StopWork) => unknown) | undefined;
	readonly close: () => unknown;
	readonly worker?:
		| ((registrations: readonly R[], host: StoreHost<R>) => Promise<void>)
		| undefined;
	readonly files?: FileStore | undefined;
};

const hold = <R extends Registered>(
	registrations: readonly R[],
	host: StoreHost<R>,
): Promise<void> => {
	const opened = Deferred.makeUnsafe<void, unknown>();
	const fiber = Effect.runFork(
		Effect.scoped(
			openStore(host.url, registrations, {
				server: true,
				callerStatement: host.callerStatement,
			}).pipe(
				Effect.tap(() => Deferred.succeed(opened, undefined)),
				Effect.andThen(Effect.never),
			),
		).pipe(
			Effect.catchCause((cause) => Deferred.fail(opened, Cause.squash(cause))),
		),
	);
	host.closing(async () => {
		await Effect.runPromise(Fiber.interrupt(fiber));
		useFlowStore(undefined);
		useFlows(undefined);
	});
	return Effect.runPromise(Deferred.await(opened));
};

export const mountStore = <R extends Registered>(
	registrations: readonly R[],
	host: StoreHost<R>,
): Promise<void> =>
	host.worker !== undefined
		? host.worker(registrations, host)
		: hold(registrations, host);
