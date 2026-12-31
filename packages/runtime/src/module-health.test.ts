import { type Refusal, refuse } from "@psytogen/flow";
import { Effect, Exit, Scope } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
	CHECKED_EVERY,
	moduleTroubles,
	watchModules,
} from "./module-health.js";

let scope: Scope.Closeable;
const close = () => Effect.runPromise(Scope.close(scope, Exit.void));

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00.000Z") });
	scope = Effect.runSync(Scope.make());
});
afterEach(async () => {
	await close();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const watching = async (first: Effect.Effect<string | undefined, Refusal>) => {
	let answer = first;
	const said = vi.spyOn(console, "error").mockReturnValue();
	const health = { "Stock.count": () => answer };
	await Effect.runPromise(
		watchModules([{}, { health }]).pipe(
			Effect.provideService(Scope.Scope, scope),
		),
	);
	await vi.advanceTimersByTimeAsync(CHECKED_EVERY / 2);
	return {
		answers: (next: typeof first) => {
			answer = next;
		},
		checked: async (times: number) => {
			await vi.advanceTimersByTimeAsync(times * CHECKED_EVERY);
			return moduleTroubles();
		},
		lines: () => said.mock.calls.splice(0).map(([line]) => line),
	};
};

test("what a check finds is told by its name, and in the log since when and why; a server that closes tells of nothing", async () => {
	const wrong = Effect.succeed("nothing is counted");
	const { answers, checked, lines } = await watching(wrong);
	expect(moduleTroubles()).toEqual([]);
	const found = ["Stock.count"];
	expect(await checked(1)).toEqual(found);
	const since = "since 2026-01-01T00:05:00.000Z";
	expect(lines()).toEqual([
		`health: Stock.count: ${since}: nothing is counted`,
	]);
	answers(Effect.succeed("nothing is left"));
	expect(await checked(2)).toEqual(found);
	expect(lines()).toEqual([`health: Stock.count: ${since}: nothing is left`]);
	answers(Effect.succeed(undefined));
	expect(await checked(2)).toEqual([]);
	expect(lines()).toEqual([
		`health: Stock.count: well again, after a trouble ${since}`,
	]);
	answers(wrong);
	expect(await checked(1)).toHaveLength(1);
	await close();
	expect(moduleTroubles()).toEqual([]);
	lines();
	await vi.advanceTimersByTimeAsync(7_200_000);
	expect(lines()).toEqual([]);
});

test.each([
	["is refused", refuse("it is away", "wait"), ": it is away"],
	["dies", Effect.die(new Error("broken")), ": broken"],
	["dies of nothing", Effect.die(undefined), ""],
	["never answers", Effect.never, ""],
])("a check that %s is itself told, and asked again", async (_, check, why) => {
	const { answers, checked, lines } = await watching(check);
	expect(await checked(1)).toHaveLength(1);
	expect(lines()).toEqual([
		expect.stringContaining(`Z: it could not be asked${why}`),
	]);
	answers(Effect.succeed(undefined));
	expect(await checked(2)).toEqual([]);
});
