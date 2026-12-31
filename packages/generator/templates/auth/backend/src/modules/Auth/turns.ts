import { AsyncLocalStorage } from "node:async_hooks";
import { tellLog } from "@psytogen/runtime";

export const TURN_LASTS = 10_000;

type Turn = {
	readonly over: Promise<void>;
	readonly end: () => void;
	passed: boolean;
};

const mine = new AsyncLocalStorage<Turn>();

function newTurn(): Turn {
	const { promise: over, resolve: end } = Promise.withResolvers<void>();
	return { over, end, passed: false };
}

async function taken<A>(turn: Turn, run: () => Promise<A>): Promise<A> {
	const late = setTimeout(() => {
		tellLog(
			`a request to sign in, sign up or set a password had not ended in ${TURN_LASTS / 1000} s, and those after it go on; next: look for what keeps the database silent`,
		);
		turn.end();
	}, TURN_LASTS);
	late.unref();
	try {
		return await mine.run(turn, run);
	} finally {
		clearTimeout(late);
		turn.end();
	}
}

async function past(turn: Turn): Promise<void> {
	await turn.over;
	turn.passed = true;
}

export const wasPassed = (): boolean => mine.getStore()?.passed === true;

const turns = new Map<string, Turn>();

export async function inTurn<A>(
	name: string | undefined,
	run: () => Promise<A>,
): Promise<A> {
	if (name === undefined) return run();
	const earlier = turns.get(name);
	const turn = newTurn();
	turns.set(name, turn);
	if (earlier !== undefined) await past(earlier);
	try {
		return await taken(turn, run);
	} finally {
		if (turns.get(name) === turn) turns.delete(name);
	}
}

const signingIn = new Set<Turn>();

export async function whileSigningIn<A>(run: () => Promise<A>): Promise<A> {
	const turn = newTurn();
	signingIn.add(turn);
	try {
		return await taken(turn, run);
	} finally {
		signingIn.delete(turn);
	}
}

export const signInsEnded = async (): Promise<void> => {
	await Promise.all([...signingIn].map(past));
};
