import { existsSync } from "node:fs";
import { join } from "node:path";
import { needsEntity, samplesFor, samplesOf } from "./add-entity.js";
import { WORKER } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	modulesOf,
	routerKey,
} from "./add-module.js";
import { serviceAlias } from "./add-service.js";
import {
	APP,
	declaration,
	declaredSurface,
	MCP_SURFACES,
	offerImports,
	olderFormProblem,
	SERVER_INDEX,
	toolIdentifier,
} from "./add-surface.js";
import { projectNameOf, readBackendPackage } from "./backend-package.js";
import {
	type ClientKind,
	declaredClients,
	KINDS,
	type KindInsertion,
	kindOf,
	olderClientProblem,
	PAGES,
} from "./clients/index.js";
import {
	BRIEFING_ANCHOR,
	briefingNamed,
	briefingPath,
	ENV_FILE,
} from "./new-project.js";
import { ASK } from "./roles.js";
import {
	fitted,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	type InsertOutcome,
	insertAtAnchor,
	joinedImports,
	readerOf,
	SETTLED,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const SITEMAP = "GET /sitemap.xml";

export type AddSeoOptions = Formatting & {
	module: string;
};

export type SeoInsertion = KindInsertion & { outcome: InsertOutcome };

export type AddSeoResult = WriteResult & {
	insertions: SeoInsertion[];
	byHand?: string[];
};

const CRAWL_RULE = "mayCrawl";

const CRAWL_LINES = [
	"",
	`export const ${CRAWL_RULE} = rule(anyone);`,
	"",
	"export const CRAWL_REFUSED = {",
	`\treason: "you may not read this site's crawl files",`,
	`\tnext: "${ASK}",`,
	"};",
];

const ROUTES = [
	["sitemap", "/sitemap.xml", "XML"],
	["sitemapFile", "/sitemaps/:file", "XML"],
	["robots", "/robots.txt", "TEXT"],
	["feed", "/rss.xml", "RSS"],
] as const;

export function seoBullet(module: string): string[] {
	return [
		"- SEO: `/sitemap.xml`, `/sitemaps/<n>.xml`, `/robots.txt` and `/rss.xml` are routes of",
		`  \`${MODULES}/${module}/routes.ts\`, each offering a service, from the module's \`entries\``,
		"  (empty until filled in); `pnpm start` needs `SITE_ORIGIN`.",
		"  Detail: `pnpm psytogen project-seo --help`.",
	];
}

function projectName(root: string): string {
	const fields = readBackendPackage(root);
	const name = typeof fields === "object" ? projectNameOf(fields) : undefined;
	if (name === undefined) {
		throw new Error(
			"add seo needs backend/package.json named @<name>/backend, as psytogen new writes it",
		);
	}
	return name;
}

export function addSeo(root: string, options: AddSeoOptions): AddSeoResult {
	const { module } = options;
	const problem = moduleNameProblem(module, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	const reader = readerOf("add seo", root);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add seo needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	needsEntity(root, "add seo", module);
	if (!existsSync(at(PAGES))) {
		throw new Error(
			`add seo needs ${PAGES} under the root (add the client with psytogen add client --kind ssr)`,
		);
	}
	const clients = declaredClients(root, "add seo");
	if (clients.length === 0) {
		throw new Error(
			`add seo needs a client: ${DECLARATION} declares none (add one with psytogen add client <name> --kind <form> --base </p>)`,
		);
	}
	const kinds = clients.map((client) => {
		const older = olderClientProblem(client);
		if (older !== undefined) throw new Error(`add seo is refused: ${older}`);
		return kindOf(client.fields.get("form") as string) as ClientKind;
	});
	if (!kinds.some((kind) => kind.seo)) {
		const held = [...new Set(kinds.map((kind) => kind.form))];
		const forms = KINDS.filter((k) => k.seo).map((k) => k.form);
		throw new Error(
			`add seo writes nothing for a client of form "${held.join('" or "')}": its pages are rendered in the browser, so a crawler reads no page's content; add seo is for a client of form ${forms.join(", ")}`,
		);
	}
	const key = routerKey(module);
	if (!existsSync(at(WORKER))) {
		throw new Error(
			`add seo needs the flow worker, whose store the purge follower wraps: add a flow first (psytogen add flow ${module}.<name>)`,
		);
	}
	for (const other of modulesOf(root).filter((each) => each !== module)) {
		const file = `${MODULES}/${other}/surfaces.ts`;
		if (
			reader
				.declarations(file)
				.some((each) => each.fields.get("name") === SITEMAP)
		) {
			throw new Error(
				`add seo is once a project: ${file} declares ${SITEMAP}; list another module's entries in that module's services/entries.ts by hand`,
			);
		}
	}
	const surfaces = `${directory}/surfaces.ts`;
	const routes = `${directory}/routes.ts`;
	const documents = `${directory}/seo.ts`;
	for (const [name] of ROUTES) {
		const bindingOf = (identifier: string, file: string) => {
			const found = declaredSurface(reader, file, identifier);
			if (found === undefined) return undefined;
			const older = olderFormProblem(file, identifier, found.stated);
			if (older !== undefined) throw new Error(older);
			return found.binding;
		};
		const own = bindingOf(`${name}Surface`, surfaces);
		const tool = bindingOf(toolIdentifier(key, name), MCP_SURFACES);
		const [owner, other] =
			own !== undefined && own !== null && own !== "http"
				? [module, own]
				: tool !== undefined
					? ["Mcp", tool ?? "mcp"]
					: [module, undefined];
		if (other !== undefined) {
			throw new Error(
				`the surface name "${name}" is refused: ${owner} declares it with binding ${other}`,
			);
		}
	}
	for (const [name, path] of ROUTES) {
		const found = reader.declaration(surfaces, `${name}Surface`);
		const differs =
			found === undefined
				? undefined
				: fieldsDiffer(surfaces, found, { name: `GET ${path}`, module });
		if (differs !== undefined) {
			throw new Error(`the surface name "${name}" is refused: ${differs}`);
		}
	}

	const name = projectName(root);
	const values = { Module: module, key, name };
	const sets = readTemplates(templateDirectory("seo"));
	const skeletons = readTemplates(templateDirectory("surface"));
	const samples = samplesFor(
		root,
		"add seo",
		module,
		existsSync(at(samplesOf(module))),
	);
	const files: Record<string, string> = { ...samples.files };
	for (const [path, text] of Object.entries(sets)) {
		files[`${directory}/${path.replace(/^module\//, "")}`] = fitted(
			substitute(text, values),
			name,
		);
	}
	files[surfaces] = skeletons["surfaces.ts"] as string;
	files[routes] = skeletons["routes.ts"] as string;
	const register = `register${module}Routes`;
	const registered = { anchor: "routes", key: by.called(register) };
	const held = reader.text(routes);
	const rules = `${directory}/rule.ts`;
	const asked = { anchor: "rules", key: by.declared(CRAWL_RULE) };
	const briefing = briefingPath(root);
	const readSite = { anchor: "start", key: by.called("readConfig") };
	const insertions = wantedOf<KindInsertion>(reader, [
		...joinedImports(
			rules,
			reader.text(rules),
			"rule-imports",
			["anyone", "rule"].map((word) => [word, [asked]] as const),
			"@psytogen/flow",
		),
		{ file: rules, ...asked, lines: CRAWL_LINES },
		{
			file: APP,
			anchor: "route-imports",
			lines: [
				`import { registerRoutes as ${register} } from "../../modules/${module}/routes.ts";`,
			],
			key: by.imported([register], `../../modules/${module}/routes.ts`),
			usedBy: [registered],
		},
		{ file: APP, ...registered, lines: [`${register}(app);`] },
		...offerImports(routes, held, [["handle", []]]),
		...ROUTES.map(([service]) => {
			const alias = serviceAlias(module, service);
			const from = `./services/${service}.ts`;
			return {
				file: routes,
				anchor: "imports",
				lines: [`import { ${service} as ${alias} } from "${from}";`],
				key: by.imported([alias], from),
			};
		}),
		{
			file: routes,
			anchor: "imports",
			lines: ['import { RSS, TEXT, XML } from "./seo.ts";'],
			key: by.imported(["RSS", "TEXT", "XML"], "./seo.ts"),
		},
		...ROUTES.map(([service, path, sent]) => ({
			file: routes,
			anchor: "routes",
			lines: [
				"app.route({",
				'\tmethod: "GET",',
				`\turl: "${path}",`,
				`\thandler: handle(${serviceAlias(module, service)}, ${sent}),`,
				"});",
			],
			...(reader.has(surfaces, "surfaces", by.declared(`${service}Surface`))
				? { key: SETTLED }
				: {}),
		})),
		...ROUTES.map(([service, path]) => ({
			file: surfaces,
			anchor: "surfaces",
			lines: declaration(service, {
				surface: `GET ${path}`,
				module,
				binding: "http",
			}),
			key: by.declared(`${service}Surface`),
		})),
		{
			file: ENV_FILE,
			anchor: "config",
			lines: [
				'export const SITE_ORIGIN = Config.String("SITE_ORIGIN").pipe(',
				`\tinDevelopment(PORT.pipe(Config.map((port) => \`http://127.0.0.1:\${port}\`))),`,
				");",
			],
			key: by.declared("SITE_ORIGIN"),
		},
		{
			file: SERVER_INDEX,
			anchor: "env-imports",
			lines: ["SITE_ORIGIN,"],
			key: by.imported(["SITE_ORIGIN"], "../../providers/env/env.ts"),
			usedBy: [readSite],
		},
		{
			file: SERVER_INDEX,
			...readSite,
			lines: ["readConfig(SITE_ORIGIN);"],
		},
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: seoBullet(module),
		},
	]);
	checkAnchors(
		"add seo",
		root,
		files,
		insertions.filter(
			(i) => !(i.anchor === BRIEFING_ANCHOR && briefing === undefined),
		),
	);
	const result = writeTree(root, files);
	const byHand = [
		...samples.byHand,
		...(result.written.includes(documents)
			? [
					`by hand: list the site's fixed pages in PAGES of ${documents}, and its entries in ${directory}/services/entries.ts: /sitemap.xml answers 404 while both are empty`,
				]
			: []),
	];
	return {
		...result,
		insertions: insertions.map((insertion) => ({
			...shownOf(insertion),
			outcome:
				insertion.anchor === BRIEFING_ANCHOR && briefing === undefined
					? "absent"
					: insertAtAnchor(
							at(insertion.file),
							insertion.anchor,
							insertion.lines,
							insertion.key,
						),
		})),
		...(byHand.length > 0 ? { byHand } : {}),
	};
}
