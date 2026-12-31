import { createTRPCUntypedClient } from "@trpc/client";
import { expect, test, vi } from "vitest";
import { problemOf, UNREACHED } from "./live.ts";
import { linksFor, type Transport } from "./trpc.ts";

const fetched: string[] = [];
const opened: string[] = [];

const fakeFetch: Transport["fetch"] = async (input) => {
	fetched.push(String(input));
	return new Response(JSON.stringify([{ result: { data: null } }]), {
		headers: { "content-type": "application/json" },
	});
};

class FakeEventSource extends EventTarget {
	readonly url: string;
	readyState = 0;
	constructor(url: string | URL) {
		super();
		this.url = String(url);
		opened.push(this.url);
	}
	close(): void {
		this.readyState = 2;
	}
}

const LONGEST = 400;

const client = createTRPCUntypedClient({
	links: linksFor(
		{
			fetch: fakeFetch,
			EventSource: FakeEventSource as unknown as typeof EventSource,
		},
		LONGEST,
	),
});

test("a query goes to fetch, batched on /trpc, and opens no event source", async () => {
	fetched.length = 0;
	opened.length = 0;
	await expect(client.query("probe.read", { id: "one" })).resolves.toBeNull();
	expect(fetched).toHaveLength(1);
	expect(fetched[0]).toMatch(/^\/trpc\/probe\.read\?batch=1&input=/);
	expect(opened).toEqual([]);
});

test("a subscription opens an event source on /trpc and calls no fetch", async () => {
	fetched.length = 0;
	opened.length = 0;
	const subscription = client.subscription(
		"probe.watch",
		{ id: "one", after: 0 },
		{},
	);
	while (opened.length === 0) {
		await new Promise((resolve) => setTimeout(resolve, 1));
	}
	subscription.unsubscribe();
	expect(opened).toHaveLength(1);
	expect(opened[0]).toMatch(/^\/trpc\/probe\.watch\?input=/);
	expect(fetched).toEqual([]);
});

const answering: Transport["fetch"] = async (input) => {
	const url = String(input);
	fetched.push(url);
	const names = (url.split("?")[0] ?? "").split("/").at(-1) ?? "";
	const one = { result: { data: null } };
	return new Response(
		JSON.stringify(
			url.includes("?batch=1") ? names.split(",").map(() => one) : one,
		),
		{ headers: { "content-type": "application/json" } },
	);
};

const bounded = createTRPCUntypedClient({
	links: linksFor({ fetch: answering }, LONGEST),
});

test("calls made together go as one request while its URL fits, and as several, each within the bound, when it would not; every call is answered", async () => {
	fetched.length = 0;
	const few = ["a", "b"].map((id) => bounded.query("probe.read", { id }));
	await expect(Promise.all(few)).resolves.toEqual([null, null]);
	expect(fetched).toHaveLength(1);
	fetched.length = 0;
	const many = Array.from({ length: 8 }, (_, i) =>
		bounded.query("probe.read", { id: `${i}`.padEnd(LONGEST / 4, "x") }),
	);
	await expect(Promise.all(many)).resolves.toHaveLength(8);
	expect(fetched.length).toBeGreaterThan(1);
	for (const url of fetched) {
		expect(url).toContain("?batch=1");
		expect(url.length).toBeLessThanOrEqual(LONGEST);
	}
	const sent = fetched.flatMap((url) =>
		(url.split("?")[0] ?? "").split("/").at(-1)?.split(","),
	);
	expect(sent).toHaveLength(8);
});

test("a call whose URL passes the bound alone is sent by itself, not refused, beside a batch of the others", async () => {
	fetched.length = 0;
	const long = "x".repeat(LONGEST);
	const calls = [
		bounded.query("probe.read", { id: "a" }),
		bounded.query("probe.read", { id: long }),
		bounded.query("probe.read", { id: "b" }),
	];
	await expect(Promise.all(calls)).resolves.toEqual([null, null, null]);
	expect(fetched).toHaveLength(2);
	const alone = fetched.find((url) => !url.includes("?batch=1"));
	expect(alone).toMatch(/^\/trpc\/probe\.read\?input=/);
	expect(alone?.length).toBeGreaterThan(LONGEST);
});

test("writes made together are one request whatever their inputs' length: the inputs are in its body", async () => {
	fetched.length = 0;
	const long = "x".repeat(LONGEST);
	const writes = ["a", "b"].map((id) =>
		bounded.mutation("probe.write", { id: id + long }),
	);
	await expect(Promise.all(writes)).resolves.toEqual([null, null]);
	expect(fetched).toEqual(["/trpc/probe.write,probe.write?batch=1"]);
});

test("a call that never reached the server fails in the one line that says so", async () => {
	vi.stubGlobal("window", { location: new URL("http://127.0.0.1/") });
	vi.stubGlobal("fetch", async () => {
		throw new TypeError("Failed to fetch");
	});
	try {
		const failed = await createTRPCUntypedClient({ links: linksFor() })
			.query("probe.read")
			.catch(problemOf);
		expect(failed).toBe(UNREACHED);
	} finally {
		vi.unstubAllGlobals();
	}
});
