import { useEffect } from "react";

export type Unsubscribable = { unsubscribe(): void };

export type Handlers<T> = {
	onStarted: () => void;
	onData: (event: T) => void;
	onError: (error: unknown) => void;
};

export type Subscribe<T> = (
	handlers: Handlers<T>,
	lastEventId: string | undefined,
) => Unsubscribable;

export type Trouble = { readonly error: unknown; readonly words: string };

/** Seconds before each try to open a lost follow again: together past the server's `FOLLOW_TIME`, by when a place held elsewhere is given back. */
export const TRIES: readonly number[] = [5, 10, 20, 40, 80, 160];

/** A cap refuses a follow on a stream already begun, so one is open once it has held this many milliseconds. */
export const HELD = 1000;

const PASSING: ReadonlySet<unknown> = new Set([
	"TOO_MANY_REQUESTS",
	"INTERNAL_SERVER_ERROR",
]);

export const codeOf = (error: unknown): unknown =>
	(error as { data?: { code?: unknown } | null } | null)?.data?.code;

export function reload<T extends { readonly id: string }>(
	subscribe: Subscribe<T>,
	onEvent: (event: T) => void,
	onTrouble: (trouble: Trouble | undefined) => void,
): () => void {
	let last: string | undefined;
	let tried = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let current: Unsubscribable | undefined;
	let stopped = false;
	const held = () => {
		clearTimeout(timer);
		if (tried > 0) onTrouble(undefined);
		tried = 0;
	};
	const lost = (error: unknown) => {
		if (stopped) return;
		clearTimeout(timer);
		const code = codeOf(error);
		if (code !== undefined && !PASSING.has(code))
			return onTrouble({ error, words: problemOf(error) });
		const said =
			code === undefined
				? "The page lost its connection to the server."
				: problemOf(error).replace(/[^.]$/, "$&.");
		const wait = TRIES[tried];
		tried += 1;
		if (wait === undefined) {
			const words = `${said} Load the page again to go on.`;
			return onTrouble({ error, words });
		}
		onTrouble({ error, words: `${said} It tries again in ${wait} seconds.` });
		timer = setTimeout(open, wait * 1000);
	};
	function open() {
		current?.unsubscribe();
		current = subscribe(
			{
				onStarted: () => {
					clearTimeout(timer);
					timer = setTimeout(held, HELD);
				},
				onData: (event) => {
					last = event.id;
					held();
					onEvent(event);
				},
				onError: lost,
			},
			last,
		);
	}
	open();
	return () => {
		stopped = true;
		clearTimeout(timer);
		current?.unsubscribe();
	};
}

export function useReload<T extends { readonly id: string }>(
	subscribe: Subscribe<T>,
	onEvent: (event: T) => void,
	onTrouble: (trouble: Trouble | undefined) => void,
): void {
	useEffect(() => {
		const stop = reload(subscribe, onEvent, onTrouble);
		return () => {
			stop();
			onTrouble(undefined);
		};
	}, [subscribe, onEvent, onTrouble]);
}

export const refused = (error: unknown): boolean =>
	codeOf(error) === "FORBIDDEN";

export const UNREACHED = "The server did not answer. Try again in a minute.";

export const LATE =
	"The server took too long to answer, so it may have done what you asked. Look before you ask again.";

const FOR_A_PROXY: ReadonlyMap<number, string> = new Map([
	[502, UNREACHED],
	[503, UNREACHED],
	[504, LATE],
]);

const ON_THE_SERVERS_EVERY_ANSWER = "x-content-type-options";

export async function reached(asked: Promise<Response>): Promise<Response> {
	const answer = await asked.catch(() => {
		throw new Error(UNREACHED);
	});
	const lost = answer.headers.has(ON_THE_SERVERS_EVERY_ANSWER)
		? undefined
		: FOR_A_PROXY.get(answer.status);
	if (lost !== undefined) throw new Error(lost);
	return answer;
}

const TOLD: ReadonlySet<unknown> = new Set([
	"SERVICE_UNAVAILABLE",
	"UNAUTHORIZED",
]);

export function unavailable(error: unknown): string | undefined {
	const held = error as { message?: unknown; status?: unknown } | null;
	if (!TOLD.has(codeOf(error)) && held?.status !== 503) return;
	return typeof held?.message === "string" && held.message !== ""
		? held.message
		: undefined;
}

export function problemOf(error: unknown): string {
	return (
		(error instanceof Error ? error.message : String(error)) ||
		"the request failed"
	);
}
