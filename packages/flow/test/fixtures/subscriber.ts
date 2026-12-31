import { appendFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { NodeRuntime } from "@effect/platform-node";
import { postgresStore } from "@psytogen/flow";
import { Effect, Stream } from "effect";

const DATABASE_URL = process.env.DATABASE_URL ?? "";
const ENTITY = process.env.ENTITY ?? "";
const FROM = Number(process.env.FROM ?? 0);
const OUT = process.env.OUT ?? "";
if (!DATABASE_URL || !ENTITY || !isAbsolute(OUT) || !Number.isInteger(FROM)) {
	console.error(
		"subscriber: DATABASE_URL, ENTITY, an integer FROM and an absolute OUT are needed; refusing to start",
	);
	process.exit(64);
}

const stamp = () => performance.timeOrigin + performance.now();

NodeRuntime.runMain(
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* postgresStore(DATABASE_URL);
			yield* store.setup;
			yield* store
				.subscribe(ENTITY, { from: FROM })
				.pipe(
					Stream.runForEach((fact) =>
						Effect.sync(() => appendFileSync(OUT, `${fact.seq} ${stamp()}\n`)),
					),
				);
		}),
	),
);
