import { noJournal, replaceGateway, runService } from "@psytogen/flow";
import { Effect, Exit } from "effect";
import { describe, expect, test } from "vitest";
import { flowTrace } from "../gateways/flowTrace.js";
import { outFile } from "../gateways/outFile.js";
import { segmentAt } from "../gateways/segmentAt.js";
import { unreadable } from "../journal-read.js";
import { trace } from "./trace.js";

const nobody = { source: "command", user: undefined } as const;

const ran = (read: string | undefined | Error, written: string[]) =>
	Effect.runPromiseExit(
		runService(
			trace,
			{ flowId: "a:1", format: "otlp", database: "db", out: "t.json" },
			nobody,
			noJournal,
		).pipe(
			replaceGateway(flowTrace, () =>
				read instanceof Error ? unreadable("db")(read) : Effect.succeed(read),
			),
			replaceGateway(segmentAt, () => Effect.succeed("a:1 is segment 1 of 2")),
			replaceGateway(outFile, (path, text) =>
				Effect.sync(() => {
					written.push(`${path}=${text}`);
				}),
			),
		),
	);

describe("the trace service", () => {
	test("answers the text and writes it to the file named; no flow and an unreadable journal refused, nothing written", async () => {
		const written: string[] = [];
		expect(await ran("{}\n", written)).toEqual(
			Exit.succeed({ text: "{}\n", segment: "a:1 is segment 1 of 2" }),
		);
		expect(written).toEqual(["t.json={}\n"]);
		const none = await ran(undefined, written);
		const down = await ran(new Error("refused"), written);
		expect(written).toHaveLength(1);
		expect(Exit.isFailure(none) && JSON.stringify(none.cause)).toContain(
			"no flow a:1 in the journal",
		);
		expect(Exit.isFailure(down) && JSON.stringify(down.cause)).toContain(
			"cannot read the journal: refused",
		);
	});
});
