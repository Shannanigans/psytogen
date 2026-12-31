import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import {
	addAgent,
	addAgentType,
	addClient,
	addCorpus,
	addEntity,
	addEval,
	addFlow,
	addGdpr,
	addMigration,
	addModule,
	addPage,
	addPolicies,
	addReadModel,
	addSeo,
	addSurface,
	type NewProjectOptions,
	newProject,
} from "./index.js";

const FIXTURES = join(import.meta.dirname, "..", "fixtures");
const TEMPLATES = join(import.meta.dirname, "..", "templates");
const COPIES_FILE = join(FIXTURES, "template-copies.json");

export function templateCopies(): Record<string, string> {
	return JSON.parse(readFileSync(COPIES_FILE, "utf8"));
}

export function filesUnder(dir: string, prefix = ""): string[] {
	const found: string[] = [];
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			found.push(...filesUnder(dir, path));
		} else found.push(path);
	}
	return found;
}

const digest = (bytes: Buffer) =>
	createHash("sha256").update(bytes).digest("hex");

export function templateMatching(): (bytes: Buffer) => string | undefined {
	const found = new Map<string, string>();
	for (const path of filesUnder(TEMPLATES)) {
		const key = digest(readFileSync(join(TEMPLATES, path)));
		if (!found.has(key)) found.set(key, path);
	}
	return (bytes) => found.get(digest(bytes));
}

function rewrite(dir: string, generated: string): void {
	const at = relative(FIXTURES, dir);
	const templateOf = templateMatching();
	const copies = templateCopies();
	for (const path of filesUnder(dir)) {
		const file = join(generated, path);
		if (!existsSync(file)) continue;
		const template = templateOf(readFileSync(file));
		if (template === undefined) {
			writeFileSync(join(dir, path), readFileSync(file));
		} else {
			rmSync(join(dir, path));
			let parent = dirname(join(dir, path));
			while (parent !== dir && readdirSync(parent).length === 0) {
				rmSync(parent, { recursive: true });
				parent = dirname(parent);
			}
			copies[`${at}/${path}`] = template;
		}
	}
	for (const copy of Object.keys(copies)) {
		if (!copy.startsWith(`${at}/`)) continue;
		const file = join(generated, copy.slice(at.length + 1));
		if (!existsSync(file)) continue;
		const template = templateOf(readFileSync(file));
		if (template !== undefined) {
			copies[copy] = template;
			continue;
		}
		const held = join(FIXTURES, copy);
		mkdirSync(dirname(held), { recursive: true });
		writeFileSync(held, readFileSync(file));
		delete copies[copy];
	}
	const sorted = Object.keys(copies).sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	);
	writeFileSync(
		COPIES_FILE,
		`${JSON.stringify(Object.fromEntries(sorted.map((copy) => [copy, copies[copy]])), null, "\t")}\n`,
	);
}

export function fixtureTree(
	dir: string,
	generated?: string,
): Record<string, string> {
	if (process.env.PSYTOGEN_FIXTURES === "write" && generated !== undefined) {
		rewrite(dir, generated);
	}
	const at = relative(FIXTURES, dir);
	const files = new Map<string, string>(
		filesUnder(dir).map((path) => [
			path,
			readFileSync(join(dir, path), "utf8"),
		]),
	);
	for (const [copy, template] of Object.entries(templateCopies())) {
		if (!copy.startsWith(`${at}/`)) continue;
		files.set(
			copy.slice(at.length + 1),
			readFileSync(join(TEMPLATES, template), "utf8"),
		);
	}
	return Object.fromEntries(
		[...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
	);
}

export const WITH_AUTH: NewProjectOptions = {
	name: "demo",
	mapper: "link:/somewhere/mapper",
	flow: "link:/somewhere/flow",
	runtime: "link:/r",
	cli: "link:/somewhere/cli",
};

export function fullProject(dir: string, form: "spa" | "ssr"): string {
	newProject(dir, WITH_AUTH);
	addClient(dir, { client: "web", form, base: "/" });
	const flow = "link:/f";
	const runtime = "link:/r";
	const model = "link:/model";
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	addSurface(dir, { module: "Order", name: "list", binding: "trpc" });
	addSurface(dir, {
		module: "Order",
		name: "lookup",
		binding: "mcp",
		offers: "list",
	});
	addFlow(dir, { module: "Order", name: "fulfil", flow, runtime });
	addReadModel(dir, {
		module: "Order",
		name: "totals",
		from: "Order",
		kept: ["after"],
	});
	addEval(dir, { module: "Order", flow: "fulfil" });
	addMigration(dir, { module: "Order", flow: "fulfil", from: "0" });
	addSurface(dir, { module: "Order", name: "hello", binding: "command" });
	addAgent(dir, {});
	addAgentType(dir, { module: "Order", name: "triage", flow, runtime, model });
	addCorpus(dir, {
		module: "Document",
		read: "owner",
		write: "signed-in",
		flow,
		runtime,
		model,
	});
	addPage(dir, {
		name: "chat",
		path: "/chat/:id",
		streams: "Order.fulfil",
		...(form === "ssr" ? { render: "client" as const } : {}),
	});
	addPolicies(dir);
	addGdpr(dir, { flow, runtime });
	addPage(dir, {
		name: "terms",
		path: "/terms",
		policy: "terms",
		...(form === "ssr" ? { render: "server" as const } : {}),
	});
	if (form === "ssr") {
		addSeo(dir, { module: "Order" });
		addClient(dir, { client: "admin", form: "spa", base: "/admin" });
		addPage(dir, {
			client: "admin",
			name: "orders",
			path: "/admin/orders/:id",
			reads: "Order",
		});
	}
	return dir;
}
