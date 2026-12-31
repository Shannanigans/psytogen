import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import { addAgentType } from "./add-agent-type.js";
import { addClient } from "./add-client.js";
import { addEntity } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import {
	type AddPageOptions,
	addPage,
	PAGE_NAME_MAX,
	pageNameProblem,
	pageOptionsProblem,
} from "./add-page.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import { markOf } from "./write.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURES = new URL("../fixtures/add-page/", import.meta.url);

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(
	auth = true,
	{ flow = true, client = true }: { flow?: boolean; client?: boolean } = {},
): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-page-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		auth,
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	if (flow)
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
		});
	if (client) addClient(dir, { client: "web", form: "spa", base: "/" });
	return dir;
}

function twoClients(): string {
	const dir = project(true);
	addClient(dir, { client: "admin", form: "spa", base: "/admin" });
	return dir;
}

const ORDER: AddPageOptions = {
	name: "order",
	path: "/orders/:id",
	reads: "Order",
};
const ABOUT: AddPageOptions = {
	name: "about",
	path: "/about",
	access: "anyone",
};

const ROUTES = "clients/web/src/app-routes.tsx";
const URLS = "backend/src/paths/web.ts";
const URL_TESTS = "backend/src/paths/web.test.ts";
const PAGES = "backend/src/providers/pages/pages.ts";
const TESTS = "clients/web/src/app-routes.test.tsx";

const declaration = (
	name: string,
	reads: string,
	tools: string[] = ["\ttools: [],"],
) => [
	`export const web${name.slice(0, 1).toUpperCase()}${name.slice(1)}Page = definePage({`,
	`\tname: "${name}",`,
	'\tclient: "web",',
	`\treads: [${reads}],`,
	...tools,
	"});",
];

const routeTest = (name: string, Name: string, url: string) => [
	`test("the ${name} page renders at its path", () => {`,
	"\tconst html = renderToString(",
	`\t\t<MemoryRouter initialEntries={[${url}]}>`,
	"\t\t\t<AppRoutes />",
	"\t\t</MemoryRouter>,",
	"\t);",
	`\texpect(html).toContain("<h1>${Name}</h1>");`,
	"});",
];

const ORDER_IMPORT = 'import { OrderPage } from "./pages/OrderPage.tsx";';
const ABOUT_IMPORT = 'import { AboutPage } from "./pages/AboutPage.tsx";';
const ORDER_URL = `order: (id: string) => \`/orders/\${id}\`,`;
const ORDER_URL_TEST = 'expect(urls.order(":id")).toBe("/orders/:id");';
const ORDER_ROUTE =
	'<Route path={urls.order(":id")} element={<OrderPage />} />';

const ABOUT_INSERTIONS = [
	{ file: ROUTES, anchor: "page-imports", lines: [ABOUT_IMPORT] },
	{
		file: ROUTES,
		anchor: "page-routes",
		mark: "{/* psytogen:page-routes */}",
		lines: ["<Route path={urls.about()} element={<AboutPage />} />"],
	},
	{ file: URLS, anchor: "page-urls", lines: ['about: () => "/about",'] },
	{
		file: URL_TESTS,
		anchor: "page-urls",
		lines: ['expect(urls.about()).toBe("/about");'],
	},
	{
		file: PAGES,
		anchor: "pages",
		lines: declaration("about", ""),
	},
	{
		file: TESTS,
		anchor: "page-tests",
		lines: routeTest("about", "About", "urls.about()"),
	},
];

const STEPS = {
	auth: [
		{
			options: ORDER,
			insertions: [
				{ file: ROUTES, anchor: "page-imports", lines: [ORDER_IMPORT] },
				{
					file: ROUTES,
					anchor: "guarded-page-routes",
					mark: "{/* psytogen:guarded-page-routes */}",
					lines: [ORDER_ROUTE],
				},
				{ file: URLS, anchor: "page-urls", lines: [ORDER_URL] },
				{ file: URL_TESTS, anchor: "page-urls", lines: [ORDER_URL_TEST] },
				{
					file: PAGES,
					anchor: "pages",
					lines: declaration("order", '"Order"'),
				},
				{ file: TESTS, anchor: "page-imports", lines: [ORDER_IMPORT] },
				{
					file: TESTS,
					anchor: "page-tests",
					lines: [
						'test("the order page renders its heading", () => {',
						"\tconst html = renderToString(",
						"\t\t<MemoryRouter>",
						"\t\t\t<OrderPage />",
						"\t\t</MemoryRouter>,",
						"\t);",
						'\texpect(html).toContain("<h1>Order</h1>");',
						"});",
					],
				},
			],
		},
		{ options: ABOUT, insertions: ABOUT_INSERTIONS },
	],
	"no-auth": [
		{
			options: ORDER,
			insertions: [
				{ file: ROUTES, anchor: "page-imports", lines: [ORDER_IMPORT] },
				{
					file: ROUTES,
					anchor: "page-routes",
					mark: "{/* psytogen:page-routes */}",
					lines: [ORDER_ROUTE],
				},
				{ file: URLS, anchor: "page-urls", lines: [ORDER_URL] },
				{ file: URL_TESTS, anchor: "page-urls", lines: [ORDER_URL_TEST] },
				{
					file: PAGES,
					anchor: "pages",
					lines: declaration("order", '"Order"'),
				},
				{
					file: TESTS,
					anchor: "page-tests",
					lines: routeTest("order", "Order", 'urls.order("one")'),
				},
			],
		},
		{ options: ABOUT, insertions: ABOUT_INSERTIONS },
	],
} as const;

const pageFile = (name: string) =>
	`clients/web/src/pages/${name.slice(0, 1).toUpperCase()}${name.slice(1)}Page.tsx`;

for (const [fixture, auth] of [
	["auth", true],
	["no-auth", false],
] as const) {
	describe(`addPage ${auth ? "with" : "without"} auth: order reading Order, then about`, () => {
		test("each page writes its file and makes exactly its insertions, in order: seven for a guarded page, six for an open one", () => {
			const dir = project(auth);
			for (const step of STEPS[fixture]) {
				const result = addPage(dir, step.options);
				expect(result, step.options.name).toEqual({
					written: [pageFile(step.options.name)],
					skipped: [],
					insertions: step.insertions.map((i) => ({
						...i,
						outcome: "inserted",
					})),
				});
			}
			expect(STEPS[fixture][0].insertions).toHaveLength(auth ? 7 : 6);
		});

		test(`the files they leave are byte-equal to fixtures/add-page/${fixture}/`, () => {
			const dir = project(auth);
			for (const step of STEPS[fixture]) addPage(dir, step.options);
			const expected = fixtureTree(
				new URL(`${fixture}/`, FIXTURES).pathname,
				dir,
			);
			for (const [path, text] of Object.entries(expected)) {
				expect(read(dir, path), path).toBe(text);
			}
		});

		test("a repeat writes nothing, changes no byte, and declares each page once", () => {
			const dir = project(auth);
			for (const step of STEPS[fixture]) addPage(dir, step.options);
			const before = tree(dir);
			for (const step of STEPS[fixture]) {
				expect(addPage(dir, step.options), step.options.name).toEqual({
					written: [],
					skipped: [pageFile(step.options.name)],
					insertions: step.insertions.map((i) => ({
						...i,
						outcome: "present",
					})),
				});
			}
			expect(tree(dir)).toEqual(before);
			const pages = read(dir, PAGES);
			expect(pages.split("export const webOrderPage = ")).toHaveLength(2);
			expect(pages.split("export const webAboutPage = ")).toHaveLength(2);
		});
	});
}

describe("addPage on the pages the client is written with", () => {
	test("home at / and signIn at /sign-in, anyone, are declared as add page writes them: nothing written", () => {
		const dir = project(true);
		const before = tree(dir);
		const home = addPage(dir, { name: "home", path: "/" });
		expect(home.written).toEqual([]);
		expect(home.skipped).toEqual(["clients/web/src/pages/HomePage.tsx"]);
		expect(new Set(home.insertions.map((i) => i.outcome))).toEqual(
			new Set(["present"]),
		);
		const signIn = addPage(dir, {
			name: "signIn",
			path: "/sign-in",
			access: "anyone",
		});
		expect(signIn.written).toEqual([]);
		expect(signIn.skipped).toEqual(["clients/web/src/pages/SignInPage.tsx"]);
		expect(tree(dir)).toEqual(before);
	});

	test("without auth, home at / is declared as written", () => {
		const dir = project(false);
		const before = tree(dir);
		expect(addPage(dir, { name: "home", path: "/" }).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});
});

describe("addPage on a client with no page anchors", () => {
	test("refused, naming every absent marker in its file's form, nothing written", () => {
		const dir = project(true);
		for (const path of [ROUTES, URLS, URL_TESTS, PAGES, TESTS]) {
			const text = read(dir, path)
				.split("\n")
				.filter((line) => !/psytogen:(page-|pages|guarded-page-)/.test(line))
				.join("\n");
			writeFileSync(join(dir, ...path.split("/")), text);
		}
		const before = tree(dir);
		const problems = [
			...new Set(
				STEPS.auth[0].insertions.map(
					(i) => `${i.file} holds no single ${markOf(i)}`,
				),
			),
		];
		expect(() => addPage(dir, ORDER)).toThrow(
			`add page is refused, nothing written: ${problems.join("; ")}`,
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("the page name", () => {
	test(`at most ${PAGE_NAME_MAX} characters where no formatter runs, a lower-case letter then letters and digits`, () => {
		expect(PAGE_NAME_MAX).toBe(12);
		expect(pageNameProblem("order")).toBeUndefined();
		expect(pageNameProblem("a23456789012")).toBeUndefined();
		expect(pageNameProblem("a234567890123")).toBe(
			'the page name "a234567890123" is longer than 12 characters: its route line under the guard would pass the project\'s 80 columns, which its lint refuses; run pnpm install first and the name is taken',
		);
		expect(pageNameProblem("Order")).toBe(
			'the page name "Order" must start with a lower-case letter and hold only letters and digits',
		);
	});

	test("formatted: a page of 23 characters is taken and written, the pattern still refused, and --streams takes a module of 25 and a flow of 30", () => {
		expect(
			pageNameProblem("aVeryLongPageNameIndeed", { formatted: true }),
		).toBeUndefined();
		expect(pageNameProblem("Order", { formatted: true })).toContain(
			"must start with a lower-case letter",
		);
		const streams = `AVeryLongModuleNameIndeed.f${"x".repeat(29)}`;
		const given = { name: "chat", path: "/chat/:id", streams };
		expect(pageOptionsProblem(given)).toContain(
			"; run pnpm install first and the name is taken",
		);
		expect(pageOptionsProblem({ ...given, formatted: true })).toBeUndefined();
		const dir = project(true);
		const result = addPage(dir, {
			name: "aVeryLongPageNameIndeed",
			path: "/long",
			formatted: true,
		});
		expect(result.written).toContain(
			"clients/web/src/pages/AVeryLongPageNameIndeedPage.tsx",
		);
	});

	test("a twelve-character page reading an entity writes its guarded route line at 80 columns, its url broken after => and its path's expectation after toBe( when wider", () => {
		const dir = project(true);
		const result = addPage(dir, {
			name: "a23456789012",
			path: "/a-very-long-path-segment-indeed/that-goes-on/:id",
			reads: "Order",
		});
		const route = result.insertions.find(
			(i) => i.anchor === "guarded-page-routes",
		);
		const line = `\t\t\t\t${route?.lines[0]}`;
		expect(line.replaceAll("\t", "  ")).toHaveLength(80);
		expect(
			result.insertions.find((i) => i.anchor === "page-urls")?.lines,
		).toEqual([
			"a23456789012: (id: string) =>",
			`\t\`/a-very-long-path-segment-indeed/that-goes-on/\${id}\`,`,
		]);
		expect(
			result.insertions.find(
				(i) => i.file === URL_TESTS && i.anchor === "page-urls",
			)?.lines,
		).toEqual([
			'expect(urls.a23456789012(":id")).toBe(',
			'\t"/a-very-long-path-segment-indeed/that-goes-on/:id",',
			");",
		]);
	});
});

describe("the refusals, each before anything is written", () => {
	const options = (over: Partial<AddPageOptions>): AddPageOptions => ({
		...ORDER,
		...over,
	});
	const optionCases: [string, AddPageOptions, string][] = [
		[
			"a name not starting lower-case",
			options({ name: "Order" }),
			'the page name "Order" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a name of 13",
			options({ name: "a234567890123" }),
			'the page name "a234567890123" is longer than 12 characters',
		],
		[
			"a path not /-led",
			options({ path: "orders/:id" }),
			'--path must be "/" or "/"-led segments of letters, digits, ".", "_", "~" and "-", or ":id", got "orders/:id"',
		],
		[
			"a path holding a quote",
			options({ path: '/or"ders/:id' }),
			'--path must be "/" or "/"-led segments',
		],
		[
			"a path holding whitespace",
			options({ path: "/or ders/:id" }),
			'--path must be "/" or "/"-led segments',
		],
		[
			"a path holding $",
			options({ path: "/or$ders/:id" }),
			'--path must be "/" or "/"-led segments',
		],
		[
			"a path ending in /",
			options({ path: "/orders/" }),
			'--path must be "/" or "/"-led segments',
		],
		[
			"--reads with no :id",
			options({ path: "/orders" }),
			'--reads needs the path to hold :id once, the entity\'s id, got "/orders"',
		],
		[
			"--reads with :id twice",
			options({ path: "/orders/:id/:id" }),
			'--reads needs the path to hold :id once, the entity\'s id, got "/orders/:id/:id"',
		],
		[
			":id without --reads",
			{ name: "order", path: "/orders/:id" },
			'--path holds :id, which only a page with --reads or --streams takes, got "/orders/:id"',
		],
		[
			"--reads not an entity's name",
			options({ reads: "order" }),
			'--reads must name an entity: an upper-case letter, then letters and digits, got "order"',
		],
		[
			"--access role:",
			options({ access: "role:admin" }),
			"--access role:admin is refused: the client has no role guard (AuthRequiredRoute grants signed-in), so a page takes anyone or signed-in",
		],
		[
			"--access neither",
			options({ access: "everyone" }),
			'--access must be anyone or signed-in, got "everyone"',
		],
		[
			"--tools naming a bad name",
			options({ tools: ["get", "Refund"] }),
			'--tools must name a tool: a lower-case letter, then letters, digits and _, got "Refund"',
		],
		[
			"--tools naming a name holding a quote",
			options({ tools: ['look"up'] }),
			'--tools must name a tool: a lower-case letter, then letters, digits and _, got "look"up"',
		],
		[
			"--tools describe",
			options({ tools: ["get", "describe"] }),
			"--tools describe is refused: describe is offered to every flow; name the page's own tools",
		],
		[
			"--tools naming a tool twice",
			options({ tools: ["get", "refund", "get"] }),
			"--tools names get twice",
		],
	];
	for (const [name, given, says] of optionCases) {
		test(name, () => {
			expect(pageOptionsProblem(given)).toContain(says);
			const dir = project(true);
			const before = tree(dir);
			expect(() => addPage(dir, given)).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("--reads given twice", () => {
		expect(pageOptionsProblem(ORDER, 2)).toBe(
			"--reads is given once: a page reads one entity, at its path's :id",
		);
	});

	const fileCases: [string, () => string, AddPageOptions, string][] = [
		[
			"no backend/psytogen.ts",
			() => {
				const dir = project(true);
				rmSync(join(dir, "backend", "psytogen.ts"));
				return dir;
			},
			ORDER,
			"add page needs backend/psytogen.ts under the root, as psytogen new writes it",
		],
		[
			"no client and no flow",
			() => project(true, { client: false, flow: false }),
			ORDER,
			"add page needs backend/src/providers/pages/pages.ts under the root (add the client with psytogen add client)",
		],
		[
			"no client, the pages' module written by add agent-type",
			() => {
				const dir = project(true, { client: false });
				addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
				addAgentType(dir, {
					module: "Order",
					name: "assist",
					flow: "link:/f",
					runtime: "link:/r",
					model: "link:/model",
				});
				return dir;
			},
			ORDER,
			"add page needs a client: backend/psytogen.ts declares none (add one with psytogen add client <name> --kind <form> --base </p>)",
		],
		[
			"--access signed-in without auth",
			() => project(false),
			{ ...ORDER, access: "signed-in" },
			"--access signed-in needs auth: this project was written with --no-auth (no backend/src/modules/Auth/hooks.ts), so only anyone is allowed",
		],
		[
			"--reads naming no declared entity",
			() => project(true),
			{ ...ORDER, reads: "Nope" },
			"--reads Nope names no entity declared in backend/src/modules/*/entities.ts",
		],
		[
			"--reads on a module with no flow",
			() => project(true, { flow: false }),
			ORDER,
			"--reads Order: backend/src/modules/Order/router.ts has no get and follow, which the page queries (add a flow to the module first: psytogen add flow Order.<name>)",
		],
		[
			"--reads with --access anyone with auth",
			() => project(true),
			{ ...ORDER, access: "anyone" },
			"--reads with --access anyone is refused: with auth the entity's get needs a session, so a page reading an entity is signed-in",
		],
		[
			"a page declared under another name",
			() => {
				const dir = project(true);
				addPage(dir, ORDER);
				const path = join(
					dir,
					"backend",
					"src",
					"providers",
					"pages",
					"pages.ts",
				);
				writeFileSync(
					path,
					read(dir, PAGES).replace('name: "order",', 'name: "orders",'),
				);
				return dir;
			},
			ORDER,
			'the page name "order" is refused: backend/src/providers/pages/pages.ts declares webOrderPage with the name "orders", not "order"',
		],
		[
			"a path declared for another page",
			() => project(true),
			{ name: "login", path: "/sign-in", access: "anyone" },
			'the path "/sign-in" is refused: backend/src/paths/web.ts holds it for another page',
		],
		[
			"a path another page's url returns in a template literal written by hand",
			() => {
				const dir = project(true);
				const path = join(dir, "backend", "src", "paths", "web.ts");
				const text = read(dir, URLS);
				expect(text).toContain('() => "/sign-in",');
				writeFileSync(
					path,
					text.replace('() => "/sign-in",', "() => `/sign-in`,"),
				);
				return dir;
			},
			{ name: "login", path: "/sign-in", access: "anyone" },
			'the path "/sign-in" is refused: backend/src/paths/web.ts holds it for another page',
		],
		[
			"a url key taken without a declaration",
			() => {
				const dir = project(true);
				const path = join(dir, "backend", "src", "paths", "web.ts");
				writeFileSync(
					path,
					read(dir, URLS).replace(
						"\t// psytogen:page-urls",
						'\torder: () => "/order",\n\t// psytogen:page-urls',
					),
				);
				return dir;
			},
			ORDER,
			'the page name "order" is refused: its key "order" is already in backend/src/paths/web.ts without a declaration in backend/src/providers/pages/pages.ts',
		],
		[
			"two clients and no --client",
			twoClients,
			ABOUT,
			"add page needs --client <name>: backend/psytogen.ts declares web, admin",
		],
		[
			"a --client the project does not declare",
			twoClients,
			{ ...ABOUT, client: "ops" },
			"--client ops names no client backend/psytogen.ts declares; it declares web, admin",
		],
		[
			"a path off its client's base",
			twoClients,
			{ ...ABOUT, client: "admin" },
			"--path /about is refused: the client admin is served at /admin, so each of its pages' paths begins there",
		],
		[
			"a path under another client's nearer base, which answers it",
			twoClients,
			{ ...ABOUT, path: "/admin/about", client: "web" },
			"--path /admin/about is refused: it lies under /admin, where the client admin is served, which answers it, not the client web",
		],
		[
			"a web provider stating its base in another form",
			() => {
				const dir = twoClients();
				const path = join(dir, "backend/src/wiring/clients/admin/web.ts");
				writeFileSync(
					path,
					read(dir, "backend/src/wiring/clients/admin/web.ts").replace(
						'export const BASE: string = "/admin";',
						'export const BASE = "/admin";',
					),
				);
				return dir;
			},
			{ ...ABOUT, path: "/admin/about", client: "admin" },
			'add page is refused: backend/src/wiring/clients/admin/web.ts states no base for the client admin in its one form, a line export const BASE: string = "</p>";',
		],
	];
	for (const [name, plant, given, says] of fileCases) {
		test(name, () => {
			const dir = plant();
			const before = tree(dir);
			expect(() => addPage(dir, given)).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}
});

test("with two clients, a page goes to the client --client names, under its base, declared under its name", () => {
	const dir = twoClients();
	const result = addPage(dir, {
		...ABOUT,
		path: "/admin/about",
		client: "admin",
	});
	expect(result.written).toContain("clients/admin/src/pages/AboutPage.tsx");
	expect(result.written.some((path) => path.startsWith("clients/web/"))).toBe(
		false,
	);
	expect(read(dir, "backend/src/paths/admin.ts")).toContain(
		'about: () => "/admin/about",',
	);
	expect(read(dir, PAGES)).toContain(
		'export const adminAboutPage = definePage({\n\tname: "about",\n\tclient: "admin",',
	);
});

describe("--tools: the page's tools, declared", () => {
	const ORDER_LINES = (tools: string[]) =>
		declaration("order", '"Order"', tools);

	test("two names are written in the order given; the other insertions are order's", () => {
		const dir = project(true);
		const result = addPage(dir, { ...ORDER, tools: ["get", "refund"] });
		const declared = result.insertions.find((i) => i.file === PAGES);
		expect(declared).toEqual({
			file: PAGES,
			anchor: "pages",
			lines: ORDER_LINES(['\ttools: ["get", "refund"],']),
			outcome: "inserted",
		});
		expect(read(dir, PAGES)).toContain(
			'\treads: ["Order"],\n\ttools: ["get", "refund"],\n});\n',
		);
		expect(result.insertions.filter((i) => i.file !== PAGES)).toEqual(
			STEPS.auth[0].insertions
				.filter((i) => i.file !== PAGES)
				.map((i) => ({ ...i, outcome: "inserted" })),
		);
	});

	test("at 80 columns the line stands; at 81 it is broken one name per line, two tabs in, as Biome prints it", () => {
		const at80 = [
			"lookupOrderStatus",
			"refundOrderInFull",
			"cancelOrderNow",
			"xxxxxx",
		];
		const at81 = [...at80.slice(0, 3), "xxxxxxx"];
		const one =
			'\ttools: ["lookupOrderStatus", "refundOrderInFull", "cancelOrderNow", "xxxxxx"],';
		expect(one.length - 1 + 2).toBe(80);
		const dir = project(true);
		expect(
			addPage(dir, { ...ORDER, tools: at80 }).insertions.find(
				(i) => i.file === PAGES,
			)?.lines,
		).toEqual(ORDER_LINES([one]));
		const other = project(true);
		expect(
			addPage(other, { ...ORDER, tools: at81 }).insertions.find(
				(i) => i.file === PAGES,
			)?.lines,
		).toEqual(
			ORDER_LINES([
				"\ttools: [",
				'\t\t"lookupOrderStatus",',
				'\t\t"refundOrderInFull",',
				'\t\t"cancelOrderNow",',
				'\t\t"xxxxxxx",',
				"\t],",
			]),
		);
	});

	test("a repeat writes nothing, with the same tools, other tools or none: the declaration found by its identifier, its tools the engineer's, the tree unchanged", () => {
		const dir = project(true);
		addPage(dir, { ...ORDER, tools: ["get", "refund"] });
		const before = tree(dir);
		for (const tools of [
			["get", "refund"],
			["refund", "get"],
			["get"],
			undefined,
		]) {
			const again = addPage(dir, { ...ORDER, ...(tools ? { tools } : {}) });
			expect(again.written, JSON.stringify(tools)).toEqual([]);
			expect(
				again.insertions.every((i) => i.outcome === "present"),
				JSON.stringify(tools),
			).toBe(true);
		}
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration the engineer edited (its reads emptied, its tools reflowed one a line, a comment on its name) is the page: a repeat writes nothing and the edits stay", () => {
		const dir = project(true);
		addPage(dir, { ...ORDER, tools: ["get", "refund"] });
		const path = join(dir, ...PAGES.split("/"));
		const edited = read(dir, PAGES)
			.replace('reads: ["Order"],', "reads: [],")
			.replace(
				'\ttools: ["get", "refund"],',
				'\ttools: [\n\t\t"get",\n\t\t"refund",\n\t],',
			)
			.replace('\tname: "order",', '\tname: "order", // mine');
		expect(edited).not.toBe(read(dir, PAGES));
		writeFileSync(path, edited);
		const before = tree(dir);
		const again = addPage(dir, { ...ORDER, tools: ["get", "refund"] });
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
		expect(read(dir, PAGES)).toContain('\tname: "order", // mine\n');
	});

	test("an empty list writes tools: [] (the page names none)", () => {
		const dir = project(true);
		addPage(dir, { ...ORDER, tools: [] });
		expect(read(dir, PAGES)).toContain(
			'\treads: ["Order"],\n\ttools: [],\n});\n',
		);
	});
});

describe("--streams: a chat page", () => {
	const CHAT: AddPageOptions = {
		name: "chat",
		path: "/orders/:id/chat",
		streams: "Order.ship",
		tools: ["get"],
	};
	const CHAT_PAGE = "clients/web/src/pages/ChatPage.tsx";
	const VIEW = [
		"clients/web/src/ChatPanel.tsx",
		"clients/web/src/chat.test.ts",
		"clients/web/src/chat.ts",
	];

	test("its component, ChatPanel.tsx, chat.ts and chat.test.ts written, its seven insertions made, byte-equal to fixtures/add-page/streams/; the declaration streams the flow and reads none", () => {
		const dir = project(true);
		const result = addPage(dir, CHAT);
		expect(result.written).toEqual([...VIEW, CHAT_PAGE]);
		expect(result.skipped).toEqual([]);
		expect(result.insertions.map((i) => [i.file, i.anchor, i.outcome])).toEqual(
			[
				[ROUTES, "page-imports"],
				[ROUTES, "guarded-page-routes"],
				[URLS, "page-urls"],
				[URL_TESTS, "page-urls"],
				[PAGES, "pages"],
				[TESTS, "page-imports"],
				[TESTS, "page-tests"],
			].map(([file, anchor]) => [file, anchor, "inserted"]),
		);
		expect(result.insertions.find((i) => i.file === PAGES)?.lines).toEqual([
			"export const webChatPage = definePage({",
			'\tname: "chat",',
			'\tclient: "web",',
			"\treads: [],",
			'\ttools: ["get"],',
			'\tstreams: ["Order.ship"],',
			"});",
		]);
		const expected = fixtureTree(new URL("streams/", FIXTURES).pathname, dir);
		for (const [path, text] of Object.entries(expected)) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("the page starts the flow with from, its declared name and the entity, and names no tool: its tools are in its declaration alone", () => {
		const dir = project(true);
		addPage(dir, CHAT);
		const page = read(dir, CHAT_PAGE);
		expect(page).toContain('const PAGE = urls.chat(":id");\n');
		expect(page).not.toContain("get");
		expect(page).not.toContain("TOOLS");
		expect(read(dir, PAGES)).toContain('\ttools: ["get"],\n');
		expect(page).toContain(
			"const FLOW: ChatFlow = {\n\tstart: flows.shipStart,\n\tfollow: flows.shipFollow,\n\tsignal: flows.shipSignal,\n};\n",
		);
		expect(page).toContain(
			"\treturn <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
		);
		const panel = read(dir, "clients/web/src/ChatPanel.tsx");
		expect(panel).toContain(
			"flow.start\n\t\t\t.mutate({ id, from })\n\t\t\t.then((answer) => {",
		);
		expect(panel).not.toContain("tools");
		expect(panel).toContain(
			"if (none && told !== undefined && refused(told.error)) setMissing(true);\n\t\t\telse setTrouble(told?.words);",
		);
		expect(panel).toContain(
			"if (sending.current) return;\n\t\tsending.current = true;\n\t\tsetProblem(undefined);\n\t\tconst key = keyFor(view.wait, name);\n\t\tconst unsent = navigating.sending(events);\n\t\tanswered(flow, id, name, withFrom(body, from), key)\n\t\t\t.then(sent, (error: unknown) => {\n\t\t\t\tunsent();\n\t\t\t\tsetProblem(problemOf(error));\n\t\t\t})\n\t\t\t.finally(() => {\n\t\t\t\tsending.current = false;\n\t\t\t});",
		);
		expect(panel).toContain('send(MESSAGE, { text }, () => setText(""));');
		expect(panel).toContain("} else {\n\t\t\t\t\tsetBegun({ id });\n\t\t\t\t}");
		expect(panel).toContain("const named = answering(view);");
		const none = project(true);
		addPage(none, { ...CHAT, tools: [] });
		expect(read(none, CHAT_PAGE)).toBe(page);
	});

	test("every chat page starts its flow through the flow's own start, the service it offers making the record in the request where the flow is the one create begins, with auth and without", () => {
		const dir = project(true);
		addFlow(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addPage(dir, CHAT);
		addPage(dir, {
			name: "triage",
			path: "/orders/:id/triage",
			streams: "Order.triage",
		});
		expect(read(dir, CHAT_PAGE)).toContain("\tstart: flows.shipStart,\n");
		expect(read(dir, "clients/web/src/pages/TriagePage.tsx")).toContain(
			"\tstart: flows.triageStart,\n",
		);
		const open = project(false);
		addPage(open, CHAT);
		expect(read(open, CHAT_PAGE)).toContain("\tstart: flows.shipStart,\n");
	});

	test("without auth the page is open and tested through the routes at its url", () => {
		const dir = project(false);
		const result = addPage(dir, CHAT);
		expect(
			result.insertions.find((i) => i.anchor === "page-tests")?.lines,
		).toEqual(routeTest("chat", "Chat", 'urls.chat("one")'));
		expect(read(dir, PAGES)).toContain('\tstreams: ["Order.ship"],\n});\n');
	});

	test("a second chat page skips ChatPanel.tsx, chat.ts and chat.test.ts; a repeat writes nothing and changes no byte", () => {
		const dir = project(true);
		addFlow(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
		});
		addPage(dir, CHAT);
		const second = addPage(dir, {
			name: "triage",
			path: "/orders/:id/triage",
			streams: "Order.triage",
		});
		expect(second.written).toEqual(["clients/web/src/pages/TriagePage.tsx"]);
		expect(second.skipped).toEqual(VIEW);
		const before = tree(dir);
		const again = addPage(dir, CHAT);
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual([...VIEW, CHAT_PAGE]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
		expect(addPage(dir, { ...CHAT, streams: "Order.triage" }).written).toEqual(
			[],
		);
		expect(tree(dir)).toEqual(before);
	});

	const optionCases: [string, AddPageOptions, string][] = [
		[
			"--streams with no :id",
			{ ...CHAT, path: "/chat" },
			'--streams needs the path to hold :id once: an agent type\'s conversation, or the record another flow runs on, got "/chat"',
		],
		[
			"--streams with :id twice",
			{ ...CHAT, path: "/orders/:id/chat/:id" },
			'--streams needs the path to hold :id once: an agent type\'s conversation, or the record another flow runs on, got "/orders/:id/chat/:id"',
		],
		[
			"--streams beside --reads",
			{ ...CHAT, reads: "Order" },
			"--streams and --reads are refused together: a page streams a flow or reads an entity",
		],
		[
			"--streams not <Module>.<name>",
			{ ...CHAT, streams: "ship" },
			'--streams must name a flow as <Module>.<name>, got "ship"',
		],
		[
			"--streams with two dots",
			{ ...CHAT, streams: "Order.ship.x" },
			'--streams must name a flow as <Module>.<name>, got "Order.ship.x"',
		],
		[
			"--streams naming a module lower-case",
			{ ...CHAT, streams: "order.ship" },
			'--streams order.ship: the module name "order" must start with an upper-case letter and hold only letters and digits',
		],
		[
			"--streams naming a flow upper-case",
			{ ...CHAT, streams: "Order.Ship" },
			'--streams Order.Ship: the flow name "Ship" must start with a lower-case letter and hold only letters and digits',
		],
	];
	for (const [name, given, says] of optionCases) {
		test(name, () => {
			expect(pageOptionsProblem(given)).toBe(says);
			const dir = project(true);
			const before = tree(dir);
			expect(() => addPage(dir, given)).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("--streams given twice", () => {
		expect(pageOptionsProblem(CHAT, 0, 2)).toBe(
			"--streams is given once: a page streams one flow, the one at its path's :id",
		);
	});

	test("--render given twice, or not one of the renders", () => {
		const about = { name: "about", path: "/about", render: "server" };
		expect(pageOptionsProblem(about, 0, 0, 2)).toBe(
			"--render is given once: a page is rendered one way",
		);
		expect(pageOptionsProblem({ ...about, render: "nope" })).toBe(
			'--render must be server, client or static, got "nope"',
		);
		expect(pageOptionsProblem(about)).toBeUndefined();
	});

	const ROUTER = "backend/src/modules/Order/router.ts";
	const without = (dir: string, key: string) => {
		const lines = read(dir, ROUTER).split("\n");
		const at = lines.findIndex((line) => line.trim().startsWith(`${key}: `));
		let end = at + 1;
		while (
			!/^\t[a-zA-Z]/.test(lines[end] ?? "") &&
			!/^}/.test(lines[end] ?? "")
		) {
			end += 1;
		}
		lines.splice(at, end - at);
		writeFileSync(join(dir, ...ROUTER.split("/")), lines.join("\n"));
	};
	const fileCases: [string, (dir: string) => void, AddPageOptions, string][] = [
		[
			"a router without the flow's signal",
			(dir) => without(dir, "shipSignal"),
			CHAT,
			"--streams Order.ship: backend/src/modules/Order/router.ts has no shipSignal, which the page calls (add the flow first: psytogen add flow Order.ship)",
		],
		[
			"a router without the flow's follow",
			(dir) => without(dir, "shipFollow"),
			CHAT,
			"--streams Order.ship: backend/src/modules/Order/router.ts has no shipFollow, which the page calls",
		],
		[
			"a flow add flow never wrote",
			() => {},
			{ ...CHAT, streams: "Order.nope" },
			"--streams Order.nope: backend/src/modules/Order/router.ts has no nopeStart, nopeFollow, nopeSignal, which the page calls (add the flow first: psytogen add flow Order.nope)",
		],
		[
			"--access anyone with auth",
			() => {},
			{ ...CHAT, access: "anyone" },
			"--streams with --access anyone is refused: with auth the flow's start, follow and signal need a session, so a chat page is signed-in",
		],
		[
			"a module not in the project",
			() => {},
			{ ...CHAT, streams: "Stock.ship" },
			"--streams Stock.ship: backend/src/modules/Stock/router.ts has no shipStart, shipFollow, shipSignal, which the page calls",
		],
	];
	for (const [name, plant, given, says] of fileCases) {
		test(name, () => {
			const dir = project(true);
			plant(dir);
			const before = tree(dir);
			expect(() => addPage(dir, given)).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}
});

describe("a chat page for an agent type", () => {
	const agentTypeProject = (): string => {
		const dir = project(true);
		addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		return dir;
	};
	const TALK: AddPageOptions = {
		name: "talk",
		path: "/talk/:id",
		streams: "Order.triage",
	};
	const TALK_PAGE = "clients/web/src/pages/TalkPage.tsx";
	const times = (text: string, part: string) => text.split(part).length - 1;

	test("the page's body is ConversationPanel over the agent type's start, follow, signal and send, naming no agent, ConversationPanel.tsx, InboxPanel.tsx and WaitingPanel.tsx written; the declaration is a streamed flow's", () => {
		const dir = agentTypeProject();
		const result = addPage(dir, TALK);
		expect(result.written).toEqual([
			"clients/web/src/ChatPanel.tsx",
			"clients/web/src/ConversationPanel.tsx",
			"clients/web/src/InboxPanel.tsx",
			"clients/web/src/WaitingPanel.tsx",
			"clients/web/src/chat.test.ts",
			"clients/web/src/chat.ts",
			TALK_PAGE,
		]);
		const page = read(dir, TALK_PAGE);
		for (const part of [
			'import {\n\ttype AgentTypeFlow,\n\tConversationPanel,\n} from "../ConversationPanel.tsx";\n',
			"const FLOW: AgentTypeFlow = {\n",
			"\tstart: flows.triageStart,\n",
			"\tsend: flows.triageSend,\n",
			"\treturn <ConversationPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
		]) {
			expect(times(page, part), part).toBe(1);
		}
		expect(page).not.toMatch(/AGENT|agent|ChatPanel\b/);
		expect(read(dir, "clients/web/src/ConversationPanel.tsx")).toContain(
			"trpc.agent.available.query({})",
		);
		expect(result.insertions.find((i) => i.file === PAGES)?.lines).toEqual([
			"export const webTalkPage = definePage({",
			'\tname: "talk",',
			'\tclient: "web",',
			"\treads: [],",
			"\ttools: [],",
			'\tstreams: ["Order.triage"],',
			"});",
		]);
	});

	test("a flow's page is a ChatPanel and writes no ConversationPanel", () => {
		const dir = agentTypeProject();
		const result = addPage(dir, {
			name: "chat",
			path: "/chat/:id",
			streams: "Order.ship",
		});
		expect(result.written).not.toContain(
			"clients/web/src/ConversationPanel.tsx",
		);
		expect(read(dir, "clients/web/src/pages/ChatPage.tsx")).toContain(
			"\treturn <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
		);
	});
});

describe("the declaration: no render and no access", () => {
	const ssrProject = (): string => {
		const dir = project(true, { client: false });
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		return dir;
	};
	const cases: [string, () => string, AddPageOptions][] = [
		["spa with auth", () => project(true), { name: "about", path: "/about" }],
		[
			"spa without auth",
			() => project(false),
			{ name: "about", path: "/about" },
		],
		[
			"ssr with auth, --render server",
			ssrProject,
			{ name: "about", path: "/about", render: "server" },
		],
		[
			"ssr with auth, --render static",
			ssrProject,
			{ name: "about", path: "/about", render: "static", access: "anyone" },
		],
	];
	for (const [label, make, options] of cases) {
		test(`${label}: the declaration holds name, client, reads and tools, never path, render or access; a repeat writes nothing`, () => {
			const dir = make();
			const result = addPage(dir, options);
			expect(result.insertions.find((i) => i.file === PAGES)?.lines).toEqual(
				declaration("about", ""),
			);
			const pages = read(dir, PAGES);
			expect(pages).not.toContain("render:");
			expect(pages).not.toContain("access:");
			const before = tree(dir);
			const again = addPage(dir, options);
			expect(again.written).toEqual([]);
			expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("a page declared in an older form, stating its access: refused, the tree unchanged", () => {
		const dir = project(true);
		addPage(dir, { name: "about", path: "/about" });
		const path = join(dir, ...PAGES.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'\tname: "about",\n\tclient: "web",\n\treads: [],\n\ttools: [],\n',
				'\tname: "about",\n\tclient: "web",\n\treads: [],\n\ttools: [],\n\taccess: "signed-in",\n',
			),
		);
		const before = tree(dir);
		expect(() => addPage(dir, { name: "about", path: "/about" })).toThrow(
			'the page name "about" is refused: backend/src/providers/pages/pages.ts declares webAboutPage stating access, which the map reads from the code and no declaration states: remove that line from the declaration by hand',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a page declared in an older form, stating its path: refused, the tree unchanged", () => {
		const dir = project(true);
		addPage(dir, { name: "about", path: "/about" });
		const path = join(dir, ...PAGES.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'export const webAboutPage = definePage({\n\tname: "about",\n\tclient: "web",\n',
				'export const webAboutPage = definePage({\n\tname: "about",\n\tclient: "web",\n\tpath: "/about",\n',
			),
		);
		const before = tree(dir);
		expect(() => addPage(dir, { name: "about", path: "/about" })).toThrow(
			'the page name "about" is refused: backend/src/providers/pages/pages.ts declares webAboutPage stating path, which the map reads from the code and no declaration states: remove that line from the declaration by hand',
		);
		expect(tree(dir)).toEqual(before);
	});
});
