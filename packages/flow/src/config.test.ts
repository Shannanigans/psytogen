import { Config, Effect, Option } from "effect";
import { afterEach, describe, expect, test, vi } from "vitest";
import { environmentConfigProvider } from "./config.js";

const read = (name: string) =>
	Option.getOrUndefined(
		Effect.runSync(
			Config.option(Config.String(name)).parse(environmentConfigProvider),
		),
	);

describe("environmentConfigProvider", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test("each lookup reads the environment now", () => {
		vi.stubEnv("PSYTOGEN_CONFIG", "first");
		expect(read("PSYTOGEN_CONFIG")).toBe("first");
		vi.stubEnv("PSYTOGEN_CONFIG", "second");
		expect(read("PSYTOGEN_CONFIG")).toBe("second");
	});

	test("a value empty or of spaces is none, and a longer name beside one leaves it its own", () => {
		vi.stubEnv("PSYTOGEN_CONFIG_EMPTY", "");
		vi.stubEnv("PSYTOGEN_CONFIG_BLANK", "  ");
		vi.stubEnv("PSYTOGEN_CONFIG_URL", "u");
		vi.stubEnv("PSYTOGEN_CONFIG_URL_UNPOOLED", "v");
		expect(read("PSYTOGEN_CONFIG_EMPTY")).toBeUndefined();
		expect(read("PSYTOGEN_CONFIG_BLANK")).toBeUndefined();
		expect(read("PSYTOGEN_CONFIG_UNSET")).toBeUndefined();
		expect(read("PSYTOGEN_CONFIG_URL")).toBe("u");
	});
});
