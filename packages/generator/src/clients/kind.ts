import {
	BACKEND_LAYOUT,
	type ClientForm,
	type PageRender,
	place,
} from "@psytogen/mapper";
import { DECLARATION } from "../add-module.js";
import { APP, AUTH } from "../add-surface.js";
import type { BackendPackagePatch } from "../backend-package.js";
import { ENV_FILE } from "../new-project.js";
import {
	LINE_WIDTH,
	readTemplates,
	substitute,
	TAB_WIDTH,
	type TemplateSet,
	templateDirectory,
} from "../templates.js";
import type { Variable } from "../variables.js";
import { by, type Key, readerOf, type Served } from "../write.js";

export type { BackendPackagePatch } from "../backend-package.js";

export const CLIENTS = place("clients");

export type ClientPlace = {
	readonly name: string;
	readonly base: string;
	readonly port: number;
};

export function capitalised(name: string): string {
	return `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
}

export function clientDirectory(name: string): string {
	return `${CLIENTS}/${name}`;
}

export function providerDirectory(name: string): string {
	return place("webProvider", { client: name });
}

export function portVariable(name: string): string {
	return `${name.toUpperCase()}_PORT`;
}

export function under(base: string, rest: string): string {
	if (rest === "") return base;
	return `${base === "/" ? "" : base}/${rest}`;
}

export function placeValues(place: ClientPlace): Record<string, string> {
	return {
		client: place.name,
		Client: capitalised(place.name),
		base: place.base,
		assets: place.base === "/" ? "/" : `${place.base}/`,
		home: place.base,
		signIn: under(place.base, "sign-in"),
		signUp: under(place.base, "sign-up"),
		verifyEmail: under(place.base, "verify-email"),
		resetPassword: under(place.base, "reset-password"),
		manifest: under(place.base, "__manifest"),
		port: String(place.port),
		portVariable: portVariable(place.name),
	};
}

const SCRIPT_FORMS = "{ts,tsx,js,jsx,mjs,cjs,mts,cts}";

export const ROOT_TSCONFIG = "tsconfig.json";

export const SHARED_CLIENT: TemplateSet = "clients/shared/client";

export const SHARED_CLIENT_AUTH: TemplateSet = "clients/shared/client-auth";

export const SHARED_CHAT: TemplateSet = "clients/shared/chat";

export const SHARED_POLICY: TemplateSet = "clients/shared/policy";

export const AGENT_TYPE_CHAT = [
	"ConversationPanel.tsx",
	"InboxPanel.tsx",
	"WaitingPanel.tsx",
] as const;

export const PAGES = place("pageDeclarations");

export const PAGES_MODULE = PAGES.slice(0, PAGES.lastIndexOf("/"));

export const SHARED_PAGES: TemplateSet = "clients/shared/pages";

export const PATHS_MODULE = place("paths");

export const SHARED_PATHS: TemplateSet = "clients/shared/paths";

export function pathsFiles(
	auth: boolean,
	name: string,
	values: Readonly<Record<string, string>>,
): Record<string, string> {
	const templates = readTemplates(
		templateDirectory(
			auth ? "clients/shared/client-paths-auth" : "clients/shared/client-paths",
		),
	);
	return {
		[urlsOf(name)]: substitute(templates["paths.ts"] ?? "", values),
		[`${PATHS_MODULE}/${name}.test.ts`]: substitute(
			templates["paths.test.ts"] ?? "",
			values,
		),
	};
}

export function pathsSpecifier(backend: string, client: string): string {
	return `${backend}/${BACKEND_LAYOUT.paths}/${client}`;
}

export function pathsExport(name: string): Record<string, string> {
	return {
		[`./${BACKEND_LAYOUT.paths}/${name}`]: `./src/${BACKEND_LAYOUT.paths}/${name}.ts`,
	};
}

export type KindInsertion = {
	file: string;
	anchor: string;
	lines: string[];
	mark?: string;
	key?: Key | undefined;
	usedBy?: readonly Served[] | undefined;
	follows?: string | undefined;
};

export type PageInput = {
	client: Pick<ClientPlace, "name">;
	name: string;
	Name: string;
	path: string;
	reads?: string;
	streams?: string;
	policy?: string;
	flow?: string;
	conversation?: true;
	key?: string;
	render?: PageRender;
	guarded: boolean;
	access: string;
	auth: boolean;
	declaration: KindInsertion;
	paths: string;
};

export type PageOutput = {
	files: Record<string, string>;
	insertions: KindInsertion[];
};

export function policyDocument(client: string): Record<string, string> {
	return Object.fromEntries(
		Object.entries(readTemplates(templateDirectory(SHARED_POLICY))).map(
			([path, text]) => [`${clientDirectory(client)}/src/${path}`, text],
		),
	);
}

export type PageWriter = {
	problem(root: string, input: PageInput): string | undefined;
	write(input: PageInput): PageOutput;
};

export type KindServer = BackendPackagePatch & {
	sets(auth: boolean): readonly TemplateSet[];
	web(auth: boolean): readonly TemplateSet[];
	readonly readsSecurity?: true;
};

export type ComposeLine = {
	readonly anchor: string;
	readonly lines: readonly string[];
};

export const COMPOSE = "compose.yaml";

export function clientVolume(name: string): ComposeLine[] {
	const volume = `client_${name}_node_modules`;
	const directory = clientDirectory(name);
	return [
		{
			anchor: "client-volumes",
			lines: [
				`- ${volume}:/app/${directory}/node_modules`,
				`- ./${directory}/node_modules/.compose:/keep/${directory}`,
			],
		},
		{ anchor: "client-volume-names", lines: [`${volume}:`] },
	];
}

export type ClientKind = {
	readonly form: ClientForm;
	sets(auth: boolean): readonly TemplateSet[];
	readonly server: KindServer;
	lines(auth: boolean, place: ClientPlace): readonly KindInsertion[];
	bullet(name: string, place: ClientPlace): readonly string[];
	variables(place: ClientPlace): readonly Variable[];
	readonly devServer: boolean;
	compose(place: ClientPlace): readonly ComposeLine[];
	readonly page: PageWriter;
	readonly seo: boolean;
};

export function clientDeclaration(name: string, form: ClientForm): string[] {
	return [
		`export const ${name} = psytogen.defineClient({`,
		`\tname: "${name}",`,
		`\tpath: "${clientDirectory(name)}",`,
		'\tlayer: "client",',
		`\tform: "${form}",`,
		"});",
	];
}

export function registrationLines(
	place: ClientPlace,
	form: ClientForm,
): KindInsertion[] {
	const directory = clientDirectory(place.name);
	return [
		{
			file: ROOT_TSCONFIG,
			anchor: "references",
			lines: [`{ "path": "./${directory}" },`],
			key: by.element(`./${directory}`),
		},
		{
			file: DECLARATION,
			anchor: "include",
			lines: [`"${directory}/src/**/*.${SCRIPT_FORMS}",`],
			key: by.element(`${directory}/src/**/*.${SCRIPT_FORMS}`),
		},
		{
			file: DECLARATION,
			anchor: "layers",
			lines: [
				"export const client = psytogen.defineLayer({",
				'\tname: "client",',
				'\tmayImport: ["api", "paths"],',
				"});",
			],
			key: by.declared("client"),
		},
		{
			file: DECLARATION,
			anchor: "clients",
			lines: clientDeclaration(place.name, form),
			key: by.declared(place.name),
		},
		modulePathLine(PATHS_MODULE),
	];
}

export function modulePathLine(path: string): KindInsertion {
	return {
		file: DECLARATION,
		anchor: "modulePaths",
		lines: [`"${path}",`],
		key: by.element(path),
	};
}

export function mountOf(name: string): string {
	return `mount${capitalised(name)}Client`;
}

export function webProviderLines(place: ClientPlace): KindInsertion[] {
	const mount = mountOf(place.name);
	const from = `../clients/${place.name}/web.ts`;
	const mounted: Served = { anchor: "routes", key: by.called(mount) };
	return [
		modulePathLine(providerDirectory(place.name)),
		{
			file: APP,
			anchor: "route-imports",
			lines: [`import { mountWeb as ${mount} } from "${from}";`],
			key: by.imported([mount], from),
			usedBy: [mounted],
		},
		{
			file: APP,
			anchor: "routes",
			lines: [`${mount}(app);`],
			key: mounted.key,
		},
	];
}

const ENV_FROM_AUTH = "../../providers/env/env.ts";

export function devServerLines(place: ClientPlace): KindInsertion[] {
	const variable = portVariable(place.name);
	const one = `export const ${variable} = Config.Port("${variable}").pipe(Config.withDefault(${place.port}));`;
	const listed: Served = { anchor: "dev-servers", key: by.element(variable) };
	return [
		{
			file: ENV_FILE,
			anchor: "config",
			lines:
				one.length <= LINE_WIDTH
					? [one]
					: [
							`export const ${variable} = Config.Port("${variable}").pipe(`,
							`\tConfig.withDefault(${place.port}),`,
							");",
						],
			key: by.declared(variable),
		},
		{
			file: AUTH,
			anchor: "env-imports",
			lines: [`${variable},`],
			key: by.imported([variable], ENV_FROM_AUTH),
			usedBy: [listed],
		},
		{
			file: AUTH,
			anchor: listed.anchor,
			lines: [`${variable},`],
			key: listed.key,
		},
	];
}

export function urlsOf(name: string): string {
	return `${PATHS_MODULE}/${name}.ts`;
}

const PANEL_IMPORT =
	'import { type ChatFlow, ChatPanel } from "../ChatPanel.tsx";';
const FLOW_LINE = "const FLOW: ChatFlow = {";
const PANEL_LINE =
	"\treturn <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;";

export function forAgentType(text: string, flow: string): string {
	const lines = text.split("\n");
	const signal = `\tsignal: flows.${flow}Signal,`;
	const [importAt, flowAt, signalAt, panelAt] = [
		PANEL_IMPORT,
		FLOW_LINE,
		signal,
		PANEL_LINE,
	].map((line) => {
		const at = lines.indexOf(line);
		if (at < 0) {
			throw new Error(
				`an agent type's chat page is written from the line "${line.trim()}" of the chat page template, which the template does not hold`,
			);
		}
		return at;
	}) as [number, number, number, number];
	lines[importAt] =
		'import {\n\ttype AgentTypeFlow,\n\tConversationPanel,\n} from "../ConversationPanel.tsx";';
	lines[flowAt] = "const FLOW: AgentTypeFlow = {";
	lines[panelAt] =
		"\treturn <ConversationPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;";
	lines.splice(signalAt + 1, 0, `\tsend: flows.${flow}Send,`);
	return lines.join("\n");
}

export function urlCall(name: string, path: string, id = ":id"): string {
	return `urls.${name}(${path.includes(":id") ? JSON.stringify(id) : ""})`;
}

function urlValue(path: string): string {
	return path.includes(":id")
		? `\`${path.replace(":id", `\${id}`)}\``
		: `"${path}"`;
}

export function urlLines(name: string, path: string): string[] {
	const head = path.includes(":id")
		? `${name}: (id: string) =>`
		: `${name}: () =>`;
	const value = `${urlValue(path)},`;
	const line = `${head} ${value}`;
	return TAB_WIDTH + line.length > LINE_WIDTH ? [head, `\t${value}`] : [line];
}

export function urlTest(
	client: string,
	name: string,
	path: string,
): KindInsertion {
	const head = `expect(${urlCall(name, path)}).toBe(`;
	const line = `${head}"${path}");`;
	return {
		file: `${PATHS_MODULE}/${client}.test.ts`,
		anchor: "page-urls",
		lines:
			TAB_WIDTH + line.length > LINE_WIDTH
				? [head, `\t"${path}",`, ");"]
				: [line],
	};
}

export const CLIENT_URLS = `${PAGES_MODULE}/urls.ts`;

export function clientUrlsLines(name: string): KindInsertion[] {
	const source = `../../${BACKEND_LAYOUT.paths}/${name}.ts`;
	const imported = `${name}Urls`;
	const property: Served = {
		anchor: "client-urls",
		key: by.property(name, "URLS"),
	};
	return [
		{
			file: CLIENT_URLS,
			anchor: "client-urls-imports",
			lines: [`import { urls as ${imported} } from "${source}";`],
			key: by.imported([imported], source),
			usedBy: [property],
		},
		{
			file: CLIENT_URLS,
			anchor: "client-urls",
			lines: [`${name}: ${imported},`],
			key: property.key,
		},
	];
}

export function urlKeyProblem(
	root: string,
	input: PageInput,
): string | undefined {
	const urls = urlsOf(input.client.name);
	const taken = readerOf("add page", root).has(
		urls,
		"page-urls",
		by.property(input.name, "urls"),
	);
	return taken
		? `the page name "${input.name}" is refused: its key "${input.name}" is already in ${urls} without a declaration in ${PAGES}`
		: undefined;
}

function toolsLines(tools: readonly string[]): string[] {
	const line = `\ttools: [${tools.map((tool) => `"${tool}"`).join(", ")}],`;
	return line.length - 1 + TAB_WIDTH > LINE_WIDTH
		? ["\ttools: [", ...tools.map((tool) => `\t\t"${tool}",`), "\t],"]
		: [line];
}

export function pageIdentifier(client: string, name: string): string {
	return `${client}${capitalised(name)}Page`;
}

export function pageDeclaration(
	client: string,
	name: string,
	reads: string | undefined,
	tools: readonly string[],
	streams: string | undefined,
): KindInsertion & { key: Key } {
	return {
		file: PAGES,
		anchor: "pages",
		lines: [
			`export const ${pageIdentifier(client, name)} = definePage({`,
			`\tname: "${name}",`,
			`\tclient: "${client}",`,
			`\treads: [${reads === undefined ? "" : `"${reads}"`}],`,
			...toolsLines(tools),
			...(streams === undefined ? [] : [`\tstreams: ["${streams}"],`]),
			"});",
		],
		key: by.declared(pageIdentifier(client, name)),
	};
}

export function definePageImport(
	pages: readonly (KindInsertion & { key: Key })[],
): KindInsertion {
	return {
		file: PAGES,
		anchor: "pages-imports",
		lines: ['import { definePage } from "@psytogen/mapper/declare";'],
		key: by.imported(["definePage"], "@psytogen/mapper/declare"),
		usedBy: pages.map(({ anchor, key }) => ({ anchor, key })),
	};
}

export function pagesLines(auth: boolean, place: ClientPlace): KindInsertion[] {
	const { name } = place;
	const pages = [
		pageDeclaration(name, "home", undefined, [], undefined),
		...(auth
			? ["signIn", "signUp", "verifyEmail", "resetPassword"].map((page) =>
					pageDeclaration(name, page, undefined, [], undefined),
				)
			: []),
	];
	return [
		modulePathLine(PAGES_MODULE),
		definePageImport(pages),
		...pages,
		...clientUrlsLines(name),
	];
}
