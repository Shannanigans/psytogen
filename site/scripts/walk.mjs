export const PAGE = "add page order --path /order/:id --reads Order";

const MODULE = "Order";
const MOST_LINES = 12;

const orderOf = (manifest) =>
	manifest.modules.find(({ name }) => name === MODULE);

/** Each card on the request's way, where the manifest says its code is, and the passages shown of it: each by its first line and its last. */
const WAY = [
	{
		kind: "page",
		name: "/order/:id",
		fileIn: ({ clients }, name) =>
			clients
				.flatMap(({ pages }) => pages)
				.find(({ path }) => path === name)
				.files.find((file) => file.includes("/pages/")),
		passages: [
			["const entity = trpc.order;"],
			["export function OrderPage() {", 'const { id = "" } = useParams();'],
			["entity.get.query({ id }).then("],
			["setAnswer(read);"],
		],
	},
	{
		kind: "surface",
		name: "order.get",
		fileIn: (manifest, name) =>
			orderOf(manifest).surfaces.find((each) => each.name === name).file,
		passages: [
			['import { get as orderGet } from "./services/get.ts";'],
			["export const moduleRouter = router({"],
			["get: protectedProcedure.input(orderGet.input).query(serve(orderGet)),"],
			["});"],
		],
	},
	{
		kind: "service",
		name: "get",
		fileIn: (manifest, name) =>
			orderOf(manifest).services.find((each) => each.name === name).file,
		passages: [["export const get = service({"], ["run: ({ id }) =>", "});"]],
	},
	{
		kind: "repository",
		name: "load",
		fileIn: (manifest, name) =>
			orderOf(manifest).repositories.find((each) => each.name === name).file,
		passages: [["export const load = repository(", ");"]],
	},
	{
		kind: "entity",
		name: "Order",
		fileIn: (manifest, name) =>
			orderOf(manifest).entities.find((each) => each.name === name).file,
		passages: [["export const Created = Schema.Struct({", "});"]],
	},
];

/** The passages of a file in its own order, a line holding `…` alone wherever lines are left out between two. */
function quoted(text, passages, file) {
	const lines = text.split("\n");
	const shown = [];
	let at = 0;
	for (const [first, last = first] of passages) {
		const from = lines.findIndex((line, i) => i >= at && line.trim() === first);
		const margin = /^\t*/.exec(lines[from] ?? "")[0].length;
		const to = lines.findIndex(
			(line, i) =>
				i >= from &&
				line.trim() === last &&
				(last === first || i > from) &&
				(/^[})]/.test(last) ? /^\t*/.exec(line)[0].length <= margin + 1 : true),
		);
		if (from === -1 || to === -1)
			throw new Error(`${file}: no passage from "${first}" to "${last}"`);
		if (shown.length > 0 && from > at) shown.push(`${"\t".repeat(margin)}…`);
		shown.push(...lines.slice(from, to + 1));
		at = to + 1;
	}
	if (shown.length > MOST_LINES)
		throw new Error(`${file}: ${shown.length} lines, more than ${MOST_LINES}`);
	return shown.join("\n");
}

/** One request through the project, from the page a visitor opens to what is stored, each card connected to the next. */
export function walkOf(map, manifest, read) {
	const steps = WAY.map(({ kind, name, fileIn, passages }) => {
		const card = map.cards.findIndex(
			(each) =>
				each.kind === kind &&
				each.name === name &&
				(each.module ?? MODULE) === MODULE,
		);
		if (card === -1) throw new Error(`the map has no ${kind} ${name}`);
		const file = fileIn(manifest, name);
		return { card, file, code: quoted(read(file), passages, file) };
	});
	for (const [i, { card }] of steps.slice(1).entries())
		if (
			!map.connectors.some(
				({ from, to }) => from === steps[i].card && to === card,
			)
		)
			throw new Error(
				`the map connects no ${WAY[i].name} to ${WAY[i + 1].name}`,
			);
	return { steps };
}
