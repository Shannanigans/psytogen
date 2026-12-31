import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { rebuilds } from "../registration.ts";
import { REBUILD_REFUSED } from "../rule.ts";
import { rebuild } from "./rebuild.ts";

const ran = (user: Calling["user"], name = "none") =>
	Effect.runPromise(
		Effect.result(
			runService(rebuild, { name }, { source: "command", user }, memoryStore()),
		),
	);

test("rebuild refuses nobody and a person who is not an admin", async () => {
	for (const user of [undefined, { id: "ada", role: null }]) {
		expect(await ran(user)).toMatchObject({
			_tag: "Failure",
			failure: REBUILD_REFUSED,
		});
	}
});

test("rebuild refuses a name the module keeps no stored read model under", async () => {
	expect(await ran({ id: "ada", role: ADMIN })).toMatchObject({
		_tag: "Failure",
		failure: { kind: "invalid" },
	});
});

test("rebuild answers what stopped it as one refusal, the batches before it kept", async () => {
	const [name = ""] = Object.keys(rebuilds);
	const log = vi.spyOn(console, "error").mockReturnValue(undefined);
	expect(await ran({ id: "ada", role: ADMIN }, name)).toMatchObject({
		_tag: "Failure",
		failure: {
			reason: `the rebuild of ${name} stopped before its end; the batches before it are kept`,
			kind: "conflict",
		},
	});
	expect(log).toHaveBeenCalledWith(
		expect.stringContaining("a rebuild runs on the server's database"),
	);
	log.mockRestore();
});
