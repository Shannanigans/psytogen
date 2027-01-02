import { adapter, refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { type Deploy, deployPort } from "../../../ports/deploy.ts";
import {
	askedOnTerminal,
	liveOnTerminal,
	onTerminal,
	printedBy,
	shellOnTerminal,
} from "../../../terminal.ts";

const SERVER = ["--service", "server"];

const parsed = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

const isRecord = (json: unknown): json is Readonly<Record<string, unknown>> =>
	typeof json === "object" && json !== null && !Array.isArray(json);

const answered = <A>(
	args: readonly string[],
	read: (json: unknown) => A | undefined,
) =>
	Effect.flatMap(printedBy("railway", args), (text) => {
		const found = read(parsed(text));
		return found === undefined
			? refuse(
					`railway ${args.join(" ")} answered in a form this adapter does not read`,
					"update Railway's command line, or correct the adapter",
					"unavailable",
				)
			: Effect.succeed(found);
	});

export const railway = adapter(
	deployPort,
	"railway",
	(): Deploy => ({
		rollout: () =>
			Effect.succeed({
				title: "Railway",
				runsBefore: true,
				overlap: undefined,
				queues: false,
				failed:
					"the deployment is marked failed and the older version serves on",
			}),
		prepare: () =>
			Effect.gen(function* () {
				yield* askedOnTerminal(
					"railway",
					["config", "apply"],
					"read what railway config plan prints, then run railway config apply --yes and, where the server has no domain, railway domain --service server",
				);
				const domains = yield* answered(
					["domain", "list", ...SERVER, "--json"],
					(json) =>
						isRecord(json) && Array.isArray(json.domains)
							? json.domains
							: undefined,
				);
				if (domains.length > 0) return;
				yield* onTerminal("railway", ["domain", ...SERVER]).pipe(
					Effect.mapError((refused) => ({
						...refused,
						next: "wait a minute and run pnpm command deploy.prepare again, which makes nothing twice; refused once more, mend what it printed",
					})),
				);
			}),
		held: () =>
			answered(["variable", "list", ...SERVER, "--json"], (json) =>
				isRecord(json) ? Object.keys(json) : undefined,
			),
		live: () => liveOnTerminal("railway", ["up", ...SERVER, "--ci"]),
		logs: () =>
			onTerminal("railway", [
				"logs",
				...SERVER,
				"--deployment",
				"--latest",
				"--lines",
				"500",
			]),
		shell: () =>
			shellOnTerminal("railway", [
				"ssh",
				...SERVER,
				"sh",
				"/app/deploy/shell.sh",
			]),
	}),
);
