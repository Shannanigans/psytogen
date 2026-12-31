import { Config, Effect, Exit } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { adapter, bind, port } from "./port.js";

interface Echo {
	readonly echo: (text: string) => Effect.Effect<string>;
}

const echoPort = port<Echo>("echo", (echo) =>
	Effect.gen(function* () {
		const said = yield* echo.echo("x");
		if (said.length === 0) return yield* Effect.die(new Error("nothing said"));
	}),
);

let made = 0;
const plain = adapter(echoPort, "plain", () => {
	made += 1;
	return { echo: (text) => Effect.succeed(text) };
});
const loud = adapter(echoPort, "loud", () => ({
	echo: (text) => Effect.succeed(text.toUpperCase()),
}));

const VARIABLE = "PSYTOGEN_PORT_TEST_ECHO";

afterEach(() => {
	delete process.env[VARIABLE];
});

describe("a port bound to its adapters", () => {
	it("answers through the adapter the variable names at each call, each made once and only when chosen", async () => {
		made = 0;
		const bound = bind(echoPort, { plain, loud }, Config.String(VARIABLE));
		expect(made).toBe(0);
		process.env[VARIABLE] = "plain";
		expect(await Effect.runPromise(bound.echo("hi"))).toBe("hi");
		expect(await Effect.runPromise(bound.echo("again"))).toBe("again");
		expect(made).toBe(1);
		process.env[VARIABLE] = "loud";
		expect(await Effect.runPromise(bound.echo("hi"))).toBe("HI");
	});

	it("dies in one line naming the port and its adapters, never the value, when the variable is unset, blank or names none", async () => {
		const bound = bind(echoPort, { plain, loud }, Config.String(VARIABLE));
		const said = async () => {
			const exit = await Effect.runPromiseExit(bound.echo("hi"));
			return Exit.isFailure(exit) ? String(exit.cause) : "";
		};
		expect(await said()).toContain(
			`the port echo has no adapter chosen: "${VARIABLE}" is unset; next: choose one of plain, loud`,
		);
		process.env[VARIABLE] = "  ";
		expect(await said()).toContain(`"${VARIABLE}" is unset`);
		process.env[VARIABLE] = "toString";
		const unknown = await said();
		expect(unknown).toContain(
			"the port echo has no adapter by the name its config value holds; next: choose one of plain, loud",
		);
		expect(unknown).not.toContain("toString");
	});

	it("is no thenable, so an awaited or resolved bound port is itself", async () => {
		const bound = bind(echoPort, { plain, loud }, Config.String(VARIABLE));
		expect(await Promise.resolve(bound)).toBe(bound);
		expect((bound as unknown as Record<symbol, unknown>)[Symbol.iterator]).toBe(
			undefined,
		);
	});
});
