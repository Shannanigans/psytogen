import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { describeDeviation } from "./check-output.js";
import { check } from "./checker.js";
import { diffManifests } from "./diff.js";
import type { Manifest, ManifestModule } from "./manifest.js";
import { GENERATED_PARTS, generatedPurpose } from "./platform.js";
import { renderText } from "./render.js";

const base = (): Manifest =>
	JSON.parse(
		readFileSync(
			new URL("./fixtures/manifests/minimal.json", import.meta.url),
			"utf8",
		),
	);

const module = (
	name: string,
	path: string,
	layer: string,
	purpose?: string,
): ManifestModule => ({
	kind: "module",
	name,
	path,
	layer,
	...(purpose === undefined ? {} : { purpose }),
	pages: [],
	tables: [],
	entities: [],
	surfaces: [],
});

test("every part new and an add write is Psytogen's by its name, layer and path, a client's by its own name; moved or renamed it is not", () => {
	for (const part of GENERATED_PARTS) {
		const path = `backend/src/${part.path.replace("<client>", "web")}`;
		const name = part.name.replace("<Client>", "Web");
		expect(
			generatedPurpose({ name, layer: part.layer, path }, "backend"),
			name,
		).toBe(part.purpose.replaceAll("<client>", "web"));
	}
	const db = { name: "Database", layer: "providers" };
	expect(
		generatedPurpose({ ...db, path: "backend/src/providers/db" }, "backend"),
	).toBeUndefined();
	expect(
		generatedPurpose(
			{ ...db, name: "Db", path: "backend/src/providers/database" },
			"backend",
		),
	).toBeUndefined();
	expect(
		generatedPurpose(
			{ ...db, layer: "modules", path: "backend/src/providers/database" },
			"backend",
		),
	).toBeUndefined();
});

test("a provider or wiring part with no purpose, or a blank one, is purpose-missing at its module.ts, failing declared; one with a purpose and a business module are not; the text map's Platform section and diff carry it", () => {
	const manifest: Manifest = {
		...base(),
		layers: [
			{ kind: "layer", name: "modules", mayImport: ["providers"] },
			{ kind: "layer", name: "providers", mayImport: [] },
			{ kind: "layer", name: "wiring", mayImport: ["modules", "providers"] },
		],
		modules: [
			module("Cache", "backend/src/providers/cache", "providers"),
			module("Queue", "backend/src/wiring/queue", "wiring", "  "),
			module(
				"Database",
				"backend/src/providers/database",
				"providers",
				"Opens the database.",
			),
			module("Order", "backend/src/modules/Order", "modules"),
		],
		stores: [],
	};
	const report = check({
		manifest,
		tree: { root: ".", files: [], external: [] },
		sightings: [],
	});
	const missing = report.deviations.filter((d) => d.kind === "purpose-missing");
	expect(missing.map(describeDeviation)).toEqual([
		'purpose-missing backend/src/providers/cache/module.ts: provider Cache states no purpose: add purpose: "<what it does for the server, and why it exists>" to its defineModule',
		'purpose-missing backend/src/wiring/queue/module.ts: wiring part Queue states a blank purpose: add purpose: "<what it does for the server, and why it exists>" to its defineModule',
	]);
	const text = renderText(manifest, report);
	const platform = text.slice(text.indexOf("Platform\n"));
	expect(platform.split("\n").slice(0, 5)).toEqual([
		"Platform",
		"part     | layer     | purpose",
		"Cache    | providers | -",
		"Database | providers | Opens the database.",
		"Queue    | wiring    | -",
	]);
	const changed = structuredClone(manifest);
	(changed.modules[2] as ManifestModule).purpose = "Opens it.";
	expect(
		diffManifests(manifest, changed).map((d) => [d.kind, d.path.join(".")]),
	).toEqual([["changed", "modules.Database.purpose"]]);
});
