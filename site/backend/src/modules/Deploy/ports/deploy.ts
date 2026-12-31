import { port, type Refusal } from "@psytogen/flow";
import { Effect } from "effect";

export type Rollout = {
	readonly title: string;
	/** Whether it runs `deploy/pre-deploy.sh` before the new version starts. */
	readonly runsBefore: boolean;
	/** For how many seconds both versions run at once, where it says. */
	readonly overlap: number | undefined;
	readonly queues: boolean;
	/** What serves where a deploy fails, to follow "where one fails,". */
	readonly failed: string;
};

export interface Deploy {
	readonly rollout: () => Effect.Effect<Rollout>;
	readonly prepare: () => Effect.Effect<void, Refusal>;
	/** The name of each setting the host gives the server, never a value. */
	readonly held: () => Effect.Effect<readonly string[], Refusal>;
	/** Builds this directory's `Dockerfile` and puts it live, by `deploy/pre-deploy.sh` first and `/health` last. Ends once it serves; refused where it does not. */
	readonly live: () => Effect.Effect<void, Refusal>;
	readonly logs: () => Effect.Effect<void, Refusal>;
	/** `sh /app/deploy/shell.sh` in the running server. */
	readonly shell: () => Effect.Effect<void, Refusal>;
}

/** Calls `rollout` alone: the others act on the host, so an adapter's own test runs them against a stand-in for it. */
const contract = (adapter: Deploy) =>
	Effect.gen(function* () {
		const { title, failed } = yield* adapter.rollout();
		if (title.trim() === "" || failed.trim() === "") {
			return yield* Effect.die(
				new Error("the deploy port: rollout names the host and what serves"),
			);
		}
	});

export const deployPort = port("deploy", contract);
