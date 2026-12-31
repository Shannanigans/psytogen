import {
	closeSync,
	openSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { gateway, type Refusal } from "@psytogen/flow";
import { Effect, Exit } from "effect";

type Written =
	| string
	| ((write: (part: string) => void) => Effect.Effect<unknown, Refusal>);

export const outFile = gateway(
	(path: string, written: Written) =>
		typeof written === "string"
			? Effect.sync(() => writeFileSync(path, written))
			: Effect.suspend(() => {
					const temporary = `${path}.${process.pid}.tmp`;
					return Effect.acquireUseRelease(
						Effect.sync(() => openSync(temporary, "w")),
						(fd) => {
							let unwritten: { readonly error: unknown } | undefined;
							return Effect.catch(
								written((part) => {
									try {
										writeFileSync(fd, part);
									} catch (error) {
										unwritten = { error };
										throw error;
									}
								}),
								(refusal) =>
									unwritten === undefined
										? Effect.fail(refusal)
										: Effect.die(unwritten.error),
							);
						},
						(fd, exit) =>
							Effect.sync(() => {
								closeSync(fd);
								if (Exit.isFailure(exit)) rmSync(temporary, { force: true });
							}),
					).pipe(
						Effect.andThen(
							Effect.sync(() => {
								try {
									renameSync(temporary, path);
								} catch (error) {
									rmSync(temporary, { force: true });
									throw error;
								}
							}),
						),
					);
				}),
	{ sends: true, reaches: "the file system" },
);
