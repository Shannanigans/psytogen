import { memoryStore, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, expect, test } from "vitest";
import { ANSWERED_AFTER_MS } from "../../modules/Waitlist/address.ts";
import { registration } from "../../modules/Waitlist/registration.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { buildApp } from "./app.ts";

const ID = "a".repeat(32);

const EMAIL = "ada@example.org";

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

test("a press to join, whose write takes half the floor, one that writes nothing, and a press to leave are each answered at the same floor, however the procedure's path is spelled", async () => {
	const inner = memoryStore();
	const slow: Store = {
		...inner,
		append: (writes, options) =>
			Effect.andThen(
				Effect.sleep(ANSWERED_AFTER_MS / 2),
				inner.append(writes, options),
			),
	};
	useFlowStore(slow);
	useFlows(registration.flows);
	const app = buildApp();
	const press = (url: string, payload: object) =>
		app.inject({ method: "POST", url, payload });
	try {
		// The first request of a process is slower than its floor by the code it loads.
		await press("/trpc/waitlist.leave", { email: EMAIL });
		const took = [];
		for (const [url, payload] of [
			["/trpc/waitlist.joinStart", { id: ID, email: EMAIL }],
			["/trpc/waitlist.joinStart", { id: ID, email: EMAIL }],
			["/trpc/waitlist%2EjoinStart", { id: "b".repeat(32), email: EMAIL }],
			["/trpc/waitlist.leave", { email: EMAIL }],
			["/trpc/waitlist%2Eleave", { email: EMAIL }],
		] as const) {
			const sent = performance.now();
			expect((await press(url, payload)).statusCode).toBe(200);
			took.push(performance.now() - sent);
		}
		for (const each of took) {
			// A timer may fire up to a millisecond before its time.
			expect(each).toBeGreaterThanOrEqual(ANSWERED_AFTER_MS - 1);
			expect(Math.abs(each - (took[0] ?? 0))).toBeLessThan(
				ANSWERED_AFTER_MS / 4,
			);
		}
	} finally {
		await app.close();
	}
});
