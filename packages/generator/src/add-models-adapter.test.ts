import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { addCorpus } from "./add-corpus.js";
import {
	modelsAdapterTestText,
	modelsAdapterText,
	PROVIDER_SPECIFICATION,
} from "./add-models-adapter.js";
import { addAdapter } from "./add-port.js";
import { newProject } from "./new-project.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

function project(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-models-adapter-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	return dir;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const PROVIDER = "backend/src/providers/models";

test("the provider specification an engineer is told to match is the one the pinned ai holds", () => {
	const ai = join(
		import.meta.dirname,
		"../../model/node_modules/ai/package.json",
	);
	expect(
		JSON.parse(readFileSync(ai, "utf8")).dependencies["@ai-sdk/provider"],
	).toBe(PROVIDER_SPECIFICATION);
	expect(modelsAdapterText("model", "mistral")).toContain(
		PROVIDER_SPECIFICATION,
	);
});

test("an adapter of each of the models' ports: its file and its live contract test written, its provider's key exported and named in .env.example once for both, and what is left to choose by hand; again, or by the name of one supplied, nothing written", () => {
	const dir = project();
	addCorpus(dir, {
		module: "Document",
		read: "anyone",
		write: "anyone",
		flow: "link:/f",
		runtime: "link:/r",
		model: "link:/model",
	});
	for (const [port, chosen] of [
		["model", `${PROVIDER}/models.ts`],
		["embedding", `${PROVIDER}/gateways/embed.ts`],
	] as const) {
		const options = { module: "Models", port, name: "mistral" };
		const adapter = `${PROVIDER}/adapters/${port}/mistral/index.ts`;
		const live = `backend/test/live/Models.${port}.mistral.test.ts`;
		const first = addAdapter(dir, options);
		expect(first.written).toEqual(expect.arrayContaining([adapter, live]));
		expect(first.byHand).toEqual([expect.stringContaining(chosen)]);
		expect(read(dir, adapter)).toBe(modelsAdapterText(port, "mistral"));
		expect(read(dir, live)).toBe(modelsAdapterTestText(port, "mistral"));
		expect(addAdapter(dir, options).written).toEqual([]);
	}
	const env = read(dir, "backend/src/providers/env/env.ts");
	const supplied = addAdapter(dir, {
		module: "Models",
		port: "model",
		name: "google",
	});
	expect([supplied.written, supplied.insertions]).toEqual([[], []]);
	expect(read(dir, "backend/src/providers/env/env.ts")).toBe(env);
	for (const [file, line] of [
		["backend/src/providers/env/env.ts", "export const MISTRAL_API_KEY = "],
		[".env.example", "# MISTRAL_API_KEY=\n"],
	] as const) {
		expect(read(dir, file).split(line), file).toHaveLength(2);
	}
});

test("what is written for a short name and a longer one is as the project's formatter leaves it", () => {
	const biome = join(
		import.meta.dirname,
		"../../../node_modules/@biomejs/biome/bin/biome",
	);
	for (const port of ["model", "embedding"]) {
		for (const name of ["mistral", "openrouter"]) {
			for (const text of [modelsAdapterText, modelsAdapterTestText]) {
				const written = text(port, name);
				const { stdout, stderr } = spawnSync(
					process.execPath,
					[biome, "format", "--stdin-file-path=index.ts"],
					{ input: written, encoding: "utf8" },
				);
				expect(stdout, stderr).toBe(written);
			}
		}
	}
});

test("refused: a port the models do not have, a port not in the project, naming the command that writes it, and a name the models' files bind", () => {
	const dir = project();
	const refused = (port: string, name: string) => () =>
		addAdapter(dir, { module: "Models", port, name });
	expect(refused("speech", "mistral")).toThrow("model, embedding");
	expect(refused("model", "mistral")).toThrow("add agent-type or add corpus");
	expect(refused("embedding", "mistral")).toThrow("psytogen add corpus");
	for (const name of ["development", "test", "on", "ratesOf", "class"]) {
		expect(refused("model", name), name).toThrow("is refused");
	}
});
