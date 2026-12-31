export const SIGNALS = [
	["SIGINT", 2],
	["SIGTERM", 15],
	["SIGHUP", 1],
] as const;

export type Signal = (typeof SIGNALS)[number][0];

export type Signals = {
	on(signal: Signal, listener: () => void): unknown;
	off(signal: Signal, listener: () => void): unknown;
};

export type ExitingSignals = Signals & { exit(code: number): unknown };

// Two: an immediate queued while the loop polls runs before it polls again.
export async function turn(): Promise<void> {
	await new Promise<void>((done) => setImmediate(done));
	await new Promise<void>((done) => setImmediate(done));
}
