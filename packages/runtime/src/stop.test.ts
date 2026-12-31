import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { STOPPED_WITHIN, stopOnSignal } from "./stop.js";

const signals = new Set(process.listeners("SIGTERM"));
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	for (const each of process.listeners("SIGTERM")) {
		if (!signals.has(each)) process.off("SIGTERM", each);
	}
});

async function served() {
	const exits: unknown[] = [];
	vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
		exits.push(code ?? 0);
	}) as never);
	const lines: string[] = [];
	vi.spyOn(process.stderr, "write").mockImplementation(((
		line: string,
		written?: () => void,
	) => {
		lines.push(line);
		written?.();
		return true;
	}) as never);
	let answer = () => {};
	const server = http.createServer((request, reply) => {
		if (request.url === "/follow") {
			reply.setHeader("content-type", "text/event-stream");
			reply.write("data: 1\n\n");
			return;
		}
		answer = () => reply.end("whole");
	});
	const close = vi.fn(async () => server.closeAllConnections());
	const told = vi.fn(async () => 0);
	stopOnSignal({ server, close })(told);
	await new Promise<void>((resolve) =>
		server.listen(0, "127.0.0.1", () => resolve()),
	);
	const { port } = server.address() as AddressInfo;
	const arrived = () =>
		new Promise((resolve) => server.once("request", resolve));
	const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
	return {
		server,
		exits,
		lines,
		close,
		told,
		arrived,
		get,
		answer: () => answer(),
	};
}

test("at a SIGTERM the request in flight is answered before the server closes, a follow holds nothing back, another SIGTERM changes nothing, and it exits 0", async () => {
	const { exits, lines, close, told, arrived, get, answer } = await served();
	await get("/follow");
	const seen = arrived();
	const held = get("/held");
	await seen;
	process.emit("SIGTERM");
	process.emit("SIGTERM");
	expect(told).toHaveBeenCalledTimes(1);
	await expect(get("/held")).rejects.toThrow();
	expect(close).not.toHaveBeenCalled();
	answer();
	const reply = await held;
	expect(reply.headers.get("connection")).toBe("close");
	expect(await reply.text()).toBe("whole");
	await vi.waitFor(() => expect(exits).toEqual([0]));
	expect(close).toHaveBeenCalledTimes(1);
	expect(lines).toEqual([]);
});

test("it closes once the steps running have ended, and says how many flows it cut, exiting 0", async () => {
	const { exits, lines, close, told } = await served();
	let ended = (_cut: number) => {};
	told.mockReturnValue(
		new Promise((resolve) => {
			ended = resolve;
		}),
	);
	process.emit("SIGTERM");
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(told).toHaveBeenCalledWith(57_000);
	expect(close).not.toHaveBeenCalled();
	ended(2);
	await vi.waitFor(() => expect(exits).toEqual([0]));
	expect(close).toHaveBeenCalledTimes(1);
	expect(lines).toEqual([
		"stop: 2 flows still ran after 57 s and were cut; the next worker takes up what each left, a step not recorded from its top\n",
	]);
});

test("a stop not done in time exits 1, what is still open in one line", async () => {
	const { server, exits, lines, arrived, get } = await served();
	const seen = arrived();
	const held = get("/held").catch(() => {});
	await seen;
	vi.useFakeTimers({ toFake: ["setTimeout"] });
	process.emit("SIGTERM");
	vi.advanceTimersByTime(STOPPED_WITHIN);
	expect(exits).toEqual([1]);
	expect(lines).toEqual([
		"stop: not done within 60 s, so it ends at once; still open: 1 request\n",
	]);
	server.closeAllConnections();
	await held;
});
