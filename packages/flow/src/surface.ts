import { Cause, Effect, Exit, Schema, type Stream } from "effect";
import type { Calling } from "./door.js";
import {
	agentAt,
	deliveryNameOf,
	entityOf,
	inboxed,
	recipientIn,
} from "./id.js";
import type { AnyFlow } from "./runner.js";
import type { Service, ServiceInput, ServiceNeeds } from "./service.js";
import { StaleWrite, type Store, type StoreError } from "./store.js";
import type { Refusal, RefusalKind } from "./tool.js";

export const said = (refusal: Refusal): string =>
	`${refusal.reason}; next: ${refusal.next}`;

export type Whole<S extends ServiceInput, O, R extends ServiceNeeds> = Service<
	S,
	O,
	R
> &
	([Extract<O, Stream.Stream<unknown, unknown, unknown>>] extends [never]
		? unknown
		: {
				readonly "a stream is offered by a subscription (serveStream) alone": never;
			});

const STALE: Refusal = {
	reason: "what this call read changed before its writes landed",
	next: "call it again",
	kind: "conflict",
};

export const staleRefused = <O>(
	run: Effect.Effect<O, Refusal | StaleWrite | StoreError>,
	flows: readonly AnyFlow[],
): Effect.Effect<O, Refusal> =>
	run.pipe(
		Effect.retry({
			while: (failure) => {
				if (!(failure instanceof StaleWrite) || failure.sent === true) {
					return false;
				}
				const id = inboxed(failure.entityId) ?? failure.entityId;
				return (
					recipientIn(failure.entityId) !== undefined ||
					deliveryNameOf(id) !== undefined ||
					agentAt(id) !== undefined ||
					flows.some((each) => entityOf(id, each.name) !== undefined)
				);
			},
		}),
		Effect.catchTag("StaleWrite", () => Effect.fail(STALE)),
		Effect.catchTag("StoreError", (failure) => Effect.die(failure)),
	);

const EXITS = {
	forbidden: 1,
	"not found": 1,
	conflict: 1,
	invalid: 2,
	unavailable: 75,
} as const satisfies Record<RefusalKind, number>;

export interface CommandIo {
	readonly args: readonly string[];
	readonly stdout: { write(text: string): unknown };
	readonly stderr: { write(text: string): unknown };
	readonly user?: Calling["user"];
	readonly store?: Store;
	readonly flows?: readonly AnyFlow[];
}

const unhanded: Store = new Proxy({} as Store, {
	get: () => {
		throw new Error(
			"perform: the command was handed no store; next: hand it the store its service runs on, noJournal where the project keeps none",
		);
	},
});

export const perform = async <
	S extends ServiceInput,
	O,
	R extends ServiceNeeds,
>(
	io: CommandIo,
	svc: Whole<S, O, R>,
	run: (
		input: S["Type"],
		calling: Calling,
		store: Store,
	) => Effect.Effect<O, Refusal | StaleWrite | StoreError>,
): Promise<number> => {
	const [text = "{}", ...more] = io.args;
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		json = undefined;
	}
	const decoded =
		more.length > 0 || json === undefined
			? undefined
			: Schema.decodeUnknownResult(svc.input as unknown as S)(json);
	if (decoded === undefined || decoded._tag === "Failure") {
		io.stderr.write(
			`${svc.name}: give its input as one JSON argument its schema decodes${decoded === undefined ? "" : ` (${decoded.failure.message.replace(/\s+/g, " ")})`}\n`,
		);
		return 2;
	}
	const user = io.user;
	const calling: Calling = {
		source: "command",
		user:
			user === undefined ? undefined : { id: user.id, role: user.role ?? null },
	};
	const exit = await Effect.runPromiseExit(
		staleRefused(
			Effect.suspend(() => run(decoded.success, calling, io.store ?? unhanded)),
			io.flows ?? [],
		),
	);
	if (Exit.isSuccess(exit)) {
		const line = JSON.stringify(exit.value);
		if (line !== undefined) io.stdout.write(`${line}\n`);
		return 0;
	}
	const refusal = Cause.findErrorOption(exit.cause);
	if (refusal._tag === "None") throw Cause.squash(exit.cause);
	io.stderr.write(`${svc.name}: ${said(refusal.value)}\n`);
	const kind = refusal.value.kind;
	return kind !== undefined && Object.hasOwn(EXITS, kind)
		? EXITS[kind]
		: EXITS.forbidden;
};
