import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { routeKey, urlPaths } from "@psytogen/mapper";
import { MODULES } from "./add-module.js";
import { readBackendPackage } from "./backend-package.js";
import {
	baseUnread,
	type ClientPlace,
	clientDirectory,
	type KindInsertion,
	PAGES,
	pageDeclaration,
	pageIdentifier,
	pathsSpecifier,
	placeValues,
	servedClients,
	under,
	urlLines,
	urlsOf,
	urlTest,
} from "./clients/index.js";
import {
	fitted,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import { by, type KeyReader, linesOf, type Served } from "./write.js";

type Placed = {
	readonly name: string;
	readonly component: string;
	readonly path: string;
};

type TermsPage = Placed & {
	readonly own: string;
	readonly shows: string;
};

const PAGES_WRITTEN: readonly TermsPage[] = [
	{
		name: "accept",
		component: "AcceptPage",
		path: "accept",
		own: "src/terms.ts",
		shows: "where whoever owes terms is asked for them",
	},
	{
		name: "myData",
		component: "MyDataPage",
		path: "my-data",
		own: "src/MyData.tsx",
		shows: "where a person has their data and their answers",
	},
];

export type TermsParts = {
	files: Record<string, string>;
	insertions: KindInsertion[];
	byHand: string[];
};

const GATE = `${MODULES}/Acceptance/gate.ts`;

export const asksTerms = (root: string): boolean =>
	existsSync(join(root, ...GATE.split("/")));

const policyPages = (client: string): string =>
	`${clientDirectory(client)}/src/policy-pages.ts`;

export function policyPageLines(
	client: string,
	paths: string,
	policy: string,
	page: string,
): KindInsertion[] {
	const file = policyPages(client);
	const entry: Served = {
		anchor: "policy-pages",
		key: by.property(policy, "policyPages"),
	};
	const key = /^[A-Za-z_]\w*$/.test(policy) ? policy : JSON.stringify(policy);
	return [
		{
			file,
			anchor: "policy-page-imports",
			lines: [`import { urls } from "${paths}";`],
			key: by.imported(["urls"], paths),
			usedBy: [entry],
		},
		{ file, ...entry, lines: [`${key}: urls.${page}(),`] },
	];
}

const SHOWS = /name: "([A-Za-z0-9_-]+)", version \}/;

function shownPolicies(
	root: string,
	reader: KeyReader,
	client: string,
): { policy: string; page: string }[] {
	const directory = `${clientDirectory(client)}/src/pages`;
	const paths = linesOf(reader.text(urlsOf(client)) ?? "");
	const placed = (page: string) =>
		paths.findIndex((line) => line.trim().startsWith(`${page}: (`));
	const at = join(root, ...directory.split("/"));
	if (!existsSync(at)) return [];
	return readdirSync(at)
		.sort()
		.flatMap((file) => {
			const name = /^(.+)Page(?:\.server\.ts|\.tsx)$/.exec(file)?.[1];
			const policy = SHOWS.exec(reader.text(`${directory}/${file}`) ?? "")?.[1];
			if (name === undefined || policy === undefined) return [];
			return [
				{ policy, page: `${name.slice(0, 1).toLowerCase()}${name.slice(1)}` },
			];
		})
		.sort((a, b) => placed(a.page) - placed(b.page));
}

function pageLines(
	form: "spa" | "ssr",
	place: ClientPlace,
	page: TermsPage,
	before: Placed,
): KindInsertion[] {
	const { name, component } = page;
	const routes = `${clientDirectory(place.name)}/src/${form === "spa" ? "app-routes.tsx" : "routes.ts"}`;
	const from = `./pages/${component}.tsx`;
	const routeOf = (each: Placed) =>
		form === "spa"
			? `<Route path={urls.${each.name}()} element={<${each.component} />} />`
			: `route(urls.${each.name}(), "./pages/${each.component}.tsx"),`;
	const path = under(place.base, page.path);
	const beside = under(place.base, before.path);
	const { file, anchor, lines, key } = pageDeclaration(
		place.name,
		name,
		undefined,
		[],
		undefined,
	);
	return [
		...(form === "spa"
			? [
					{
						file: routes,
						anchor: "page-imports",
						lines: [`import { ${component} } from "${from}";`],
						key: by.imported([component], from),
					},
					{
						file: routes,
						anchor: "guarded-page-routes",
						mark: "{/* psytogen:guarded-page-routes */}",
						lines: [routeOf(page)],
						follows: routeOf(before),
					},
				]
			: [
					{
						file: routes,
						anchor: "guarded-page-routes",
						lines: [routeOf(page)],
						key: by.element(`urls.${name}`),
						follows: routeOf(before),
					},
				]),
		{
			file: urlsOf(place.name),
			anchor: "page-urls",
			lines: urlLines(name, path),
			key: by.property(name, "urls"),
			follows: urlLines(before.name, beside)[0],
		},
		{
			...urlTest(place.name, name, path),
			follows: urlTest(place.name, before.name, beside).lines[0],
		},
		{
			file,
			anchor,
			lines,
			key,
			follows: `export const ${pageIdentifier(place.name, before.name)} = definePage({`,
		},
	];
}

function homeLink(
	reader: KeyReader,
	client: string,
	paths: string,
): Pick<TermsParts, "insertions" | "byHand"> {
	const file = `${clientDirectory(client)}/src/pages/HomePage.tsx`;
	const text = reader.text(file);
	const link = "<a href={urls.myData()}>My data</a>";
	const mark = "{/* psytogen:home-links */}";
	const written = reader.text(urlsOf(client)) !== undefined;
	const held = linesOf(text ?? "").map((line) => line.trim());
	if (written && held.some((line) => line.includes("urls.myData()"))) {
		return { insertions: [], byHand: [] };
	}
	if (
		written &&
		![mark, "// psytogen:home-imports"].every((each) => held.includes(each))
	) {
		return {
			insertions: [],
			byHand: [
				`link to the page myData from a page of the client ${client}, ${file} holding no anchor for it: ${link}, with import { urls } from "${paths}";`,
			],
		};
	}
	return {
		insertions: [
			{
				file,
				anchor: "home-imports",
				lines: [`import { urls } from "${paths}";`],
				key: by.imported(["urls"], paths),
			},
			{ file, anchor: "home-links", mark, lines: [link] },
		],
		byHand: [],
	};
}

export function termsParts(
	root: string,
	reader: KeyReader,
	form: "spa" | "ssr",
	place: ClientPlace,
	project: string,
): TermsParts {
	const directory = clientDirectory(place.name);
	const values = { name: project, ...placeValues(place) };
	const files: Record<string, string> = {};
	for (const set of [
		"clients/shared/client-terms",
		`clients/${form}/client-terms`,
	] as const) {
		for (const [path, text] of Object.entries(
			readTemplates(templateDirectory(set)),
		)) {
			files[`${directory}/${path}`] = fitted(substitute(text, values), project);
		}
	}
	const paths = pathsSpecifier(`@${project}/backend`, place.name);
	const guard = `${directory}/src/components/AuthRequiredRoute.tsx`;
	const guarded = form === "spa" ? "useTermsAsked" : "termsAsked";
	const guards: Served = {
		anchor: "guards",
		key: form === "spa" ? by.called(guarded) : by.element(guarded),
	};
	const links: Served = { anchor: "links", key: by.element("termsLink") };
	const calls = `${directory}/src/trpc.ts`;
	const signIns = `${directory}/src/auth.ts`;
	const home = { name: "home", component: "HomePage", path: "" };
	const link = homeLink(reader, place.name, paths);
	return {
		files,
		byHand: link.byHand,
		insertions: [
			...PAGES_WRITTEN.flatMap((page, i) =>
				pageLines(form, place, page, PAGES_WRITTEN[i - 1] ?? home),
			),
			...(form === "spa"
				? []
				: [
						{
							file: `${directory}/src/routes.test.tsx`,
							anchor: "callers",
							lines: [
								"acceptance: { owed: async () => ({ owed: [], stopped: false }) },",
							],
						},
					]),
			...link.insertions,
			{
				file: calls,
				anchor: "link-imports",
				lines: ['import { termsLink } from "./terms.ts";'],
				key: by.imported(["termsLink"], "./terms.ts"),
				usedBy: [links],
			},
			{ file: calls, ...links, lines: ["termsLink,"] },
			{
				file: signIns,
				anchor: "auth-client-imports",
				lines: ['import { askAnew } from "./terms.ts";'],
				key: by.imported(["askAnew"], "./terms.ts"),
			},
			{
				file: signIns,
				anchor: "auth-client",
				lines: ["onSuccess: askAnew,"],
				key: by.property("onSuccess"),
			},
			{
				file: guard,
				anchor: "guard-imports",
				lines: [`import { ${guarded} } from "../terms-guard.ts";`],
				key: by.imported([guarded], "../terms-guard.ts"),
				usedBy: [guards],
			},
			{
				file: guard,
				...guards,
				lines: [form === "spa" ? `${guarded}(data !== null);` : `${guarded},`],
			},
			...shownPolicies(root, reader, place.name).flatMap(({ policy, page }) =>
				policyPageLines(place.name, paths, policy, page),
			),
		],
	};
}

export function termsOfClients(
	root: string,
	command: string,
	reader: KeyReader,
): TermsParts {
	const files: Record<string, string> = {};
	const insertions: KindInsertion[] = [];
	const byHand: string[] = [];
	const backend = readBackendPackage(root);
	if (typeof backend === "string" || typeof backend.name !== "string") {
		return { files, insertions, byHand };
	}
	const project = backend.name.slice(1, backend.name.indexOf("/"));
	for (const { name, kind, base } of servedClients(root, command)) {
		if (base === undefined) throw new Error(baseUnread(name));
		const urls = urlsOf(name);
		for (const page of PAGES_WRITTEN) {
			const path = under(base, page.path);
			const taken =
				reader.has(urls, "page-urls", by.property(page.name, "urls")) ||
				reader.declaration(PAGES, pageIdentifier(name, page.name)) !==
					undefined ||
				urlPaths(root, urls, "urls").some(
					(p) => routeKey(p) === routeKey(path),
				);
			if (
				taken &&
				reader.text(`${clientDirectory(name)}/${page.own}`) === undefined
			) {
				throw new Error(
					`${command} is refused, nothing written: the client ${name} has a page named ${page.name} or at ${path}, ${page.shows} (${clientDirectory(name)}/src/pages/${page.component}.tsx)`,
				);
			}
		}
		const parts = termsParts(
			root,
			reader,
			kind.form,
			{ name, base, port: 0 },
			project,
		);
		Object.assign(files, parts.files);
		insertions.push(...parts.insertions);
		byHand.push(...parts.byHand);
	}
	return { files, insertions, byHand };
}
