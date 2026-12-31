import { type Refusal, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { BOARD_UNREADABLE, writtenBoard } from "../board.js";
import { boardWritten } from "../gateways/boardWritten.js";
import { briefsRead } from "../gateways/briefsRead.js";
import { firstLineOf } from "../text.js";

export const board = service({
	name: "board",
	description:
		"The board's rows written from the open briefs' names and front matter, or every brief that cannot be a row named.",
	input: Schema.Struct({ root: Schema.String, given: Schema.String }),
	run: ({ root, given }) =>
		Effect.gen(function* () {
			const files = yield* briefsRead(root).pipe(
				Effect.catchTag("BoardUnreadable", (failure) =>
					refuse(
						BOARD_UNREADABLE.reason(failure.line, root, given),
						BOARD_UNREADABLE.next,
						"unavailable",
					),
				),
			);
			const written = yield* Effect.try({
				try: () =>
					writtenBoard(files.board, files.names, (name) => {
						const text = files.texts.get(name);
						if (typeof text !== "string") throw text;
						return text;
					}),
				catch: (error): Refusal => ({
					reason: BOARD_UNREADABLE.reason(firstLineOf(error), root, given),
					next: BOARD_UNREADABLE.next,
					kind: "unavailable",
				}),
			});
			if (!written.ok) {
				return yield* refuse(
					written.problems.join("\n"),
					"fix each brief named, then write the board again",
					"invalid",
				);
			}
			const changed = written.text !== files.board;
			if (changed) {
				yield* boardWritten(root, written.text).pipe(
					Effect.catchTag("BoardUnreadable", (failure) =>
						refuse(
							BOARD_UNREADABLE.reason(failure.line, root, given),
							BOARD_UNREADABLE.next,
							"unavailable",
						),
					),
				);
			}
			return { changed, rows: written.rows };
		}),
});
