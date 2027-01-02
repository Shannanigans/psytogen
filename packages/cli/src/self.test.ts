import { globSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareText, everyStep, type ManifestModule } from "@psytogen/mapper";
import { MapDrawing } from "@psytogen/observatory";
import {
	ARRANGEMENTS,
	type CardKind,
	CONNECTORS,
	connectorPath,
	layoutProblems,
	mapModel,
	onSelection,
	placeMap,
	routeMap,
} from "@psytogen/observatory/model";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, test } from "vitest";
import { renderCheck } from "./mapping.js";
import { runPipeline } from "./pipeline.js";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));

const OPTED_OUT = [
	"packages/cli/src/pipeline.ts",
	"packages/generator/src/add-client.test.ts",
	"packages/generator/src/clients/ssr.test.ts",
	"packages/mapper/src/extract.ts",
];

let mapped: Awaited<ReturnType<typeof runPipeline>>;

beforeAll(async () => {
	mapped = await runPipeline(join(REPO, "packages/cli"));
}, 120_000);

function layOut() {
	const model = mapModel(mapped.manifest, mapped.output);
	return {
		model,
		layouts: ARRANGEMENTS.map((arrangement) => {
			const placement = placeMap(model, arrangement);
			return { arrangement, placement, layout: routeMap(model, placement) };
		}),
	};
}

let laid: ReturnType<typeof layOut> | undefined;

const laidOut = () => {
	laid ??= layOut();
	return laid;
};

describe("psytogen check on Psytogen's own repository", {
	timeout: 30_000,
}, () => {
	test("0 deviations, 0 unresolved, no unread text, nothing unmanaged, coverage T/T with T every source file, each package's files and opt-outs on its module, and printed again as (T − O)/T, O the opt-outs", async () => {
		const { output, manifest } = mapped;
		const sources = (pkg: string) =>
			globSync(
				[`packages/${pkg}/src/**/*.ts`, `packages/${pkg}/src/**/*.tsx`],
				{ cwd: REPO },
			).length;
		const total = sources("*");
		expect(output.report.deviations).toEqual([]);
		expect(output.report.unresolved).toEqual([]);
		expect(output.reading?.unresolved).toEqual([]);
		expect(output.report.undeclaredInUnmanaged).toEqual([]);
		expect(output.report.importsIntoUnmanaged).toEqual([]);
		expect(output.coverage).toEqual({
			managed: total,
			total,
			optedOut: OPTED_OUT.length,
			modules: manifest.modules.map((m) => ({
				name: m.name,
				managed: sources(m.name),
				optedOut: OPTED_OUT.filter((f) => f.startsWith(`packages/${m.name}/`))
					.length,
			})),
			clients: [],
		});
		const read = total - OPTED_OUT.length;
		expect(
			renderCheck(output.report, output.coverage, output.reading, {
				reader: "fastify-trpc",
			})
				.split("\n")
				.filter((line) => line.startsWith("coverage")),
		).toEqual([
			`coverage: ${total}/${total} = 1.0000`,
			`coverage, opted-out files not counted: ${read}/${total} = ${(read / total).toFixed(4)}`,
		]);
	});

	test("the reader read the service packages/cli: every command of cli but eval and view offers one of its services, view none since its page reads five, the themes, the base commit, the map at a commit or in a worktree, the worktrees, and how its deploys stand, each on the map and reaching its own gateway, each service read whole, and no other module holds a command, service, template, flow, eval or gateway, and cli's gateways are those its services reach, none reading configuration; the seven modules in their two layers and the imports between them; each opt-out marks a line the layer rule cannot check", async () => {
		const { output, manifest } = mapped;
		expect([output.options.service, output.options.reader]).toEqual([
			"packages/cli",
			"fastify-trpc",
		]);
		expect(manifest.layers.map((l) => [l.name, l.mayImport])).toEqual([
			["core", []],
			["edge", ["core"]],
		]);
		expect(
			manifest.modules.map((m) => [m.name, m.layer, m.imports ?? []]),
		).toEqual([
			[
				"cli",
				"edge",
				["flow", "generator", "mapper", "observatory", "runtime"],
			],
			["flow", "core", ["mapper"]],
			["generator", "edge", ["flow", "mapper"]],
			["mapper", "core", []],
			["model", "edge", ["flow", "mapper"]],
			["observatory", "edge", ["flow", "mapper"]],
			["runtime", "edge", ["flow", "mapper"]],
		]);
		const [cli, ...others] = manifest.modules;
		const services = new Set(
			(cli?.services ?? []).map((s) => `${s.module}.${s.name}`),
		);
		const commands = cli?.commands ?? [];
		expect(commands.length).toBeGreaterThan(0);
		expect(
			commands.filter((c) => c.offers === undefined || !services.has(c.offers)),
		).toEqual(commands.filter((c) => c.name === "eval" || c.name === "view"));
		expect(
			["themes", "against", "mapAt", "worktrees", "deployed"].map(
				(name) => (cli?.services ?? []).find((s) => s.name === name)?.gateways,
			),
		).toEqual([
			["cli.themeFiles"],
			["cli.commitNamed"],
			["cli.sideRead"],
			["cli.databasesNamed", "cli.worktreesListed"],
			["cli.deployStood"],
		]);
		expect(
			(cli?.services ?? []).filter(
				(s) =>
					s.steps === undefined ||
					everyStep(s.steps).some((step) => step.kind === "unread"),
			),
		).toEqual([]);
		expect(
			others.flatMap((m) => [
				...(m.commands ?? []),
				...(m.services ?? []),
				...(m.templates ?? []),
				...(m.flows ?? []),
				...(m.evals ?? []),
			]),
		).toEqual([]);
		expect([
			...(cli?.templates ?? []),
			...(cli?.flows ?? []),
			...(cli?.evals ?? []),
		]).toEqual([]);
		expect(Object.keys(manifest.optOuts ?? {})).toEqual(OPTED_OUT);
		expect(cli?.gateways?.map((g) => `${g.module}.${g.name}`)).toEqual(
			[...new Set((cli?.services ?? []).flatMap((s) => s.gateways))].sort(),
		);
		expect(others.flatMap((m) => m.gateways ?? [])).toEqual([]);
		expect((cli?.gateways ?? []).filter((g) => g.config !== undefined)).toEqual(
			[],
		);
	});

	test("the map's model draws Psytogen: each module a lane in its layer with its files and opt-outs, none a card of the last lane, each command, service, gateway and entry point one card in its module's lane, each entry point's card listing every file it exports by its module and no card of the server's composition, the shell the one caller and a project using it the one importer, each packed entry point imported by it and each one imported, each connector's ends cards, each gateway reached, nothing unplaced or unjoined and every module's import drawn", () => {
		const { output, manifest } = mapped;
		const model = mapModel(manifest, output);
		expect(
			model.lanes.map((l) =>
				l.kind === "module" ? [l.module, l.layer, l.files] : l.title,
			),
		).toEqual(
			manifest.modules.map((m) => {
				const counted = output.coverage.modules.find((c) => c.name === m.name);
				return [
					m.name,
					m.layer,
					{ managed: counted?.managed, optedOut: counted?.optedOut },
				];
			}),
		);
		const parts = (
			kind: CardKind,
			pick: (m: ManifestModule) => readonly { name: string }[] | undefined,
		) =>
			manifest.modules.flatMap((m) =>
				(pick(m) ?? []).map((x) => `${kind}:${m.name}.${x.name}`),
			);
		const drawn = (kind: CardKind) =>
			model.cards.filter((c) => c.kind === kind).map((c) => c.id);
		const commands = parts("command", (m) => m.commands);
		const services = parts("service", (m) => m.services);
		const gateways = parts("gateway", (m) => m.gateways);
		const repositories = parts("repository", (m) => m.repositories);
		expect(drawn("command")).toEqual(commands);
		expect(drawn("service")).toEqual(services);
		expect(drawn("gateway")).toEqual(gateways);
		expect(drawn("repository")).toEqual(repositories);
		expect([drawn("caller"), drawn("importer")]).toEqual([
			["caller:shell"],
			["importer:project"],
		]);
		const into = (kind: string, from?: string) =>
			model.connectors
				.filter(
					(c) => c.kind === kind && (from === undefined || c.from === from),
				)
				.map((c) => c.to)
				.sort(compareText);
		expect([
			into("imports", "importer:project"),
			drawn("entry-point").filter((id) => !into("imports").includes(id)),
		]).toEqual([
			drawn("entry-point")
				.filter((id) =>
					manifest.entryPoints?.some(
						(e) => e.packed === true && id.endsWith(`.${e.name}`),
					),
				)
				.sort(compareText),
			[],
		]);
		expect(drawn("composition")).toEqual([]);
		expect(
			model.cards
				.filter((c) => c.kind === "entry-point")
				.map((c) => [
					c.name,
					(c.exported ?? []).flatMap((x) => x.files).sort(compareText),
				]),
		).toEqual(
			(manifest.entryPoints ?? []).map((e) => [
				e.name,
				[...(e.exports ?? [])].sort(compareText),
			]),
		);
		expect(drawn("entry-point")).toHaveLength(
			manifest.entryPoints?.length ?? 0,
		);
		expect(model.cards).toHaveLength(
			commands.length +
				services.length +
				gateways.length +
				repositories.length +
				(manifest.entryPoints?.length ?? 0) +
				2,
		);
		const ids = new Set(model.cards.map((c) => c.id));
		expect(
			model.connectors.filter((c) => !ids.has(c.from) || !ids.has(c.to)),
		).toEqual([]);
		expect(model.cards.filter((c) => c.unused)).toEqual([]);
		expect([model.unplaced, model.unjoined, model.undrawnImports]).toEqual([
			[],
			[],
			[],
		]);
	});

	test("the map's layout draws Psytogen in bands and in rings: every card placed and every connector routed, and in each connector style nothing layoutProblems finds, every card at a depth inside its depth's band or ring, no library depth", () => {
		const { model, layouts } = laidOut();
		expect(
			layouts.flatMap(({ arrangement, layout }) => {
				return CONNECTORS.styles.map(({ style }) => {
					const p = layoutProblems(model, layout, style);
					return {
						arrangement,
						style,
						placed: layout.cards.length,
						routed: p.routed,
						found: Object.entries(p.found).filter(([, n]) => n.length > 0),
					};
				});
			}),
		).toEqual(
			ARRANGEMENTS.flatMap((arrangement) =>
				CONNECTORS.styles.map(({ style }) => ({
					arrangement,
					style,
					placed: model.cards.length,
					routed: model.connectors.length,
					found: [],
				})),
			),
		);
		expect(
			layouts.map(({ layout }) => layout.depths.map((d) => d.depth)),
		).toEqual(
			ARRANGEMENTS.map(() => [
				"storage",
				"repositories",
				"services",
				"surfaces",
			]),
		);
	});

	test("the page draws Psytogen's laid-out map on a server, in bands and in rings: every card once, every module's lane named, every routed connector not drawn on selection painted before every title and every card, then twice more after them, clipped to the cards and to the text", () => {
		const { model, layouts } = laidOut();
		const kindOf = new Map(model.cards.map((c) => [c.id, c.kind]));
		const atRest = model.connectors.filter(
			(c) => !onSelection(c, (id) => kindOf.get(id)),
		).length;
		const modules = model.lanes
			.filter((l) => l.kind === "module")
			.map((l) => l.title);
		expect(modules.length).toBe(mapped.manifest.modules.length);
		for (const { arrangement, placement, layout } of layouts) {
			const markup = renderToString(
				createElement(MapDrawing, {
					model,
					placement,
					paths: layout.routes.map((r) => ({
						id: r.id,
						path: connectorPath(r, CONNECTORS.default),
					})),
					selected: undefined,
					lit: { cards: new Set<string>(), connectors: new Set<string>() },
					measure: undefined,
				}),
			);
			const faint = markup.indexOf('<g class="edges under" clip-path=');
			const onText = markup.indexOf('<g class="edges under on-text"');
			const painted = (pattern: RegExp) =>
				[...markup.matchAll(pattern)].map((m) => m.index);
			const edges = painted(/<path class="e /g);
			const full = edges.filter((at) => at < faint);
			expect({
				arrangement,
				cards: painted(/<g class="n [^"]*" data-id="/g).length,
				lanes: [...markup.matchAll(/<text class="lane-name"[^>]*>([^<]*)</g)]
					.map(([, name = ""]) => name)
					.filter((name) => modules.includes(name))
					.sort(),
				connectors: [
					full.length,
					edges.filter((at) => at > faint && at < onText).length,
					edges.filter((at) => at > onText).length,
				],
				before: painted(/<g class="n |<text class="/g).filter(
					(at) => at < Math.max(...full) || at > faint,
				).length,
			}).toEqual({
				arrangement,
				cards: model.cards.length,
				lanes: [...modules].sort(),
				connectors: [atRest, atRest, atRest],
				before: 0,
			});
		}
	});
});
