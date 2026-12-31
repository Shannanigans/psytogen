import { createServer } from "node:http";
import { type AddressInfo, Socket } from "node:net";
import { Effect, Option, Redacted } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import {
	exportTelemetry,
	LAST_SENT_WITHIN,
	lastTelemetry,
} from "./export-telemetry.js";
import { countRefusal, metricsOn } from "./metrics.js";
import { traceRequest, tracesOn, unsentSpans } from "./traces.js";

afterEach(async () => {
	await lastTelemetry();
	vi.restoreAllMocks();
});

const start = (endpoint: string | undefined, headers?: string) =>
	Effect.runPromise(
		exportTelemetry({
			service: "shop",
			endpoint: Option.map(
				Option.fromUndefinedOr(endpoint),
				(at) => new URL(at),
			),
			headers: Option.map(Option.fromUndefinedOr(headers), Redacted.make),
		}),
	);

const collector = async (answers: boolean) => {
	const got: { url: string; header: unknown; body: string }[] = [];
	const server = createServer((request, reply) => {
		let body = "";
		request.on("data", (part) => {
			body += part;
		});
		request.on("end", () => {
			got.push({
				url: request.url ?? "",
				header: request.headers["x-key"],
				body,
			});
			if (answers) reply.end("{}");
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	return {
		got,
		at: `http://127.0.0.1:${port}`,
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
};

test("what is measured last is sent as the server closes, to /v1/metrics under the address, with its header", async () => {
	const { got, at, close } = await collector(true);
	await start(`${at}/in/`, "x-key=a%20b");
	await vi.waitFor(() => expect(got).toHaveLength(1));
	countRefusal("conflict");
	await lastTelemetry();
	close();
	expect(got).toHaveLength(2);
	expect(got[1]).toMatchObject({ url: "/in/v1/metrics", header: "a b" });
	expect(got[1]?.body).toContain("psytogen.refusals");
	expect(got[1]?.body).toContain("stopping");
});

test("a collector that never answers holds a close no longer than its bound", async () => {
	const { got, at, close } = await collector(false);
	await start(at);
	await vi.waitFor(() => expect(got).toHaveLength(1));
	const from = performance.now();
	await lastTelemetry();
	expect(performance.now() - from).toBeLessThan(LAST_SENT_WITHIN + 500);
	close();
});

test("a collector that is down is one line, and a header that cannot be read is refused without its words", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const { at, close } = await collector(true);
	close();
	await start(at);
	await vi.waitFor(() => expect(log).toHaveBeenCalled());
	await lastTelemetry();
	expect(log.mock.calls).toEqual([
		[expect.stringMatching(/^metrics: .* did not take them: /)],
	]);
	await expect(start(at, "secret")).rejects.toThrow(/^(?!.*secret).*HEADERS/);
	await expect(start("http://ada:secret@127.0.0.1:1")).rejects.toThrow(
		/^(?!.*secret).*ENDPOINT/,
	);
	expect(metricsOn()).toBe(false);
});

test("a redirect is not followed, so the header reaches no other host", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const other = await collector(true);
	const moved = createServer((_, reply) =>
		reply.writeHead(307, { location: other.at }).end(),
	);
	await new Promise<void>((done) => moved.listen(0, "127.0.0.1", done));
	const { port } = moved.address() as AddressInfo;
	await start(`http://127.0.0.1:${port}`, "x-key=secret");
	answered();
	await vi.waitFor(() => expect(log).toHaveBeenCalled());
	await lastTelemetry();
	moved.close();
	other.close();
	expect(other.got).toEqual([]);
	expect(log.mock.calls.flat().sort()).toEqual([
		expect.stringMatching(/^metrics: .* did not take them: it answered 307/),
		expect.stringMatching(/^traces: 1 spans were dropped/),
		expect.stringMatching(/^traces: .* did not take them: it answered 307/),
	]);
});

test("with no address nothing begins, and with one a connection does", async () => {
	const { got, at, close } = await collector(true);
	const timers = vi.spyOn(globalThis, "setTimeout");
	const connected = vi.spyOn(Socket.prototype, "connect");
	await start(undefined, "x-key=1");
	await new Promise((done) => setImmediate(done));
	expect(metricsOn()).toBe(false);
	expect(timers).not.toHaveBeenCalled();
	expect(connected).not.toHaveBeenCalled();
	await start(at);
	await vi.waitFor(() => expect(got).toHaveLength(1));
	expect(connected).toHaveBeenCalled();
	expect(timers).toHaveBeenCalled();
	close();
});

const spans = (endpoint: string | undefined, traces?: string, share?: number) =>
	Effect.runPromise(
		exportTelemetry({
			service: "shop",
			endpoint: Option.map(
				Option.fromUndefinedOr(endpoint),
				(at) => new URL(at),
			),
			headers: Option.none(),
			traces: Option.map(Option.fromUndefinedOr(traces), (at) => new URL(at)),
			tracesSent: Option.fromUndefinedOr(share),
		}),
	);

const answered = () =>
	traceRequest({ routeOptions: {} }, "GET /x", {
		statusCode: 200,
		elapsedTime: 1,
	});

test("the last spans are sent as the server closes, to the traces' own address, with no metrics where that alone is named", async () => {
	const { got, at, close } = await collector(true);
	await spans(undefined, `${at}/in/spans`);
	expect(metricsOn()).toBe(false);
	answered();
	await lastTelemetry();
	expect(got.map(({ url }) => url)).toEqual(["/in/spans"]);
	expect(
		JSON.parse(got[0]?.body ?? "").resourceSpans[0].scopeSpans[0].spans,
	).toHaveLength(1);
	expect(tracesOn()).toBe(false);
	close();
});

test("traces are sent to another machine, a share of none sends none, and one that is no share stops the start", async () => {
	await spans(undefined, "https://traces.example.com/v1/traces");
	expect(tracesOn()).toBe(true);
	await lastTelemetry();
	await spans(undefined, "http://127.0.0.1:1/v1/traces", 0);
	expect(tracesOn()).toBe(false);
	await lastTelemetry();
	await expect(spans("http://127.0.0.1:1", undefined, 2)).rejects.toThrow(
		"OTEL_TRACES_SAMPLER_ARG",
	);
});

test("a collector that never answers holds the stop no longer with spans than without", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const { at, close } = await collector(false);
	await spans(at);
	answered();
	const from = Date.now();
	await lastTelemetry();
	expect(Date.now() - from).toBeLessThan(LAST_SENT_WITHIN + 500);
	close();
});

test("spans a collector does not take are held for it, told once, and sent when it takes them", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const got: string[] = [];
	let status = 503;
	const server = createServer((request, reply) => {
		let body = "";
		request.on("data", (part) => {
			body += part;
		});
		request.on("end", () => {
			got.push(body);
			reply.writeHead(status).end("{}");
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	await spans(undefined, `http://127.0.0.1:${port}/v1/traces`);
	for (let k = 0; k < 500; k += 1) answered();
	await vi.waitFor(() => expect(got).toHaveLength(1));
	await vi.waitFor(() => expect(unsentSpans()).toBe(500));
	expect(log.mock.calls).toEqual([
		[expect.stringMatching(/^traces: .* did not take them: it answered 503/)],
	]);
	status = 200;
	await lastTelemetry();
	server.close();
	expect(got).toHaveLength(2);
	expect(
		JSON.parse(got[1] ?? "").resourceSpans[0].scopeSpans[0].spans,
	).toHaveLength(500);
	expect(log).toHaveBeenLastCalledWith(
		expect.stringMatching(/^traces: .* takes them again$/),
	);
});
