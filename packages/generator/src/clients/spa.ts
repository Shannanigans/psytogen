import { readTemplates, substitute, templateDirectory } from "../templates.js";
import { by } from "../write.js";
import {
	AGENT_TYPE_CHAT,
	type ClientKind,
	type ClientPlace,
	clientDirectory,
	clientVolume,
	devServerLines,
	forAgentType,
	type KindInsertion,
	type PageInput,
	type PageOutput,
	pagesLines,
	policyDocument,
	portVariable,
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

function bullet(name: string, place: ClientPlace): string[] {
	const directory = clientDirectory(place.name);
	return [
		`- The client \`${place.name}\`: \`${directory}/\` (\`@${name}/${place.name}\`), form \`spa\` at \`${place.base}\`;`,
		`  \`pnpm dev\` serves it on \`${portVariable(place.name)}\`; routes in \`src/app-routes.tsx\`.`,
		"  Detail: `pnpm psytogen project-client --help`.",
	];
}

function write(input: PageInput): PageOutput {
	const { name, Name, path, reads, streams, policy, flow, key, guarded } =
		input;
	const directory = clientDirectory(input.client.name);
	const routes = `${directory}/src/app-routes.tsx`;
	const tests = `${directory}/src/app-routes.test.tsx`;
	const templates = readTemplates(templateDirectory("clients/spa/page"));
	const text =
		streams !== undefined
			? substitute(templates["streams/Page.tsx"] as string, {
					name,
					Name,
					key: key as string,
					flow: flow as string,
					paths: input.paths,
				})
			: policy !== undefined
				? substitute(templates["policy/Page.tsx"] as string, { Name, policy })
				: reads === undefined
					? substitute(templates["Page.tsx"] as string, { name, Name })
					: substitute(templates["reads/Page.tsx"] as string, {
							name,
							Name,
							key: key as string,
							Entity: reads,
						});
	const files: Record<string, string> = {
		[`${directory}/src/pages/${Name}Page.tsx`]: input.conversation
			? forAgentType(text, flow as string)
			: text,
	};
	if (policy !== undefined) {
		Object.assign(files, policyDocument(input.client.name));
	}
	if (streams !== undefined) {
		const chat = readTemplates(templateDirectory(SHARED_CHAT));
		files[`${directory}/src/chat.ts`] = chat["chat.ts"] as string;
		files[`${directory}/src/chat.test.ts`] = chat["chat.test.ts"] as string;
		files[`${directory}/src/ChatPanel.tsx`] = chat["ChatPanel.tsx"] as string;
		if (input.conversation) {
			for (const file of AGENT_TYPE_CHAT) {
				files[`${directory}/src/${file}`] = chat[file] as string;
			}
		}
	}
	const pageImport = `import { ${Name}Page } from "./pages/${Name}Page.tsx";`;
	const routeAnchor = guarded ? "guarded-page-routes" : "page-routes";
	const imported = by.imported([`${Name}Page`], `./pages/${Name}Page.tsx`);
	const insertions: KindInsertion[] = [
		{
			file: routes,
			anchor: "page-imports",
			lines: [pageImport],
			key: imported,
		},
		{
			file: routes,
			anchor: routeAnchor,
			mark: `{/* psytogen:${routeAnchor} */}`,
			lines: [
				`<Route path={${urlCall(name, path)}} element={<${Name}Page />} />`,
			],
		},
		{
			file: urlsOf(input.client.name),
			anchor: "page-urls",
			lines: urlLines(name, path),
			key: by.property(name, "urls"),
		},
		urlTest(input.client.name, name, path),
		input.declaration,
	];
	if (guarded) {
		insertions.push(
			{
				file: tests,
				anchor: "page-imports",
				lines: [pageImport],
				key: imported,
			},
			{
				file: tests,
				anchor: "page-tests",
				lines: [
					`test("the ${name} page renders its heading", () => {`,
					"\tconst html = renderToString(",
					"\t\t<MemoryRouter>",
					`\t\t\t<${Name}Page />`,
					"\t\t</MemoryRouter>,",
					"\t);",
					`\texpect(html).toContain("<h1>${Name}</h1>");`,
					"});",
				],
			},
		);
	} else {
		insertions.push({
			file: tests,
			anchor: "page-tests",
			lines: [
				`test("the ${name} page renders at its path", () => {`,
				"\tconst html = renderToString(",
				`\t\t<MemoryRouter initialEntries={[${urlCall(name, path, "one")}]}>`,
				"\t\t\t<AppRoutes />",
				"\t\t</MemoryRouter>,",
				"\t);",
				`\texpect(html).toContain("<h1>${Name}</h1>");`,
				"});",
			],
		});
	}
	return { files, insertions };
}

export const spa: ClientKind = {
	form: "spa",
	sets: (auth) => [
		SHARED_CLIENT,
		"clients/spa/client",
		...(auth ? [SHARED_CLIENT_AUTH, "clients/spa/client-auth" as const] : []),
	],
	server: {
		sets: () => [SHARED_PAGES, SHARED_PATHS],
		web: () => ["clients/spa/web"],
		dependencies: { "@fastify/static": "10.1.12" },
		devDependencies: {},
		scripts: {},
	},
	lines: (auth, place) => [
		...registrationLines(place, "spa"),
		...pagesLines(auth, place),
		...(auth ? devServerLines(place) : []),
		...webProviderLines(place),
	],
	bullet,
	variables: (place) => [
		{
			name: portVariable(place.name),
			lines: [
				`# Development: the port the client ${place.name}'s Vite dev server keeps,`,
				`# ${place.port} unless set; it stops when the port is taken.`,
				`# ${portVariable(place.name)}=${place.port}`,
			],
		},
	],
	devServer: true,
	compose: (place) => {
		const variable = portVariable(place.name);
		const port = `\${${variable}:-${place.port}}`;
		return [
			...clientVolume(place.name),
			{ anchor: "client-environment", lines: [`${variable}: ${port}`] },
			{ anchor: "client-ports", lines: [`- "127.0.0.1:${port}:${port}"`] },
		];
	},
	page: { problem: urlKeyProblem, write },
	seo: false,
};
