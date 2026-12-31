import { Caller, FileRef, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { MOST_MESSAGE_FILES, NONE } from "../../Journal/limits.ts";
import { stored } from "../gateways/stored.ts";
import { KEEP_REFUSED, mayKeep } from "../rule.ts";

/** The same words whether or not another person keeps the file, so a refusal says nothing of it. */
export const NOT_HELD = {
	reason: (at: number) =>
		`file ${at} of the message is none you uploaded, of its size and kind`,
	next: "upload the file, then send the reference it answers",
};

export const held = service({
	name: "held",
	description:
		"Answers the files a message names once each is the caller's own, kept under their id with its size and kind, before the message is sent: refused, in the same words whether or not another person keeps it, for a caller with no person's files where it names any, and where it names more than MOST_MESSAGE_FILES.",
	input: Schema.Struct({ files: Schema.Array(FileRef) }),
	run: ({ files }) =>
		Effect.gen(function* () {
			if (files.length === 0) return files;
			const caller = yield* Caller;
			if (!mayKeep(caller) || caller.user === undefined) {
				return yield* refuse(KEEP_REFUSED.reason, KEEP_REFUSED.next);
			}
			const most: number | typeof NONE = MOST_MESSAGE_FILES;
			if (most !== NONE && files.length > most) {
				return yield* refuse(
					`a message names at most ${most} files, and this one ${files.length}`,
					"send the others in another message",
					"invalid",
				);
			}
			for (const [at, file] of files.entries()) {
				if (!(yield* stored(caller.user.id, file))) {
					return yield* refuse(
						NOT_HELD.reason(at + 1),
						NOT_HELD.next,
						"invalid",
					);
				}
			}
			return files;
		}),
});
