import { DECLARATION } from "../add-module.js";
import { readTemplates, substitute, templateDirectory } from "../templates.js";
import type { Variable } from "../variables.js";
import { by } from "../write.js";
import {
	AGENT_TYPE_CHAT,
	type ClientKind,
	type ClientPlace,
	clientDirectory,
	clientVolume,
	forAgentType,
	type KindInsertion,
	modulePathLine,
	type PageInput,
	type PageOutput,
	pagesLines,
	policyDocument,
	registrationLines,
	SHARED_CHAT,
	SHARED_CLIENT,
	SHARED_CLIENT_AUTH,
	SHARED_PAGES,
	SHARED_PATHS,
	urlCall,
	urlKeyProblem,
	urlLines,
	urlsOf,
	urlTest,
	webProviderLines,
} from "./kind.js";

const routesOf = (name: string) => `${clientDirectory(name)}/src/routes.ts`;
const configOf = (name: string) =>
	`${clientDirectory(name)}/react-router.config.ts`;
const testsOf = (name: string) =>
	`${clientDirectory(name)}/src/routes.test.tsx`;

export const SITE_ORIGIN: Variable = {
	name: "SITE_ORIGIN",
	lines: [
		"# pnpm build, and pnpm start once add seo wrote the crawl files: the site's",
		"# public origin; set, it is the development origin too.",
		"# SITE_ORIGIN=https://example.com",
	],
};

export const PURGE = "backend/src/providers/purge";

function buildLine(place: ClientPlace): KindInsertion {
	const build = `${clientDirectory(place.name)}/build`;
	return {
		file: DECLARATION,
		anchor: "external",
		lines: [`"${build}",`],
		key: by.element(build),
	};
}

function lines(auth: boolean, place: ClientPlace): KindInsertion[] {
	return [
		...registrationLines(place, "ssr"),
		buildLine(place),
		...pagesLines(auth, place),
		modulePathLine(PURGE),
		...webProviderLines(place),
	];
}

function bullet(name: string, place: ClientPlace): string[] {
	const directory = clientDirectory(place.name);
	return [
		`- The client \`${place.name}\`: \`${directory}/\` (\`@${name}/${place.name}\`), form \`ssr\` at \`/\`, rendered by the`,
		"  server on `PORT`; routes in `src/routes.ts`; `pnpm build` needs `SITE_ORIGIN`.",
		"  Detail: `pnpm psytogen project-client --help`.",
	];
}

function problem(root: string, input: PageInput): string | undefined {
	const { render, reads, streams, guarded } = input;
	if (render === "static" && reads !== undefined) {
		return "--render static refuses --reads: a page rendered at build has no request, so its loader cannot read through the caller; a page reading an entity takes --render server";
	}
	if (render === "static" && streams !== undefined) {
		return "--render static refuses --streams: a chat page streams in the browser and takes --render client";
	}
	if (render === "static" && guarded) {
		return "--render static needs --access anyone: a page rendered at build has no session, so it cannot sit inside the guard";
	}
	if (render === "client" && reads !== undefined) {
		return "--reads takes --render server: a page reading an entity is rendered on the server through the caller, so the first HTML holds its state";
	}
	if (render === "server" && streams !== undefined) {
		return "--streams takes --render client: a chat page streams in the browser";
	}
	if (render !== "server" && input.policy !== undefined) {
		return "--policy takes --render server: a page shows the version in force on the day it is asked for, and its text is in the first HTML";
	}
	return urlKeyProblem(root, input);
}

function metaLines(input: PageInput): string[] {
	const { Name, render, access } = input;
	const route = `${Name}Route`;
	return [
		`test("the ${input.name} page's meta and headers", () => {`,
		'\tconst location = { pathname: "/", search: "" };',
		`\tconst tags = ${route}.meta({ location });`,
		`\texpect(tags).toContainEqual({ title: "${Name}" });`,
		...(render !== "server"
			? []
			: access === "anyone"
				? [`\texpect(${route}.headers()).toHaveProperty("Cache-Control");`]
				: [
						`\texpect(${route}.headers()).toEqual({ "Cache-Control": PRIVATE });`,
					]),
		"});",
	];
}

function policyTestLines(input: PageInput): string[] {
	const { name, Name, policy } = input;
	const route = `${Name}Route`;
	return [
		`test("the ${name} page reads its policy through the caller and shows it", async () => {`,
		"\tconst read = async (asked: { name: string; version?: number }) => ({",
		"\t\tversion: asked.version ?? 2,",
		'\t\tfrom: "2026-01-01",',
		"\t\ttext: asked.name,",
		"\t\tversions: [],",
		"\t});",
		"\tconst context = { get: () => ({ policies: { read } }) };",
		'\tconst request = new Request("http://127.0.0.1/?version=1");',
		"\tconst args = { context, request } as never;",
		`\tconst page = await ${route}.loader(args);`,
		`\tconst Component = ${route}.default;`,
		"\tconst Stub = createRoutesStub([",
		'\t\t{ id: "page", path: "*", Component, loader: () => null },',
		"\t]);",
		"\tconst loaderData = { page };",
		"\tconst html = renderToString(<Stub hydrationData={{ loaderData }} />);",
		`\texpect(html).toContain("<h1>${Name}</h1>");`,
		'\texpect(html).toContain("Version 1, from 2026-01-01");',
		`\texpect(html).toContain("<p>${policy}</p>");`,
		"});",
		"",
		...metaLines(input),
	];
}

function testLines(input: PageInput): string[] {
	const { name, Name, key, reads, render } = input;
	const route = `${Name}Route`;
	if (reads !== undefined) {
		return [
			`test("the ${name} page's loader reads through the caller", async () => {`,
			"\tconst get = async ({ id }: { id: string }) => ({ state: { id }, seq: 1 });",
			`\tconst caller = { ${key}: { get } };`,
			"\tconst context = { get: () => caller };",
			'\tconst args = { context, params: { id: "one" } } as never;',
			`\tconst loaded = await ${route}.loader(args);`,
			'\texpect(loaded).toEqual({ state: { id: "one" }, seq: 1 });',
			"});",
			"",
			`test("the ${name} page renders the state its loader read", () => {`,
			`\tconst Component = ${route}.default;`,
			"\tconst Stub = createRoutesStub([",
			'\t\t{ id: "page", path: "*", Component, loader: () => null },',
			"\t]);",
			'\tconst loaderData = { page: { state: { id: "one" }, seq: 1 } };',
			"\tconst html = renderToString(<Stub hydrationData={{ loaderData }} />);",
			`\texpect(html).toContain("<h1>${Name}</h1>");`,
			'\texpect(html).toContain("seq <!-- -->1");',
			"});",
			"",
			`test("the ${name} page is a 404 for an entity never written", async () => {`,
			"\tconst get = async () => ({ state: null, seq: 0 });",
			`\tconst context = { get: () => ({ ${key}: { get } }) };`,
			'\tconst args = { context, params: { id: "none" } } as never;',
			`\tconst thrown = await ${route}.loader(args).catch((e: unknown) => e);`,
			"\texpect((thrown as Response).status).toBe(404);",
			"});",
			"",
			...metaLines(input),
		];
	}
	if (input.policy !== undefined) return policyTestLines(input);
	const heading = [
		`test("the ${name} page renders its heading", () => {`,
		`\tconst Component = ${route}.default;`,
		'\tconst Stub = createRoutesStub([{ path: "*", Component }]);',
		`\texpect(renderToString(<Stub />)).toContain("<h1>${Name}</h1>");`,
		"});",
	];
	if (render !== "client") return [...heading, "", ...metaLines(input)];
	return [
		...heading,
		"",
		`test("the ${name} page is rendered in the browser", async () => {`,
		`\texpect(${route}).not.toHaveProperty("loader");`,
		`\texpect(await ${route}.clientLoader()).toBeNull();`,
		`\tconst Fallback = ${route}.HydrateFallback;`,
		'\texpect(renderToString(<Fallback />)).toContain("loading");',
		'\tconst noindex = { name: "robots", content: "noindex" };',
		`\texpect(${route}.meta()).toContainEqual(noindex);`,
		"});",
	];
}

function write(input: PageInput): PageOutput {
	const { name, Name, path, reads, streams, flow, key, guarded, access } =
		input;
	const directory = clientDirectory(input.client.name);
	const render = input.render as string;
	const templates = readTemplates(templateDirectory("clients/ssr/page"));
	const module = `./pages/${Name}Page.tsx`;
	const files: Record<string, string> = {};
	if (reads !== undefined) {
		const values = { name, Name, key: key as string, Entity: reads, access };
		files[`${directory}/src/pages/${Name}Page.tsx`] = substitute(
			templates["server/reads/Page.tsx"] as string,
			values,
		);
		files[`${directory}/src/pages/${Name}Page.server.ts`] = substitute(
			templates["server/reads/Page.server.ts"] as string,
			values,
		);
	} else if (input.policy !== undefined) {
		const values = { name, Name, policy: input.policy };
		for (const file of ["Page.tsx", "Page.server.ts"]) {
			files[`${directory}/src/pages/${Name}${file}`] = substitute(
				templates[`server/policy/${file}`] as string,
				values,
			);
		}
		Object.assign(files, policyDocument(input.client.name));
	} else if (streams !== undefined) {
		const text = substitute(templates["client/streams/Page.tsx"] as string, {
			name,
			Name,
			key: key as string,
			flow: flow as string,
			paths: input.paths,
		});
		files[`${directory}/src/pages/${Name}Page.tsx`] = input.conversation
			? forAgentType(text, flow as string)
			: text;
		const chat = readTemplates(templateDirectory(SHARED_CHAT));
		files[`${directory}/src/chat.ts`] = chat["chat.ts"] as string;
		files[`${directory}/src/chat.test.ts`] = chat["chat.test.ts"] as string;
		files[`${directory}/src/ChatPanel.tsx`] = chat["ChatPanel.tsx"] as string;
		if (input.conversation) {
			for (const file of AGENT_TYPE_CHAT) {
				files[`${directory}/src/${file}`] = chat[file] as string;
			}
		}
	} else {
		files[`${directory}/src/pages/${Name}Page.tsx`] = substitute(
			templates[`${render}/Page.tsx`] as string,
			{ name, Name, access },
		);
	}
	const anchor = guarded ? "guarded-page-routes" : "page-routes";
	const named = by.element(`urls.${name}`);
	return {
		files,
		insertions: [
			{
				file: routesOf(input.client.name),
				anchor,
				lines: [`route(${urlCall(name, path)}, "${module}"),`],
				key: named,
			},
			{
				file: urlsOf(input.client.name),
				anchor: "page-urls",
				lines: urlLines(name, path),
				key: by.property(name, "urls"),
			},
			urlTest(input.client.name, name, path),
			...(render === "static"
				? [
						{
							file: configOf(input.client.name),
							anchor: "imports",
							lines: [`import { urls } from "${input.paths}";`],
							key: by.imported(["urls"], input.paths),
							usedBy: [{ anchor: "prerender", key: named }],
						},
						{
							file: configOf(input.client.name),
							anchor: "prerender",
							lines: [`${urlCall(name, path)},`],
							key: named,
						},
					]
				: []),
			input.declaration,
			{
				file: testsOf(input.client.name),
				anchor: "page-imports",
				lines: [`import * as ${Name}Route from "${module}";`],
				key: by.imported([`${Name}Route`], module),
			},
			{
				file: testsOf(input.client.name),
				anchor: "page-tests",
				lines: testLines(input),
			},
		],
	};
}

export const ssr: ClientKind = {
	form: "ssr",
	sets: (auth) => [
		SHARED_CLIENT,
		"clients/ssr/client",
		...(auth ? [SHARED_CLIENT_AUTH, "clients/ssr/client-auth" as const] : []),
	],
	server: {
		sets: () => [SHARED_PAGES, SHARED_PATHS, "clients/ssr/backend"],
		web: () => ["clients/ssr/web"],
		dependencies: {
			"@fastify/middie": "9.3.6",
			"@fastify/static": "10.1.12",
			react: "19.3.1",
			"react-dom": "19.3.1",
			"react-router": "8.5.3",
		},
		devDependencies: { vite: "8.3.7" },
		scripts: {
			dev: "NODE_ENV=development node --watch-path=src src/wiring/server/index.ts",
		},
		readsSecurity: true,
	},
	lines,
	bullet,
	variables: () => [SITE_ORIGIN],
	devServer: false,
	compose: (place) => clientVolume(place.name),
	page: { problem, write },
	seo: true,
};
