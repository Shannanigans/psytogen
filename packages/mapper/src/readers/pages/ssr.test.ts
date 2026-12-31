import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { resolveImport } from "../../checker.js";
import { readTree, type Tree } from "../../tree.js";
import type { Access } from "../../vocabulary.js";
import { readClientPages } from "./index.js";
import type { PageReading } from "./rule.js";

const FIXTURE = fileURLToPath(
	new URL("../../../fixtures/pages/ssr/", import.meta.url),
);

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function reading(
	root: string,
	access: [string, Access][] = [],
): {
	reading: PageReading;
	unresolved: string[];
	outside: string[];
	routes: string[];
} {
	const unresolved: string[] = [];
	const outside: string[] = [];
	const routes: string[] = [];
	let tree: Tree | undefined;
	return {
		unresolved,
		outside,
		routes,
		reading: {
			accesses: {
				component: (_file, name) => new Map(access).get(name),
				module: (file) =>
					new Map(access).get(
						(file.split("/").at(-1) ?? "").replace(/\.[^.]*$/, ""),
					),
			},
			unread(source, node, form) {
				const line = source.text
					.slice(node.start, node.end)
					.split("\n")[0] as string;
				unresolved.push(form === undefined ? line : `${form}: ${line}`);
			},
			outside(file, text, form) {
				outside.push(`${file} ${form}: ${text}`);
			},
			route(file, path) {
				routes.push(`${file} ${path}`);
			},
			serves: () => false,
			resolve(from, specifier) {
				tree ??= readTree(root);
				return resolveImport(tree, from, specifier);
			},
		},
	};
}

const GUARD: [string, Access] = ["AuthRequiredRoute", "signed-in"];

const RESOURCE =
	"an ssr client's route is a page, its module exporting it as default; a file the site serves is a route of the server, app.route({ method, url, handler }) offering a service";

const FORM =
	"an ssr page's route is route(urls.<name>(…), \"<file>\"), its path returned by <name> in the back end's src/paths/<client>.ts";

const PRERENDER =
	"a page rendered at build is listed as prerender: [urls.<name>()], urls imported from the back end's src/paths/<client>.ts";

const HELPER = "backend/src/paths/client.ts";

function read(root: string, access: [string, Access][] = [GUARD]) {
	const r = reading(root, access);
	const pages = readClientPages(
		root,
		"backend/src",
		[{ name: "client", path: "client", form: "ssr" }],
		r.reading,
	);
	return {
		pages,
		unresolved: r.unresolved,
		outside: r.outside,
		routes: r.routes,
	};
}

function at(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-ssr-pages-"));
	made.push(dir);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return dir;
}

const PAGE = "export default function P() {\n\treturn null;\n}\n";

function urlsOf(paths: [string, string][]): string {
	return `export const urls = {\n${paths.map(([name, path]) => `\t${name}: () => ${JSON.stringify(path)},\n`).join("")}};\n`;
}

describe("the routes.ts rule", () => {
	test("route through the urls helper and layout, nested or not: each page at the path its call returns, whole, the call and the helper file named, in source order", () => {
		const { pages } = read(FIXTURE);
		expect(pages.map((p) => [p.path, p.resolved.expression])).toEqual([
			["/", "urls.home()"],
			["/cards/:slug", 'urls.card(":slug")'],
			["/about/", "urls.about()"],
			["/about/team", "urls.team()"],
			["/orders/:id", 'urls.order(":id")'],
			["/tools/x", "urls.x()"],
		]);
		for (const p of pages) {
			const name = p.resolved.expression.match(/^urls\.(\w+)/)?.[1];
			expect(p).toMatchObject({
				kind: "page",
				name,
				client: "client/src",
				reads: [],
				tools: [],
				resolved: { helper: HELPER },
			});
			expect(p.render).toBe("server");
		}
	});

	test("every entry in another form (a literal path, a call the helper does not resolve, a variable, a template, index, prefix, flatRoutes(), another call) is one line naming the form, never sighted; a module with no default export one line naming its form; a module that is no file unresolved", () => {
		const { pages, unresolved } = read(FIXTURE);
		expect(unresolved).toEqual([
			`${FORM}: r("/deck", "./pages/Deck.tsx")`,
			`${FORM}: r(urls.nowhere(), "./pages/Deck.tsx")`,
			`${FORM}: r(extra, "./pages/Extra.tsx")`,
			`${FORM}: r(\`/t/\${extra}\`, "./pages/T.tsx")`,
			`${FORM}: index("./pages/Tools.tsx")`,
			`${FORM}: ...prefix("/tools", [r(urls.x(), "./pages/X.tsx")])`,
			`${FORM}: ...flatRoutes()`,
			`${FORM}: something()`,
			`${RESOURCE}: r(urls.sitemap(), "./api/sitemap.ts")`,
			'r(urls.missing(), "./pages/Missing.tsx")',
		]);
		const paths = pages.map((p) => p.path);
		for (const gone of [
			"/deck",
			"/extra",
			"/tools",
			"/sitemap.xml",
			"/missing",
		]) {
			expect(paths).not.toContain(gone);
		}
	});

	test("access: a layout read as a guard guards every page under it, the nearest enclosing one wins; under none, anyone; under an entry whose module is no guard read (a layout of the project's own, a parent route), no access", () => {
		const access = (pages: { path: string; access?: string }[]) =>
			pages.map((p) => [p.path, p.access ?? "-"]);
		expect(access(read(FIXTURE).pages)).toEqual([
			["/", "anyone"],
			["/cards/:slug", "anyone"],
			["/about/", "anyone"],
			["/about/team", "-"],
			["/orders/:id", "signed-in"],
			["/tools/x", "-"],
		]);
		expect(
			access(read(FIXTURE, [GUARD, ["Plain", "role:admin"]]).pages).at(-1),
		).toEqual(["/tools/x", "role:admin"]);
		expect(
			access(read(FIXTURE, []).pages).every(
				([p, a]) =>
					a ===
					(["/", "/cards/:slug", "/about/"].includes(p as string)
						? "anyone"
						: "-"),
			),
		).toBe(true);
	});

	test("the helpers by the names they are imported under from @react-router/dev/routes; a route from another module is one line naming the form", () => {
		const dir = at({
			"client/src/routes.ts": [
				'import { layout as frame, route as page } from "@react-router/dev/routes";',
				'import { route } from "./elsewhere.ts";',
				'import { urls } from "../../backend/src/paths/client.ts";',
				"export default [",
				'	frame("./pages/A.tsx", [page(urls.b(), "./pages/B.tsx")]),',
				'	route(urls.c(), "./pages/C.tsx"),',
				"];",
				"",
			].join("\n"),
			[HELPER]: urlsOf([
				["b", "/b"],
				["c", "/c"],
			]),
			"client/src/pages/A.tsx": PAGE,
			"client/src/pages/B.tsx": PAGE,
			"client/src/pages/C.tsx": PAGE,
		});
		const { pages, unresolved } = read(dir);
		expect(pages.map((p) => p.path)).toEqual(["/b"]);
		expect(unresolved).toEqual([`${FORM}: route(urls.c(), "./pages/C.tsx")`]);
	});

	test("a default export not an array literal is one line naming the form and no page is read; no routes.ts reads none", () => {
		const dir = at({
			"client/src/routes.ts": [
				'import { route } from "@react-router/dev/routes";',
				'import { urls } from "../../backend/src/paths/client.ts";',
				'const routes = [route(urls.a(), "./pages/A.tsx")];',
				"export default routes;",
				"",
			].join("\n"),
			[HELPER]: urlsOf([["a", "/a"]]),
			"client/src/pages/A.tsx": PAGE,
		});
		const { pages, unresolved } = read(dir);
		expect(pages).toEqual([]);
		expect(unresolved).toEqual([`${FORM}: routes`]);
		expect(read(at({ "client/src/pages/A.tsx": PAGE })).pages).toEqual([]);
	});

	test("a route module exporting no default, a loader or not, inside a layout or not, is one line naming the form, never sighted", () => {
		const dir = at({
			"client/src/routes.ts": [
				'import { layout, route } from "@react-router/dev/routes";',
				'import { urls } from "../../backend/src/paths/client.ts";',
				"export default [",
				'	route(urls.robots(), "./seo/robots.ts"),',
				'	route(urls.nothing(), "./seo/nothing.ts"),',
				'	layout("./components/AuthRequiredRoute.tsx", [',
				'		route(urls.private(), "./seo/private.ts"),',
				"	]),",
				"];",
				"",
			].join("\n"),
			[HELPER]: urlsOf([
				["robots", "/robots.txt"],
				["nothing", "/nothing"],
				["private", "/private.xml"],
			]),
			"client/src/seo/robots.ts":
				"export function loader() {\n\treturn null;\n}\n",
			"client/src/seo/nothing.ts": "export const x = 1;\n",
			"client/src/seo/private.ts": "export const loader = () => null;\n",
			"client/src/components/AuthRequiredRoute.tsx": PAGE,
		});
		const { pages, unresolved } = read(dir);
		expect(pages).toEqual([]);
		expect(unresolved).toEqual([
			`${RESOURCE}: route(urls.robots(), "./seo/robots.ts")`,
			`${RESOURCE}: route(urls.nothing(), "./seo/nothing.ts")`,
			`${RESOURCE}: route(urls.private(), "./seo/private.ts")`,
		]);
	});

	test("a later route at a path an earlier one routes, inside a layout or not, is read as the first is, each given to the reading's routes", () => {
		const dir = at({
			"client/src/routes.ts": [
				'import { layout, route } from "@react-router/dev/routes";',
				'import { urls } from "../../backend/src/paths/client.ts";',
				"export default [",
				'	route(urls.about(), "./pages/A.tsx"),',
				'	layout("./components/AuthRequiredRoute.tsx", [',
				'		route(urls.again(), "./pages/B.tsx"),',
				"	]),",
				"];",
				"",
			].join("\n"),
			[HELPER]: urlsOf([
				["about", "/about"],
				["again", "/about"],
			]),
			"client/src/pages/A.tsx": PAGE,
			"client/src/pages/B.tsx": PAGE,
			"client/src/components/AuthRequiredRoute.tsx": PAGE,
		});
		const { pages, unresolved, routes } = read(dir);
		expect(pages.map((p) => p.resolved.expression)).toEqual([
			"urls.about()",
			"urls.again()",
		]);
		expect(routes).toEqual([
			"client/src/routes.ts /about",
			"client/src/routes.ts /about",
		]);
		expect(unresolved).toEqual([]);
	});
});

describe("the render", () => {
	const CLIENT_LOADER =
		"export async function clientLoader() {\n\treturn null;\n}\n";
	const LOADER = "export function loader() {\n\treturn null;\n}\n";
	const config = (body: string) =>
		`import { urls } from "../backend/src/paths/client.ts";\nexport default {\n${body}\n};\n`;

	function client(routes: [string, string][], text?: string): string {
		return at({
			"client/src/routes.ts": [
				'import { route } from "@react-router/dev/routes";',
				'import { urls } from "../../backend/src/paths/client.ts";',
				"export default [",
				...routes.map((_, i) => `\troute(urls.p${i}(), "./pages/P${i}.tsx"),`),
				"];",
				"",
			].join("\n"),
			[HELPER]: urlsOf(routes.map(([path], i) => [`p${i}`, path])),
			...Object.fromEntries(
				routes.map(([, module], i) => [
					`client/src/pages/P${i}.tsx`,
					`${module}${PAGE}`,
				]),
			),
			...(text === undefined ? {} : { "client/react-router.config.ts": text }),
		});
	}

	test("static when its helper call's path is in prerender; else client for a clientLoader with no loader; else server", () => {
		const { pages, unresolved } = read(
			client(
				[
					["/", ""],
					["/news", ""],
					["/a", CLIENT_LOADER],
					["/b", `${CLIENT_LOADER}${LOADER}`],
					["/f", LOADER],
				],
				config("\tssr: true,\n\tprerender: [urls.p0(), urls.p1()],"),
			),
		);
		expect(pages.map((p) => [p.path, p.render])).toEqual([
			["/", "static"],
			["/news", "static"],
			["/a", "client"],
			["/b", "server"],
			["/f", "server"],
		]);
		expect(unresolved).toEqual([]);
	});

	test("a config it cannot read (prerender true, a function, { paths }, a variable, an entry not through the helper, ssr not true, presets, a spread, a default export not an object literal) is one unresolved, its first node, no page carries a render and a hydrate is no render line; no config, no default export, no prerender or prerender: false is an empty list", () => {
		const routes: [string, string][] = [
			["/about", ""],
			["/a", CLIENT_LOADER],
			["/h", `${CLIENT_LOADER}clientLoader.hydrate = true;\n`],
		];
		const hydrate =
			"client/src/pages/P2.tsx render: the page /h's clientLoader sets hydrate";
		for (const [text, first] of [
			[config("\tprerender: true,"), "true"],
			[config("\tprerender: () => [urls.p0()],"), "() => [urls.p0()]"],
			[
				config("\tprerender: { paths: [urls.p0()] },"),
				"{ paths: [urls.p0()] }",
			],
			[config("\tprerender: PATHS,"), "PATHS"],
			[config('\tprerender: ["/about"],'), `${PRERENDER}: "/about"`],
			[config("\tprerender: [urls.p0(), HOME],"), `${PRERENDER}: HOME`],
			[config("\tprerender: [urls.gone()],"), `${PRERENDER}: urls.gone()`],
			[config("\tssr: false,\n\tprerender: [urls.p0()],"), "false"],
			[config("\tpresets: [],\n\tprerender: [urls.p0()],"), "[]"],
			[config("\t...base,\n\tprerender: [urls.p0()],"), "...base"],
			["const c = {};\nexport default c;\n", "c"],
		] as const) {
			const { pages, unresolved, outside } = read(client(routes, text));
			expect(unresolved, text).toEqual([first]);
			expect(outside, text).toEqual([]);
			expect(
				pages.map((p) => p.render),
				text,
			).toEqual([undefined, undefined, undefined]);
		}
		for (const text of [
			undefined,
			"export const x = 1;\n",
			config("\tssr: true,"),
			config("\tprerender: false,"),
		]) {
			const { pages, unresolved, outside } = read(client(routes, text));
			expect(unresolved, text).toEqual([]);
			expect(outside, text).toEqual([hydrate]);
			expect(
				pages.map((p) => p.render),
				text,
			).toEqual(["server", "client", undefined]);
		}
	});

	test("a prerender entry given an argument, the pattern or a path of a page with a parameter, is one line naming the form, and no page carries a render", () => {
		for (const id of ['":id"', '"o1"']) {
			const dir = at({
				"client/src/routes.ts": [
					'import { route } from "@react-router/dev/routes";',
					'import { urls } from "../../backend/src/paths/client.ts";',
					'export default [route(urls.order(":id"), "./pages/Order.tsx")];',
					"",
				].join("\n"),
				[HELPER]: `export const urls = {\n\torder: (id: string) => \`/orders/\${id}\`,\n};\n`,
				"client/src/pages/Order.tsx": PAGE,
				"client/react-router.config.ts": config(
					`\tprerender: [urls.order(${id})],`,
				),
			});
			const { pages, unresolved } = read(dir);
			expect(unresolved, id).toEqual([`${PRERENDER}: urls.order(${id})`]);
			expect(pages.map((p) => [p.path, p.render])).toEqual([
				["/orders/:id", undefined],
			]);
		}
	});

	test("a module assigning its clientLoader's hydrate, any value, prerendered or not: one render line at it naming the page, and that page alone carries no render", () => {
		const { pages, unresolved, outside } = read(
			client(
				[
					["/a", `${CLIENT_LOADER}${LOADER}clientLoader.hydrate = true;\n`],
					["/b", `${CLIENT_LOADER}clientLoader.hydrate = false;\n`],
					[
						"/c",
						`const load = async () => null;\nload.hydrate = true;\nexport { load as clientLoader };\n${LOADER}`,
					],
					["/d", `${CLIENT_LOADER}clientLoader.hydrate ||= HYDRATE;\n`],
					["/e", CLIENT_LOADER],
					["/f", `const load = 1;\nload.hydrate = true;\n${LOADER}`],
				],
				config("\tprerender: [urls.p1()],"),
			),
		);
		expect(outside).toEqual(
			["/a", "/b", "/c", "/d"].map(
				(path, i) =>
					`client/src/pages/P${i}.tsx render: the page ${path}'s clientLoader sets hydrate`,
			),
		);
		expect(unresolved).toEqual([]);
		expect(pages.map((p) => [p.path, p.render])).toEqual([
			["/a", undefined],
			["/b", undefined],
			["/c", undefined],
			["/d", undefined],
			["/e", "client"],
			["/f", "server"],
		]);
	});

	test("urls imported by the routes and the prerender list from a file other than the client's paths file: every page read through it, and one line naming the paths file, at the routes' import", () => {
		const dir = at({
			"client/src/routes.ts": [
				'import { route } from "@react-router/dev/routes";',
				'import { urls } from "./urls.ts";',
				"export default [",
				'\troute(urls.a(), "./pages/A.tsx"),',
				'\troute(urls.b(), "./pages/B.tsx"),',
				"];",
				"",
			].join("\n"),
			"client/src/urls.ts": urlsOf([
				["a", "/a"],
				["b", "/b"],
			]),
			"client/src/pages/A.tsx": PAGE,
			"client/src/pages/B.tsx": PAGE,
			"client/react-router.config.ts": config(
				"\tprerender: [urls.a()],",
			).replace("../backend/src/paths/client.ts", "./src/urls.ts"),
		});
		const { pages, unresolved } = read(dir);
		expect(pages.map((p) => [p.path, p.render, p.resolved.helper])).toEqual([
			["/a", "static", "client/src/urls.ts"],
			["/b", "server", "client/src/urls.ts"],
		]);
		expect(unresolved).toEqual([
			`the paths of a client's pages are the urls of ${HELPER}, which its routes import from the back end's package: import { urls } from "./urls.ts";`,
		]);
	});
});
