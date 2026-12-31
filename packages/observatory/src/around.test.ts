import type { Manifest } from "@psytogen/mapper";
import { expect, test } from "vitest";
import { around, type Drawn } from "./around.js";
import { descriptionOf } from "./kinds.js";
import { litBy } from "./lit.js";
import { mapModel } from "./map.js";

const FIXTURES = import.meta.glob<Manifest>(
	[
		"../../mapper/fixtures/**/manifest.json",
		"../../mapper/src/fixtures/manifests/*.json",
		"!../../mapper/src/fixtures/manifests/*.expected.json",
	],
	{ import: "default", eager: true },
);

const SERVICES = FIXTURES[
	"../../mapper/src/fixtures/manifests/services.json"
] as Manifest;

const recordsOf = (m: Manifest): Set<unknown> =>
	new Set<unknown>([
		...m.modules.flatMap((x) => [
			...x.entities,
			...x.surfaces,
			...(x.services ?? []),
			...(x.repositories ?? []),
			...(x.gateways ?? []),
			...(x.readModels ?? []),
			...(x.flows ?? []),
			...(x.templates ?? []),
			...(x.commands ?? []),
			...(x.ports ?? []),
		]),
		...m.stores.flatMap((s) => s.tables),
		...m.clients.flatMap((c) => c.pages),
		...(m.entryPoints ?? []),
	]);

const KIND = { readmodel: "read-model", entrypoint: "entry-point" } as const;

test("every card of every fixture: its slice holds it and the cards litBy lights, no other; the card named is its own manifest record, of its kind and name, every other part that record but its steps, values, types and exports, a card no record makes its kind and name; the connectors litBy's; the files each part's, once, sorted", () => {
	expect(SERVICES).toBeDefined();
	for (const [file, manifest] of Object.entries(FIXTURES)) {
		const model = mapModel(manifest);
		const records = recordsOf(manifest);
		for (const card of model.cards) {
			const found = around(manifest, card.id);
			if (!("slice" in found)) throw new Error(`${file}: ${card.id}`);
			const { slice } = found;
			const lit = litBy(model, card.id);
			expect(slice.around).toBe(card.id);
			expect(Object.keys(slice.parts).sort(), `${file}: ${card.id}`).toEqual(
				[card.id, ...lit.cards].sort(),
			);
			const named = slice.parts[card.id] as { kind: string; name: string };
			if (records.has(named)) {
				expect(KIND[named.kind as keyof typeof KIND] ?? named.kind).toBe(
					card.kind,
				);
				expect(named.name).toBe(card.name);
			} else {
				expect(named).toEqual({
					kind: card.kind,
					name: card.name,
					...((card.kind === "provider" || card.kind === "wiring") &&
					descriptionOf(card) !== undefined
						? { purpose: descriptionOf(card) }
						: {}),
				} as Drawn);
			}
			for (const [id, part] of Object.entries(slice.parts)) {
				if (id === card.id || records.has(part)) continue;
				for (const key of ["steps", "values", "types", "exports"])
					expect(part, `${file}: ${id}`).not.toHaveProperty(key);
			}
			expect(
				slice.connectors
					.map(
						(c) =>
							`${c.kind}:${c.from}>${c.to}${c.held === undefined ? "" : ` by ${c.held}`}`,
					)
					.sort(),
			).toEqual([...lit.connectors].sort());
			const files = Object.values(slice.parts).flatMap((p) =>
				"file" in p && typeof p.file === "string" ? [p.file] : [],
			);
			expect(slice.files).toEqual([...new Set(files)].sort());
		}
	}
});

test("a name two parts share is answered with each id, an id names one, and a name none holds with the three nearest", () => {
	expect(around(SERVICES, "Order.totals")).toEqual({
		several: ["read-model:Order.totals", "table:Order.totals"],
	});
	const one = around(SERVICES, "read-model:Order.totals");
	expect("slice" in one && one.slice.around).toBe("read-model:Order.totals");
	const none = around(SERVICES, "Order.totalz");
	expect("nearest" in none && none.nearest).toHaveLength(3);
	expect("nearest" in none && none.nearest[0]).toBe("Order.totals");
});
