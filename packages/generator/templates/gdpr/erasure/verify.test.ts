import { retention } from "@psytogen/runtime";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { openStore } from "../../providers/offers/offers.ts";
import { registration } from "./registration.ts";

vi.mock("./retentions.ts", () => ({
	chats: retention({ kind: "Order.fulfill", after: "30 days" }),
}));

test("a server whose period names nothing the project holds stops as it starts, in words, before it asks a database", async () => {
	await expect(
		Effect.runPromise(
			Effect.scoped(openStore("postgres://127.0.0.1:1/none", [registration])),
		),
	).rejects.toThrow(
		"the retention of Order.fulfill: it names nothing this project holds: name an entry of holdings.ts",
	);
});
