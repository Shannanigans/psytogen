import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { check } from "./checker.js";
import { extract } from "./extract.js";
import { readService } from "./readers/fastify-trpc.js";
import { ownSightings, supply } from "./supply.js";
import { readTree } from "./tree.js";

const ROOT = fileURLToPath(
	new URL("../fixtures/reader/ref-shaped/", import.meta.url),
);

async function witness() {
	const read = readService(ROOT);
	const extracted = await extract(ROOT, { service: "backend" });
	const tree = readTree(ROOT, { include: ["backend/src/**/*.ts"] });
	const report = check({
		manifest: extracted.manifest,
		tree,
		sightings: read.sightings,
	});
	const own = ownSightings(
		extracted.declared,
		supply(extracted.manifest, { sightings: read.sightings }),
	);
	return { read, extracted, own, tree, report };
}

describe("one root, on the reader's fixture", () => {
	test("zero deviations, and exactly the 10 sightings outside Orders in undeclaredInUnmanaged", async () => {
		const { report } = await witness();
		expect(report.deviations).toStrictEqual([]);
		expect(report.undeclaredInUnmanaged).toHaveLength(10);
		expect(
			report.undeclaredInUnmanaged.map((s) => `${s.binding} ${s.name}`),
		).toEqual([
			"http GET /api/auth/*",
			"http POST /api/auth/*",
			"http DELETE /api/session",
			"trpc products.search",
			"trpc reviews.add",
			"trpc reviews.watch",
			"trpc system.health",
			"http POST /mcp",
			"mcp products_search",
			"http GET /health",
		]);
	});

	test("every sighting, read or extracted, names its file from the repository root", async () => {
		const { read, own } = await witness();
		const files = [...read.sightings, ...own].map((s) => s.file);
		expect(files).toHaveLength(22);
		for (const file of files) expect(file.startsWith("backend/")).toBe(true);
		expect(own.map((s) => s.file)).toEqual(
			Array(6).fill("backend/src/modules/Orders/surfaces.ts"),
		);
	});

	test("the extracted manifest places Orders at its repository path and parses", async () => {
		const { extracted } = await witness();
		const { manifest } = extracted;
		expect(manifest.service).toEqual({ name: "ref-shaped", path: "backend" });
		expect(manifest.modules.map((m) => [m.name, m.path])).toEqual([
			["Orders", "backend/src/modules/Orders"],
		]);
		expect(manifest.modules[0]?.surfaces).toHaveLength(6);
	});
});
