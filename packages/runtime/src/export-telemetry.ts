import { randomUUID } from "node:crypto";
import { describeFailure } from "@psytogen/flow";
import {
	Cause,
	Duration,
	Effect,
	Exit,
	Fiber,
	Layer,
	Option,
	Redacted,
	Scope,
} from "effect";
import {
	FetchHttpClient,
	HttpBody,
	HttpClient,
	HttpClientError,
	HttpClientRequest,
	type HttpClientResponse,
} from "effect/http";
import * as Metric from "effect/Metric";
import {
	OtlpExporter,
	OtlpMetrics,
	OtlpResource,
	OtlpSerialization,
} from "effect/observability";
import { databaseAnsweredIn, databaseSilent, serverHealth } from "./health.js";
import {
	countInstances,
	measure,
	measureFromNow,
	measureNoMore,
	metricsOn,
	nameInMetrics,
	SERVER_STATES,
	type ServerState,
} from "./metrics.js";
import { pausedSince } from "./pause.js";
import { isTyped } from "./requests.js";
import { isStopping } from "./stop.js";
import {
	drawn,
	droppedSpans,
	dropSpans,
	type Ended,
	holdAgain,
	MOST_UNSENT,
	TRACES_SENT,
	takeSpans,
	traceFromNow,
	traceNoMore,
	traceRequest,
	tracesOn,
	unsentSpans,
} from "./traces.js";
import { unansweredStarts } from "./worker.js";

export const SENT_EVERY = 15_000;

const TAKEN_WITHIN = 5_000;

export const LAST_SENT_WITHIN = 1_000;

const LOOKED_EVERY = 250;

const SPANS_AT_ONCE = 500;

const tellState = (state: ServerState): void => {
	for (const each of SERVER_STATES)
		measure("psytogen.server.state", each === state ? 1 : 0, { server: each });
};

const look = Effect.gen(function* () {
	if (!metricsOn()) return;
	const { state } = yield* serverHealth;
	tellState(isStopping() ? "stopping" : state);
	measure("psytogen.starts.unanswered", unansweredStarts().length, {});
	const answered = databaseAnsweredIn();
	if (answered !== undefined)
		measure("psytogen.database.answer", answered / 1000, {});
	if (!databaseSilent()) yield* countInstances;
});

export interface TelemetryTo {
	readonly service: string;
	readonly endpoint: Option.Option<URL>;
	readonly traces?: Option.Option<URL> | undefined;
	readonly tracesSent?: Option.Option<number> | undefined;
	readonly headers: Option.Option<Redacted.Redacted<string>>;
}

const headersOf = (
	given: TelemetryTo["headers"],
): Readonly<Record<string, string>> => {
	if (Option.isNone(given)) return {};
	try {
		return Object.fromEntries(
			Redacted.value(given.value)
				.split(",")
				.filter((pair) => pair.trim() !== "")
				.map((pair) => {
					const at = pair.indexOf("=");
					const name = pair.slice(0, at).trim();
					const value = decodeURIComponent(pair.slice(at + 1).trim());
					if (at < 1) throw new Error("no name");
					new Headers([[name, value]]);
					return [name, value];
				}),
		);
	} catch {
		throw new Error(
			"OTEL_EXPORTER_OTLP_HEADERS is set but not read; next: give it as name=value, a comma between two, each value percent-encoded",
		);
	}
};

const told = (what: "metrics" | "traces", origin: string) => {
	let silent = false;
	const missed = (why: string) =>
		Effect.sync(() => {
			if (silent) return;
			silent = true;
			console.error(
				`${what}: ${origin} did not take them: ${why}; the server goes on without, and tries again; next: see OTEL_EXPORTER_OTLP_ENDPOINT${what === "traces" ? ", OTEL_EXPORTER_OTLP_TRACES_ENDPOINT" : ""} and OTEL_EXPORTER_OTLP_HEADERS`,
			);
		});
	const answered = ({ status }: HttpClientResponse.HttpClientResponse) =>
		status >= 200 && status < 300
			? Effect.sync(() => {
					if (silent) console.error(`${what}: ${origin} takes them again`);
					silent = false;
				})
			: missed(`it answered ${status}`);
	return HttpClient.transform(
		(
			sent: Effect.Effect<
				HttpClientResponse.HttpClientResponse,
				HttpClientError.HttpClientError
			>,
			request,
		) =>
			sent.pipe(
				Effect.timeoutOption(TAKEN_WITHIN),
				Effect.flatMap(
					Option.match({
						onNone: () =>
							Effect.fail(
								new HttpClientError.HttpClientError({
									reason: new HttpClientError.TransportError({ request }),
								}),
							),
						onSome: Effect.succeed,
					}),
				),
				Effect.tap(answered),
				Effect.tapError(() => missed("it did not answer")),
			),
	);
};

const clientTo = (what: "metrics" | "traces", origin: string) =>
	Effect.map(HttpClient.HttpClient, told(what, origin));

const addressOf = (variable: string, given: URL): URL => {
	const url = new URL(given);
	const wrong =
		url.protocol !== "http:" && url.protocol !== "https:"
			? "it is no http or https address; next: correct it (.env.example names each)"
			: url.username !== "" || url.password !== ""
				? "it holds a name or a password, which no request may; next: give them in OTEL_EXPORTER_OTLP_HEADERS"
				: undefined;
	if (wrong !== undefined)
		throw new Error(`${variable} is set but not read: ${wrong}`);
	return url;
};

const under = (base: URL, path: string): URL => {
	const url = new URL(base);
	url.pathname = `${url.pathname.replace(/\/$/, "")}${path}`;
	return url;
};

const shareOf = (given: TelemetryTo["tracesSent"]): number => {
	const share = Option.getOrElse(given ?? Option.none(), () => TRACES_SENT);
	if (share >= 0 && share <= 1) return share;
	throw new Error(
		"OTEL_TRACES_SAMPLER_ARG is set but not read: it is no number from 0 to 1; next: give the share of traces to send, 0.1 for one in ten",
	);
};

const spanSender = (
	url: URL,
	headers: Readonly<Record<string, string>>,
	resource: OtlpResource.Resource,
) =>
	Effect.gen(function* () {
		let busy = false;
		let taken = true;
		const client = yield* clientTo("traces", url.origin);
		const post = (spans: readonly Ended[]) =>
			client
				.execute(
					HttpClientRequest.post(url.href, { headers }).pipe(
						HttpClientRequest.setBody(
							HttpBody.jsonUnsafe({
								resourceSpans: [
									{
										resource,
										scopeSpans: [
											{
												scope: { name: "psytogen" },
												spans: spans.map(drawn),
											},
										],
									},
								],
							}),
						),
					),
				)
				.pipe(
					Effect.tap((answer) => Effect.ignore(answer.arrayBuffer)),
					Effect.map(({ status }) => status),
					Effect.provideService(HttpClient.TracerPropagationEnabled, false),
					Effect.withTracerEnabled(false),
				);
		const send = Effect.suspend(() => {
			if (busy || unsentSpans() === 0) return Effect.void;
			busy = true;
			const spans = takeSpans();
			return post(spans).pipe(
				Effect.onExit((exit) =>
					Effect.sync(() => {
						busy = false;
						const status = Exit.isSuccess(exit) ? exit.value : undefined;
						taken = status !== undefined && status >= 200 && status < 300;
						if (taken) return;
						if (status === undefined || status === 429 || status >= 500)
							holdAgain(spans);
						else dropSpans(spans.length);
					}),
				),
				Effect.ignore,
			);
		});
		const scope = yield* Effect.scope;
		yield* Scope.addFinalizer(
			scope,
			Effect.asVoid(
				Effect.timeoutOption(Effect.interruptible(send), LAST_SENT_WITHIN),
			),
		);
		return {
			now: Effect.asVoid(Effect.forkIn(send, scope)),
			many: () => taken && !busy && unsentSpans() >= SPANS_AT_ONCE,
		};
	});

const tellDropped = (): void => {
	const count = droppedSpans();
	if (count > 0)
		console.error(
			`traces: ${count} spans were dropped, not taken by the collector or the oldest of more than ${MOST_UNSENT} held`,
		);
};

let sending: Fiber.Fiber<void> | undefined;

export const exportTelemetry = (to: TelemetryTo): Effect.Effect<void> =>
	Effect.sync(() => {
		if (telemetryOn()) return;
		const base = Option.getOrUndefined(
			Option.map(to.endpoint, (given) =>
				addressOf("OTEL_EXPORTER_OTLP_ENDPOINT", given),
			),
		);
		const own = Option.getOrUndefined(
			Option.map(to.traces ?? Option.none<URL>(), (given) =>
				addressOf("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", given),
			),
		);
		const spansTo =
			own ?? (base === undefined ? undefined : under(base, "/v1/traces"));
		if (spansTo === undefined) return;
		const share = shareOf(to.tracesSent);
		const headers = headersOf(to.headers);
		if (share > 0) traceFromNow(share);
		else if (base === undefined) return;
		const registry = base === undefined ? new Map() : measureFromNow();
		const loop = Effect.gen(function* () {
			const { flush } = yield* OtlpExporter.Flusher;
			const scope = yield* Effect.scope;
			const resource = {
				serviceName: to.service,
				attributes: { "service.instance.id": randomUUID() },
			};
			if (base !== undefined)
				yield* OtlpMetrics.make({
					url: under(base, "/v1/metrics").href,
					headers,
					resource,
					exportInterval: Duration.infinity,
					shutdownTimeout: LAST_SENT_WITHIN,
				}).pipe(
					Effect.provideServiceEffect(
						HttpClient.HttpClient,
						clientTo("metrics", base.origin),
					),
					Scope.provide(yield* Scope.fork(scope, "sequential")),
				);
			const spans = tracesOn()
				? yield* spanSender(
						spansTo,
						headers,
						yield* OtlpResource.fromConfig(resource),
					).pipe(Scope.provide(yield* Scope.fork(scope, "sequential")))
				: undefined;
			while (true) {
				yield* look;
				const was = [pausedSince() === undefined, isStopping()].join();
				yield* Effect.forkScoped(flush);
				tellDropped();
				if (spans !== undefined) yield* spans.now;
				for (let left = SENT_EVERY; left > 0; left -= LOOKED_EVERY) {
					yield* Effect.sleep(LOOKED_EVERY);
					if (spans?.many()) yield* spans.now;
					if ([pausedSince() === undefined, isStopping()].join() !== was) break;
				}
			}
		});
		sending = Effect.runFork(
			Effect.acquireUseRelease(
				Scope.make("parallel"),
				(scope) => Scope.provide(loop, scope),
				Scope.close,
			).pipe(
				Effect.provide([
					OtlpExporter.layerFlusher,
					OtlpSerialization.layerJson,
					FetchHttpClient.layer,
					// A redirect followed would hand the secret header to another host.
					Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual" }),
				]),
				Effect.provideService(Metric.MetricRegistry, registry),
				Effect.catchCause((cause) =>
					Effect.sync(() => {
						if (Cause.hasInterruptsOnly(cause)) return;
						measureNoMore();
						traceNoMore();
						console.error(
							`metrics: none are sent until the server starts again, nor traces: ${describeFailure(Cause.squash(cause))}; next: see OTEL_RESOURCE_ATTRIBUTES, a name=value pair each, a comma between two, each value percent-encoded`,
						);
					}),
				),
			),
		);
	});

export const telemetryOn = (): boolean => metricsOn() || tracesOn();

export const lastTelemetry = async (): Promise<void> => {
	if (sending === undefined) return;
	tellState("stopping");
	await Effect.runPromise(Fiber.interrupt(sending));
	sending = undefined;
	tellDropped();
	measureNoMore();
	traceNoMore();
};

const NO_ROUTE = "no route";
const BATCH = "a batch of typed calls";

export const nameRoute = (route: {
	readonly method: string | readonly string[];
	readonly url: string;
}): void =>
	nameInMetrics(
		"route",
		[route.method].flat().map((method) => `${method} ${route.url}`),
	);

const toolCall = (name: unknown): string => `POST /mcp ${String(name)}`;

export const nameTools = (tools: readonly { readonly name: string }[]): void =>
	nameInMetrics(
		"route",
		tools.map(({ name }) => toolCall(name)),
	);

export const nameTypedCalls = (router: {
	readonly _def: { readonly procedures: object };
}): void =>
	nameInMetrics("route", [
		NO_ROUTE,
		BATCH,
		...Object.keys(router._def.procedures),
	]);

type Answered = {
	readonly method: string;
	readonly params?: unknown;
	readonly body?: unknown;
	readonly routeOptions: { readonly url?: string | undefined };
};

const routeOf = (request: Answered): string => {
	const { url } = request.routeOptions;
	if (url === undefined) return NO_ROUTE;
	const said = request.body as
		| {
				readonly method?: unknown;
				readonly params?: { readonly name?: unknown };
		  }
		| null
		| undefined;
	if (url === "/mcp" && said?.method === "tools/call")
		return toolCall(said.params?.name);
	if (!isTyped(request)) return `${request.method} ${url}`;
	const path = String((request.params as { path?: unknown }).path);
	return path.includes(",") ? BATCH : path;
};

export const measureRequest = async (
	request: Answered,
	reply: { readonly statusCode: number; readonly elapsedTime: number },
): Promise<void> => {
	const route = routeOf(request);
	traceRequest(request, route, reply);
	measure("psytogen.request.duration", reply.elapsedTime / 1000, {
		route,
		status: `${Math.floor(reply.statusCode / 100)}xx`,
	});
};
