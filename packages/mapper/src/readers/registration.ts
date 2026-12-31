import { posix } from "node:path";
import { BACKEND_LAYOUT, placeInModules } from "../layout.js";
import type {
	FlowSighting,
	GatewayOffer,
	ServiceSighting,
} from "../reading.js";
import type { ServiceGate } from "../vocabulary.js";
import { FlowFile, filesNamed, type N, prop, unwrap } from "./flows.js";
import type { UnreadText } from "./prisma.js";
import { type ParseFile, type Reading, TEST_FILE } from "./shapes.js";
import { isFile, listFiles } from "./syntax.js";
import { firstLineOf } from "./walk.js";

export type Registrations = {
	gate?: string;
	gateOf: (service: ServiceSighting) => ServiceGate | undefined;
	standing: ReadonlySet<string>;
	inHealth: (gateway: GatewayOffer) => boolean;
};

export function readRegistrations(
	root: string,
	server: string,
	reading: Reading,
	parseFile: ParseFile,
	given: {
		services: readonly ServiceSighting[];
		gateways: readonly GatewayOffer[];
		flows: readonly FlowSighting[];
		modules?: readonly string[] | undefined;
	},
): Registrations {
	const known = (file: string) => isFile(root, file);
	const serviceKey = (x: { name: string; file: string }) =>
		`${x.name}\u0000${x.file}`;
	const services = new Set(given.services.map(serviceKey));
	const gateways = new Set(given.gateways.map(serviceKey));
	const flows = new Set(given.flows.map((x) => x.name));
	const flowsRead = !reading.unresolved.some((u) => u.form === "flow");
	const at = `${server}/${BACKEND_LAYOUT.registrations}`;
	const project = known(at) ? new FlowFile(parseFile(at), known) : undefined;
	const list = project?.consts.get("registrations");
	const listed = project && filesNamed(project, list);

	let gate: string | undefined;
	let ungatedRead = true;
	const open = new Set<string>();
	const standing = new Set<string>();
	const asked = new Set<string>();
	const files = listFiles(root, server, ["**/*.ts"]).filter(
		(file) =>
			!TEST_FILE.test(file) &&
			placeInModules(file, server, given.modules) === "registration",
	);
	if (project !== undefined && list !== undefined)
		for (const n of elementsOf(list)) {
			const from = project.imported(unwrap(n));
			if (
				from?.name === "registration" &&
				placeInModules(from.file, server) === "registration"
			)
				continue;
			reading.unresolved.push({
				file: at,
				text: `ungated: ${firstLineOf(project.s, n ?? list)}`,
				form: "ungated",
			});
			ungatedRead = false;
		}
	for (const path of files) {
		const file = new FlowFile(parseFile(path), known);
		const module = posix.dirname(path);
		const stray = (form: NonNullable<UnreadText["form"]>, text: string) =>
			reading.unresolved.push({ file: path, text: `${form}: ${text}`, form });
		const line = (n: N) => firstLineOf(file.s, n);
		const registration = unwrap(file.consts.get("registration"));
		if (registration === undefined) {
			if (listed?.has(path)) {
				stray("ungated", "no const registration");
				ungatedRead = false;
			}
			continue;
		}
		const unwritten: N[] =
			registration.type === "ObjectExpression"
				? registration.properties.filter(
						(p: N) => p.type !== "Property" || p.computed,
					)
				: [registration];
		for (const n of unwritten) stray("ungated", line(n));
		if (unwritten.length > 0) ungatedRead = false;

		const inEffect = listed === undefined || listed.has(path);
		const named = prop(registration, "gate");
		if (named !== undefined) {
			const from = file.imported(unwrap(named));
			if (!inEffect) stray("gate", `${at} does not list this registration`);
			else if (
				gate !== undefined ||
				from?.name !== "gate" ||
				from.file !== `${module}/gate.ts`
			)
				stray("gate", line(named));
			else gate = from.file;
		}

		const ungated = prop(registration, "ungated");
		if (ungated !== undefined && !inEffect) {
			stray("ungated", `${at} does not list this registration`);
			ungatedRead = false;
		} else if (ungated !== undefined) {
			for (const n of elementsOf(ungated)) {
				const from = file.imported(unwrap(n));
				if (
					from?.file.startsWith(`${module}/`) &&
					services.has(serviceKey(from))
				)
					open.add(serviceKey(from));
				else {
					stray("ungated", line(n ?? ungated));
					ungatedRead = false;
				}
			}
		}

		const health = prop(registration, "health");
		if (health !== undefined && !inEffect)
			stray("health", `${at} does not list this registration`);
		else if (health !== undefined) {
			const checks = unwrap(health);
			for (const n of checks.type === "ObjectExpression"
				? checks.properties
				: [checks]) {
				const from =
					n.type === "Property" && !n.computed
						? file.imported(unwrap(n.value))
						: undefined;
				if (
					from?.file.startsWith(`${module}/`) &&
					gateways.has(serviceKey(from))
				)
					asked.add(serviceKey(from));
				else stray("health", line(n));
			}
		}

		const begun = prop(registration, "standing");
		if (begun !== undefined && !inEffect)
			stray("standing", `${at} does not list this registration`);
		else if (begun !== undefined)
			for (const n of elementsOf(begun)) {
				const name = file.str(n);
				if (name !== undefined && flows.has(name)) standing.add(name);
				else if (flowsRead) stray("standing", line(n ?? begun));
			}
	}
	return {
		...(gate === undefined ? {} : { gate }),
		gateOf: (service) =>
			gate === undefined
				? undefined
				: open.has(serviceKey(service))
					? "open"
					: ungatedRead
						? "gated"
						: undefined,
		standing,
		inHealth: (gateway) => asked.has(serviceKey(gateway)),
	};
}

function elementsOf(n: N): N[] {
	const list = unwrap(n);
	return list.type === "ArrayExpression" ? list.elements : [list];
}
