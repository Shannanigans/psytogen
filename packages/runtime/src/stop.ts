import type { Server, ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { describeFailure } from "@psytogen/flow";
import type { StopWork } from "./worker.js";

export const STOPPED_WITHIN = 60_000;

const TO_CLOSE = 3_000;

export interface Stoppable {
	readonly server: Server;
	readonly close: () => PromiseLike<unknown>;
}

let stopping = false;

export const isStopping = (): boolean => stopping;

const isFollow = (answer: ServerResponse): boolean =>
	String(answer.getHeader("content-type")).startsWith("text/event-stream");

export function stopOnSignal(host: Stoppable) {
	const { server } = host;
	const open = new Set<ServerResponse>();
	const told: StopWork[] = [];
	stopping = false;
	server.prependListener("request", (_request, answer: ServerResponse) => {
		if (stopping) answer.shouldKeepAlive = false;
		open.add(answer);
		answer.once("close", () => open.delete(answer));
	});
	const unanswered = () => [...open].filter((each) => !isFollow(each)).length;
	const fail = (line: string) =>
		process.stderr.write(`stop: ${line}\n`, () => process.exit(1));
	const stop = async () => {
		if (!server.listening) process.exit();
		setTimeout(() => {
			const left = unanswered();
			fail(
				`not done within ${STOPPED_WITHIN / 1000} s, so it ends at once; still open: ${left > 0 ? `${left} ${left === 1 ? "request" : "requests"}` : "the worker or the store, whose database has not answered"}`,
			);
		}, STOPPED_WITHIN);
		const steps = Promise.all(
			told.map((each) => each(STOPPED_WITHIN - TO_CLOSE)),
		);
		server.close();
		for (const answer of open) answer.shouldKeepAlive = false;
		while (unanswered() > 0) await sleep(50);
		const cut = (await steps).reduce((sum, each) => sum + each, 0);
		await host.close();
		if (cut === 0) return process.exit();
		process.stderr.write(
			`stop: ${cut} ${cut === 1 ? "flow still ran" : "flows still ran"} after ${(STOPPED_WITHIN - TO_CLOSE) / 1000} s and ${cut === 1 ? "was" : "were"} cut; the next worker takes up what ${cut === 1 ? "it" : "each"} left, a step not recorded from its top\n`,
			() => process.exit(),
		);
	};
	process.on("SIGTERM", () => {
		if (stopping) return;
		stopping = true;
		stop().catch((error) => fail(`failed: ${describeFailure(error)}`));
	});
	return (each: StopWork): void => {
		told.push(each);
	};
}
