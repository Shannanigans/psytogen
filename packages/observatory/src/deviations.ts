import {
	coverer,
	type Deviation,
	describeDeviation,
	type Manifest,
} from "@psytogen/mapper";
import {
	type CardKind,
	type Deviated,
	laneOfModule,
	type MapModel,
	MODULE_CARDS,
	type Place,
	partName,
} from "./kinds.js";

type Named = { readonly kinds: readonly CardKind[]; readonly name: string };

const OFFERED: readonly CardKind[] = ["surface", "command", "agent-tool"];

function named(d: Deviation): Named | undefined {
	switch (d.kind) {
		case "surface-ambiguous":
		case "surface-not-found":
		case "surface-outside-module":
		case "write-by-get":
		case "receive-unproven":
		case "route-registered-twice":
			return { kinds: OFFERED, name: d.name };
		case "flow-not-found":
		case "flow-unlisted":
		case "offer-unknown":
		case "rule-unmatched":
		case "rung-unreachable":
			return { kinds: ["flow"], name: d.name };
		case "wait-unlisted":
		case "wait-reserved":
		case "wait-unanswerable":
		case "reaction-unowned":
		case "reaction-started":
			return { kinds: ["flow"], name: d.flow };
		case "send-undelivered":
			return { kinds: ["service", "flow"], name: d.name };
		case "delivery-misnamed":
		case "webhook-misnamed":
			return { kinds: ["gateway"], name: d.gateway };
		case "table-unowned":
		case "table-owned-twice":
		case "relation-noted":
		case "table-shape-missing":
		case "table-unheld":
			return { kinds: ["table"], name: d.table };
		case "facts-mutated":
			return d.op === "cascade"
				? { kinds: ["table"], name: d.table }
				: undefined;
		case "rebuild-missing":
			return { kinds: ["read-model"], name: d.readModel };
		case "page-tool-unknown":
		case "page-call-unknown":
		case "page-stream-undeclared":
		case "page-not-found":
		case "undeclared-page":
			return { kinds: ["page"], name: d.page };
		case "template-hole-unslotted":
			return { kinds: ["template"], name: `${d.module}.${d.name}` };
		case "adapter-uncontracted":
			return { kinds: ["port"], name: d.port };
		case "purpose-missing":
			return { kinds: ["provider", "wiring"], name: d.module };
		default:
			return undefined;
	}
}

const only = <T>(found: readonly T[]): T | undefined =>
	found.length === 1 ? found[0] : undefined;

export function deviationsOn(
	manifest: Manifest,
	model: Pick<MapModel, "cards" | "lanes" | "groups">,
	deviations: readonly Deviation[],
): Deviated[] {
	const coverOf = coverer(manifest);
	const lanes = new Set(model.lanes.map((l) => l.id));
	const card = (id: string): Place => ({ kind: "card", id });
	const placeOf = (d: Deviation): Place => {
		const name = named(d);
		const by =
			name === undefined
				? undefined
				: only(
						model.cards.filter(
							(c) =>
								name.kinds.includes(c.kind) &&
								(c.name === name.name || partName(c) === name.name),
						),
					);
		if (by !== undefined) return card(by.id);
		const holding = only(
			model.cards.filter((c) =>
				c.facts.some((f) => f.name === "file" && f.value === d.file),
			),
		);
		if (holding !== undefined) return card(holding.id);
		const cover = coverOf(d.file);
		if (cover?.by === "module") {
			const whole = model.cards.find(
				(c) => MODULE_CARDS.has(c.kind) && c.name === cover.module,
			);
			if (whole !== undefined) return card(whole.id);
			const lane = laneOfModule(model.lanes)(cover.module);
			if (lanes.has(lane)) return { kind: "lane", id: lane };
		}
		if (cover?.by === "client") {
			const client = model.groups.find(
				(g) => g.kind === "client" && g.title === cover.client,
			);
			if (
				client !== undefined &&
				model.cards.some((c) => c.group === client.id)
			)
				return { kind: "group", id: client.id };
		}
		return {
			kind: "none",
			why:
				cover?.by === "declaration"
					? "the project's declaration, which no card draws"
					: cover?.by === "unmanaged"
						? "unmanaged code, which the map does not draw"
						: cover === undefined
							? "a file no module or client covers"
							: "no card of its module or client is drawn",
		};
	};
	return deviations.map((d) => ({
		line: describeDeviation(d),
		at: placeOf(d),
	}));
}
