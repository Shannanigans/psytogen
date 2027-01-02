import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seoBullet } from "@psytogen/generator";
import { describe, expect, test, vi } from "vitest";
import { RECIPE } from "./recipe.js";
import { bytesUnder, oneLine, psytogenIn, REPO, tally } from "./run.support.js";

vi.setConfig({ testTimeout: 30_000 });

describe("psytogen add page", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inProject(
		body: (cwd: string) => Promise<void>,
		{ extra = [], flow = true }: { extra?: string[]; flow?: boolean } = {},
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-page-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo", ...extra)).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			if (flow) {
				expect(
					(await psytogenIn(cwd, "add", "flow", "Order.ship", "demo")).code,
				).toBe(0);
			}
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const ORDER = [
		"add",
		"page",
		"order",
		"demo",
		"--path",
		"/orders/:id",
		"--reads",
		"Order",
	];
	const CHAT = [
		"add",
		"page",
		"chat",
		"demo",
		"--path",
		"/orders/:id/chat",
		"--streams",
		"Order.ship",
	];
	const ABOUT = [
		"add",
		"page",
		"about",
		"demo",
		"--path",
		"/about",
		"--access",
		"anyone",
	];

	for (const [label, extra] of [
		["with auth", ["--client", "web", "--kind", "spa", "--base", "/"]],
		[
			"without auth",
			["--client", "web", "--kind", "spa", "--base", "/", "--no-auth"],
		],
	] as const) {
		test(`${label}: order reading Order and about, exit 0, written N · skipped 0 each; a repeat written 0 · skipped N and no byte changed`, async () => {
			await inProject(
				async (cwd) => {
					for (const argv of [ORDER, ABOUT]) {
						expect(await psytogenIn(cwd, ...argv)).toEqual({
							code: 0,
							stdout: tally("written N · skipped 0\n"),
							stderr: "",
						});
					}
					const fixture = join(
						REPO,
						"packages/generator/fixtures/add-page",
						label === "with auth" ? "auth" : "no-auth",
					);
					for (const [path, text] of Object.entries(tree(fixture))) {
						expect(readFileSync(join(cwd, "demo", path), "utf8"), path).toBe(
							text,
						);
					}
					const before = tree(cwd);
					expect(await psytogenIn(cwd, ...ORDER)).toEqual({
						code: 0,
						stdout: tally(
							"written 0 · skipped N\n  clients/web/src/pages/OrderPage.tsx\n",
						),
						stderr: "",
					});
					expect(tree(cwd)).toEqual(before);
				},
				{ extra: [...extra] },
			);
		});
	}

	test("--tools get --tools refund: exit 0, written N · skipped 0, the declaration's tools in the order given", async () => {
		await inProject(
			async (cwd) => {
				expect(
					await psytogenIn(
						cwd,
						...ORDER,
						"--tools",
						"get",
						"--tools",
						"refund",
					),
				).toEqual({
					code: 0,
					stdout: tally("written N · skipped 0\n"),
					stderr: "",
				});
				expect(
					readFileSync(
						join(cwd, "demo/backend/src/providers/pages/pages.ts"),
						"utf8",
					),
				).toContain(
					'\tname: "order",\n\tclient: "web",\n\treads: ["Order"],\n\ttools: ["get", "refund"],\n});\n',
				);
			},
			{ extra: ["--client", "web", "--kind", "spa", "--base", "/"] },
		);
	});

	test("--streams Order.ship --tools get: exit 0, written N · skipped 0, the page, the chat view and ChatPanel.tsx as fixtures/add-page/streams/; a second chat page written N · skipped N; a repeat written 0 · skipped N", async () => {
		await inProject(
			async (cwd) => {
				expect(await psytogenIn(cwd, ...CHAT, "--tools", "get")).toEqual({
					code: 0,
					stdout: tally("written N · skipped 0\n"),
					stderr: "",
				});
				const fixture = join(
					REPO,
					"packages/generator/fixtures/add-page/streams",
				);
				for (const [path, text] of Object.entries(tree(fixture))) {
					expect(readFileSync(join(cwd, "demo", path), "utf8"), path).toBe(
						text,
					);
				}
				expect(
					(await psytogenIn(cwd, "add", "flow", "Order.triage", "demo")).code,
				).toBe(0);
				expect(
					await psytogenIn(
						cwd,
						"add",
						"page",
						"triage",
						"demo",
						"--path",
						"/orders/:id/triage",
						"--streams",
						"Order.triage",
					),
				).toEqual({
					code: 0,
					stdout: tally(
						"written N · skipped N\n  clients/web/src/ChatPanel.tsx\n  clients/web/src/chat.test.ts\n  clients/web/src/chat.ts\n",
					),
					stderr: "",
				});
				const before = tree(cwd);
				expect(await psytogenIn(cwd, ...CHAT, "--tools", "get")).toEqual({
					code: 0,
					stdout: tally(
						"written 0 · skipped N\n  clients/web/src/ChatPanel.tsx\n  clients/web/src/chat.test.ts\n  clients/web/src/chat.ts\n  clients/web/src/pages/ChatPage.tsx\n",
					),
					stderr: "",
				});
				expect(tree(cwd)).toEqual(before);
			},
			{ extra: ["--client", "web", "--kind", "spa", "--base", "/"] },
		);
	});

	test("a client whose page anchors are removed: refused, one line naming each file and marker, nothing written, exit 2", async () => {
		await inProject(
			async (cwd) => {
				for (const path of [
					"clients/web/src/app-routes.tsx",
					"backend/src/paths/web.ts",
					"backend/src/providers/pages/pages.ts",
					"clients/web/src/app-routes.test.tsx",
				]) {
					const file = join(cwd, "demo", path);
					writeFileSync(
						file,
						readFileSync(file, "utf8")
							.split("\n")
							.filter(
								(line) => !/psytogen:(page-|pages|guarded-page-)/.test(line),
							)
							.join("\n"),
					);
				}
				const before = tree(join(cwd, "demo"));
				const { code, stdout, stderr } = await psytogenIn(cwd, ...ORDER);
				expect({ code, stdout, stderr }).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: add page is refused, nothing written: ${[
						"clients/web/src/app-routes.tsx holds no single // psytogen:page-imports",
						"clients/web/src/app-routes.tsx holds no single {/* psytogen:guarded-page-routes */}",
						"backend/src/paths/web.ts holds no single // psytogen:page-urls",
						"backend/src/providers/pages/pages.ts holds no single // psytogen:pages",
						"clients/web/src/app-routes.test.tsx holds no single // psytogen:page-imports",
						"clients/web/src/app-routes.test.tsx holds no single // psytogen:page-tests",
					].join("; ")}\n`,
				});
				expect(tree(join(cwd, "demo"))).toEqual(before);
			},
			{ extra: ["--client", "web", "--kind", "spa", "--base", "/"] },
		);
	});

	const USAGE =
		"psytogen add page <name> --path </p> [--client <name>] [--reads <Entity>] [--tools <name>] [--streams <Module>.<flow>] [--policy <name>] [--render server|client|static] [--access <access>] [root]";
	const refused: [
		string,
		string[],
		string,
		{ extra?: string[]; flow?: boolean }?,
	][] = [
		["no name", ["add", "page"], `add page needs a page name: ${USAGE}`],
		[
			"--agent, retired: which agent a page talks to is data",
			[
				...["add", "page", "talk", "demo", "--path", "/talk/:id"],
				...["--streams", "Order.ship", "--agent", "support"],
			],
			"psytogen: Unknown option '--agent'",
		],
		[
			"a name not starting lower-case",
			["add", "page", "Order", "demo", "--path", "/about"],
			'the page name "Order" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a name of 13, where no formatter runs",
			["add", "page", "a234567890123", "demo", "--path", "/about"],
			'the page name "a234567890123" is longer than 12 characters: its route line under the guard would pass the project\'s 80 columns, which its lint refuses; run pnpm install first and the name is taken\n',
		],
		[
			"no --path",
			["add", "page", "about", "demo"],
			`add page needs --path </p>: ${USAGE}`,
		],
		[
			"a path holding a quote",
			["add", "page", "about", "demo", "--path", '/ab"out'],
			`--path must be "/" or "/"-led segments of letters, digits, ".", "_", "~" and "-", or ":id", got "/ab"out"`,
		],
		[
			"--reads with no :id",
			["add", "page", "order", "demo", "--path", "/orders", "--reads", "Order"],
			'--reads needs the path to hold :id once, the entity\'s id, got "/orders"',
		],
		[
			":id without --reads",
			["add", "page", "order", "demo", "--path", "/orders/:id"],
			'--path holds :id, which only a page with --reads or --streams takes, got "/orders/:id"',
		],
		[
			"--reads given twice",
			[...ORDER, "--reads", "Order"],
			"--reads is given once: a page reads one entity, at its path's :id",
		],
		[
			"--reads not an entity's name",
			[
				"add",
				"page",
				"order",
				"demo",
				"--path",
				"/orders/:id",
				"--reads",
				"order",
			],
			'--reads must name an entity: an upper-case letter, then letters and digits, got "order"',
		],
		[
			"--access role:",
			[...ABOUT.slice(0, 6), "--access", "role:admin"],
			"--access role:admin is refused: the client has no role guard (AuthRequiredRoute grants signed-in), so a page takes anyone or signed-in",
		],
		[
			"--access neither",
			[...ABOUT.slice(0, 6), "--access", "everyone"],
			'--access must be anyone or signed-in, got "everyone"',
		],
		[
			"--binding on add page",
			[...ABOUT, "--binding", "trpc"],
			"--binding does not apply to add page; it applies to add surface",
		],
		[
			"--reads on add module",
			["add", "module", "Item", "demo", "--reads", "Order"],
			"--reads does not apply to add module; it applies to add page",
		],
		[
			"--path on add module",
			["add", "module", "Item", "demo", "--path", "/x"],
			"--path does not apply to add module; it applies to add surface and add page",
		],
		[
			"--reads on trace",
			["trace", "Order.ship:o-1", "--reads", "Order"],
			"--reads does not apply to trace; it applies to add page",
		],
		[
			"--tools on add module",
			["add", "module", "Item", "demo", "--tools", "get"],
			"--tools does not apply to add module; it applies to add page",
		],
		[
			"--tools on trace",
			["trace", "Order.ship:o-1", "--tools", "get"],
			"--tools does not apply to trace; it applies to add page",
		],
		[
			"--tools on history",
			["history", "Order.ship:o-1", "--tools", "get"],
			"--tools does not apply to history; it applies to add page",
		],
		[
			"--tools naming a bad name",
			[...ORDER, "--tools", "get", "--tools", "Refund"],
			'--tools must name a tool: a lower-case letter, then letters, digits and _, got "Refund"',
		],
		[
			"--tools describe",
			[...ORDER, "--tools", "describe"],
			"--tools describe is refused: describe is offered to every flow; name the page's own tools",
		],
		[
			"--tools naming a tool twice",
			[...ORDER, "--tools", "get", "--tools", "get"],
			"--tools names get twice",
		],
		[
			"--reads naming no declared entity",
			[...ORDER.slice(0, 7), "Nope"],
			"--reads Nope names no entity declared in backend/src/modules/*/entities.ts",
		],
		[
			"--reads on a module with no flow",
			ORDER,
			"--reads Order: backend/src/modules/Order/router.ts has no get and follow, which the page queries (add a flow to the module first: psytogen add flow Order.<name>)",
			{ flow: false },
		],
		[
			"--access signed-in without auth",
			[...ABOUT.slice(0, 6), "--access", "signed-in"],
			"--access signed-in needs auth: this project was written with --no-auth (no backend/src/modules/Auth/hooks.ts), so only anyone is allowed",
			{
				extra: ["--client", "web", "--kind", "spa", "--base", "/", "--no-auth"],
			},
		],
		[
			"no client",
			ABOUT,
			"add page needs backend/src/providers/pages/pages.ts under the root (add the client with psytogen add client)",
			{ extra: [], flow: false },
		],
		[
			"--streams on add module",
			["add", "module", "Item", "demo", "--streams", "Order.ship"],
			"--streams does not apply to add module; it applies to add page",
		],
		[
			"--streams on trace",
			["trace", "Order.ship:o-1", "--streams", "Order.ship"],
			"--streams does not apply to trace; it applies to add page",
		],
		[
			"--streams given twice",
			[...CHAT, "--streams", "Order.ship"],
			"--streams is given once: a page streams one flow, the one at its path's :id",
		],
		[
			"--streams beside --reads",
			[...CHAT, "--reads", "Order"],
			"--streams and --reads are refused together: a page streams a flow or reads an entity",
		],
		[
			"--streams on a module with no flow",
			CHAT,
			"--streams Order.ship: backend/src/modules/Order/router.ts has no shipStart, shipFollow, shipSignal, which the page calls (add the flow first: psytogen add flow Order.ship)",
			{ flow: false },
		],
		[
			"a path declared for another page",
			[
				"add",
				"page",
				"login",
				"demo",
				"--path",
				"/sign-in",
				"--access",
				"anyone",
			],
			'the path "/sign-in" is refused: backend/src/paths/web.ts holds it for another page',
		],
	];
	for (const [name, argv, says, setup] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await inProject(
				async (cwd) => {
					const before = tree(cwd);
					const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
					expect(code).toBe(2);
					expect(stdout).toBe("");
					oneLine(stderr);
					expect(stderr).toContain(says);
					expect(tree(cwd)).toEqual(before);
				},
				{
					extra: ["--client", "web", "--kind", "spa", "--base", "/"],
					...setup,
				},
			);
		});
	}

	test("--render on an ssr project: order --reads Order --render server, about --render static --access anyone and chat --streams Order.ship --tools get --render client each written N · skipped 0; no declaration carries a render, the map reading it from the module", async () => {
		await inProject(
			async (cwd) => {
				for (const argv of [
					[...ORDER, "--render", "server"],
					[...ABOUT, "--render", "static"],
					[...CHAT, "--tools", "get", "--render", "client"],
				]) {
					expect(await psytogenIn(cwd, ...argv), argv.join(" ")).toEqual({
						code: 0,
						stdout: tally("written N · skipped 0\n"),
						stderr: "",
					});
				}
				const pages = readFileSync(
					join(cwd, "demo/backend/src/providers/pages/pages.ts"),
					"utf8",
				);
				expect(pages).not.toContain("render:");
				expect(pages).not.toContain("access:");
				expect(
					readFileSync(
						join(cwd, "demo/clients/web/react-router.config.ts"),
						"utf8",
					),
				).toContain("\t\turls.about(),\n\t\t// psytogen:prerender\n");
			},
			{ extra: ["--client", "web", "--kind", "ssr", "--base", "/"] },
		);
	});

	test("--render refused, exit 2, one line, nothing written: absent for ssr, given for spa, not a render, given twice, not one the page's options take", async () => {
		for (const [extra, argv, says] of [
			[
				["--client", "web", "--kind", "ssr", "--base", "/"],
				ABOUT,
				'add page needs --render for a client of form "ssr": server, client, static',
			],
			[
				["--client", "web", "--kind", "spa", "--base", "/"],
				[...ABOUT, "--render", "server"],
				'--render server is refused: a client of form "spa" takes no --render',
			],
			[
				["--client", "web", "--kind", "ssr", "--base", "/"],
				[...ABOUT, "--render", "nope"],
				'--render must be server, client or static, got "nope"',
			],
			[
				["--client", "web", "--kind", "ssr", "--base", "/"],
				[...ABOUT, "--render", "static", "--render", "server"],
				"--render is given once: a page is rendered one way",
			],
			[
				["--client", "web", "--kind", "ssr", "--base", "/"],
				[...ORDER, "--render", "static"],
				"--render static refuses --reads: a page rendered at build has no request, so its loader cannot read through the caller; a page reading an entity takes --render server",
			],
		] as const) {
			await inProject(
				async (cwd) => {
					const before = tree(cwd);
					const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
					expect(code, says).toBe(2);
					expect(stdout).toBe("");
					oneLine(stderr);
					expect(stderr).toContain(says);
					expect(tree(cwd)).toEqual(before);
				},
				{ extra: [...extra] },
			);
		}
	});

	test("--render on any command but add page: exit 2, one line, nothing written", async () => {
		await inProject(
			async (cwd) => {
				const before = tree(cwd);
				for (const [argv, says] of [
					[
						["add", "module", "Item", "demo", "--render", "server"],
						"--render does not apply to add module; it applies to add page",
					],
					[
						[
							"new",
							"other",
							"--client",
							"web",
							"--kind",
							"ssr",
							"--base",
							"/",
							"--render",
							"server",
						],
						"--render does not apply to new; it applies to add page",
					],
					[
						["trace", "Order.ship:o-1", "--render", "server"],
						"--render does not apply to trace; it applies to add page",
					],
					[
						["history", "Order.ship:o-1", "--render", "server"],
						"--render does not apply to history; it applies to add page",
					],
				] as const) {
					const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
					expect(code, argv.join(" ")).toBe(2);
					expect(stdout).toBe("");
					oneLine(stderr);
					expect(stderr).toContain(says);
				}
				expect(tree(cwd)).toEqual(before);
			},
			{ extra: ["--client", "web", "--kind", "ssr", "--base", "/"] },
		);
	});
});

describe("psytogen add seo", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inProject(form: string, body: (cwd: string) => Promise<void>) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-seo-"));
		try {
			for (const argv of [
				["new", "demo", "--client", "web", "--kind", form, "--base", "/"],
				["add", "module", "Order", "demo"],
				["add", "entity", "Order", "demo"],
				["add", "flow", "Order.ship", "demo"],
			]) {
				expect((await psytogenIn(cwd, ...argv)).code, argv.join(" ")).toBe(0);
			}
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const FILES = readFileSync(
		join(REPO, "packages/generator/fixtures/add-seo/expected-files.txt"),
		"utf8",
	)
		.trimEnd()
		.split("\n");

	test("add seo Order on an ssr project: exit 0, written N · skipped 0 (env.ts among them) and the one line naming what to fill; again, written 0 · skipped N, each path, no byte changed; the SEO bullet in CLAUDE.md once", async () => {
		await inProject("ssr", async (cwd) => {
			expect(await psytogenIn(cwd, "add", "seo", "Order", "demo")).toEqual({
				code: 0,
				stdout: tally(
					"written N · skipped 0\nby hand: list the site's fixed pages in PAGES of backend/src/modules/Order/seo.ts, and its entries in backend/src/modules/Order/services/entries.ts: /sitemap.xml answers 404 while both are empty\n",
				),
				stderr: "",
			});
			const before = tree(cwd);
			const skipped = [
				...FILES,
				"backend/src/modules/Order/surfaces.ts",
			].sort();
			expect(await psytogenIn(cwd, "add", "seo", "Order", "demo")).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${skipped.length}`,
					...skipped.map((path) => `  ${path}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(cwd)).toEqual(before);
			const briefing = readFileSync(join(cwd, "demo/CLAUDE.md"), "utf8");
			const bullet = `${seoBullet("Order").join("\n")}\n`;
			expect(briefing.split(bullet)).toHaveLength(2);
			expect(briefing).toContain(`${bullet}<!-- psytogen:runtime -->\n`);
		});
	});

	test("add seo Order on an spa project: exit 2, one line naming the form, nothing written", async () => {
		await inProject("spa", async (cwd) => {
			const before = tree(cwd);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"seo",
				"Order",
				"demo",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toContain(
				'add seo writes nothing for a client of form "spa": its pages are rendered in the browser, so a crawler reads no page\'s content; add seo is for a client of form ssr',
			);
			expect(tree(cwd)).toEqual(before);
		});
	});

	test("the parse's refusals, exit 2, one line, nothing written: no module, a refused module name, an argument too many", async () => {
		await inProject("ssr", async (cwd) => {
			const before = tree(cwd);
			for (const [argv, says] of [
				[
					["add", "seo"],
					"add seo needs a module name: psytogen add seo <Module> [root]",
				],
				[
					["add", "seo", "order", "demo"],
					'the module name "order" must start with an upper-case letter',
				],
				[["add", "seo", "Order", "demo", "more"], 'unexpected argument "more"'],
			] as const) {
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code, argv.join(" ")).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
			}
			expect(tree(cwd)).toEqual(before);
		});
	});
});

describe("psytogen add surface --binding command", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inProject(
		body: (cwd: string, project: string) => Promise<void>,
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-command-"));
		try {
			for (const argv of [
				["new", "demo"],
				["add", "module", "Order", "demo"],
				["add", "entity", "Order", "demo"],
			]) {
				expect((await psytogenIn(cwd, ...argv)).code, argv.join(" ")).toBe(0);
			}
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const HELLO = [
		"add",
		"surface",
		"Order.hello",
		"demo",
		"--binding",
		"command",
	];

	test("Order.hello: exit 0, written N · skipped 0 and nothing else; again, written 0 · skipped N, each path, no byte changed", async () => {
		await inProject(async (cwd, project) => {
			expect(await psytogenIn(cwd, ...HELLO)).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			const before = tree(project);
			expect(await psytogenIn(cwd, ...HELLO)).toEqual({
				code: 0,
				stdout: tally(
					[
						"written 0 · skipped N",
						"  backend/src/modules/Order/commands/hello.test.ts",
						"  backend/src/modules/Order/commands/hello.ts",
						"  backend/src/modules/Order/commands/index.ts",
						"  backend/src/providers/command/command.ts",
						"  backend/src/providers/command/module.ts",
						"  backend/src/wiring/command-runner/commands.test.ts",
						"  backend/src/wiring/command-runner/commands.ts",
						"  backend/src/wiring/command-runner/main.ts",
						"  backend/src/wiring/command-runner/module.ts",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("a package.json holding command in another text: written N · skipped 0, then the line to add by hand", async () => {
		await inProject(async (cwd, project) => {
			const path = join(project, "package.json");
			const text = readFileSync(path, "utf8").replace(
				'"psytogen": "psytogen"',
				'"psytogen": "psytogen",\n\t\t"command": "node other.ts"',
			);
			writeFileSync(path, text);
			expect(await psytogenIn(cwd, ...HELLO)).toEqual({
				code: 0,
				stdout: tally(
					'written N · skipped 0\nadd by hand to package.json (scripts): "command": "node backend/src/wiring/command-runner/main.ts"\n',
				),
				stderr: "",
			});
			expect(readFileSync(path, "utf8")).toBe(text);
		});
	});

	test("Order.index: exit 2, its one line, nothing written", async () => {
		await inProject(async (cwd) => {
			const before = tree(cwd);
			expect(
				await psytogenIn(
					cwd,
					"add",
					"surface",
					"Order.index",
					"demo",
					"--binding",
					"command",
				),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					'psytogen: the command name "index" is refused: its file would be the module\'s registry, commands/index.ts\n',
			});
			expect(tree(cwd)).toEqual(before);
		});
	});

	test("add with an unknown kind names add seo before add agent, add corpus after it, add provisioning, add files, add policies, add gdpr, add deploy, add table, add port, add adapter and add template last, in its usage", async () => {
		const { code, stderr } = await psytogenIn(REPO, "add", "nonsense");
		expect(code).toBe(2);
		expect(
			stderr.endsWith(
				" | psytogen add seo <Module> [root] | psytogen add agent [--access signed-in|role:<name>] [root] | psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root] | psytogen add agent-type <Module>.<name> [--model <name>] [root] | psytogen add provisioning [root] | psytogen add files [root] | psytogen add policies [root] | psytogen add gdpr [root] | psytogen add backup [root] | psytogen add deploy --target <provider> [root] | psytogen add table <Module>.<name> [root] | psytogen add port <Module>.<name> [root] | psytogen add adapter <Module>.<port>.<name> [root] | psytogen add template <Module>.<name> [root]\n",
			),
		).toBe(true);
	});
});

describe("psytogen add ways-of-working", () => {
	const GENERATOR = join(REPO, "packages/generator");
	const DOCS = readFileSync(
		join(GENERATOR, "fixtures/ways-of-working/expected-files.txt"),
		"utf8",
	)
		.trimEnd()
		.split("\n");
	const HEADING = "## Read in this order";
	const SECTION = (() => {
		const lines = readFileSync(
			join(GENERATOR, "templates/project/CLAUDE.md"),
			"utf8",
		).split("\n");
		const start = lines.indexOf(HEADING);
		const end = lines.findIndex((line, i) => i > start && line === "---");
		const section = lines.slice(start, end);
		while (section.at(-1) === "") section.pop();
		return section;
	})();
	const BLOCK = [
		`add by hand to CLAUDE.md (no "${HEADING}" section):`,
		...SECTION.map((line) => (line === "" ? "" : `  ${line}`)),
	];

	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inScratch(body: (cwd: string) => Promise<void>) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-ways-"));
		try {
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("the section is the read order: a heading, a table of four, the spec line", () => {
		expect(SECTION[0]).toBe(HEADING);
		expect(SECTION.filter((line) => /^\| [1-4] \|/.test(line))).toHaveLength(4);
		expect(SECTION.at(-1)).toBe(
			"*The spec: [docs/specs/README.md](docs/specs/README.md), a shape to take or leave.*",
		);
	});

	test("on a project without docs/ and without the section: every document written, the block printed; a second run writes 0 and prints the block again, no byte changed", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const project = join(cwd, "demo");
			rmSync(join(project, "docs"), { recursive: true });
			const claude = join(project, "CLAUDE.md");
			const lines = readFileSync(claude, "utf8").split("\n");
			const start = lines.indexOf(HEADING);
			const end = lines.findIndex((line, i) => i > start && line === "---");
			writeFileSync(
				claude,
				[...lines.slice(0, start), ...lines.slice(end + 2)].join("\n"),
			);
			const edited = readFileSync(claude, "utf8");
			expect(edited).not.toContain(HEADING);
			const result = await psytogenIn(cwd, "add", "ways-of-working", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written ${[...DOCS, RECIPE].length} · skipped 0`,
					...BLOCK,
					"",
				].join("\n"),
				stderr: "",
			});
			const files = tree(project);
			expect(Object.keys(files).filter((p) => p.startsWith("docs/"))).toEqual(
				DOCS,
			);
			expect(files["CLAUDE.md"]).toBe(edited);
			const [, made, added] = files[RECIPE]?.split("\n") ?? [];
			const held = made?.split(" ")[0];
			expect(held).toMatch(/^0\.0\.0\+[0-9a-f]{12}$/);
			expect(added).toBe(`${held} add ways-of-working`);
			const again = await psytogenIn(project, "add", "ways-of-working");
			expect(again).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${DOCS.length}`,
					...DOCS.map((p) => `  ${p}`),
					...BLOCK,
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(project)).toEqual(files);
		});
	});

	test("on a project psytogen new wrote: written 0, every document skipped, no block", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo", "--no-auth");
			const before = tree(join(cwd, "demo"));
			const result = await psytogenIn(cwd, "add", "ways-of-working", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${DOCS.length}`,
					...DOCS.map((p) => `  ${p}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(join(cwd, "demo"))).toEqual(before);
		});
	});

	test("in an empty directory, no service and no CLAUDE.md: every document written, the block printed, no CLAUDE.md written", async () => {
		await inScratch(async (cwd) => {
			const result = await psytogenIn(cwd, "add", "ways-of-working");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written ${[...DOCS, RECIPE].length} · skipped 0`,
					...BLOCK,
					"",
				].join("\n"),
				stderr: "",
			});
			expect(Object.keys(tree(cwd))).toEqual([...DOCS, RECIPE]);
		});
	});

	const refused: [string, string[], string][] = [
		[
			"a root that does not exist",
			["add", "ways-of-working", "nowhere"],
			"nowhere",
		],
		[
			"a second positional root",
			["add", "ways-of-working", ".", "extra"],
			'unexpected argument "extra"',
		],
		[
			"--binding on add ways-of-working",
			["add", "ways-of-working", "--binding", "trpc"],
			"--binding does not apply to add ways-of-working; it applies to add surface",
		],
		[
			"--client on add ways-of-working",
			["add", "ways-of-working", "--client", "web"],
			"--client does not apply to add ways-of-working; it applies to new and add page",
		],
		[
			"--include on add ways-of-working",
			["add", "ways-of-working", "--include", "x"],
			"--include does not apply to add ways-of-working; it applies to check, map, diff and view",
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await inScratch(async (cwd) => {
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(readdirSync(cwd)).toEqual([]);
			});
		});
	}

	test("a root that is a file: exit 2, one line naming the root as given", async () => {
		await inScratch(async (cwd) => {
			writeFileSync(join(cwd, "file"), "x");
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"ways-of-working",
				"file",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toBe('psytogen: the root "file" is not a directory\n');
			expect(readdirSync(cwd)).toEqual(["file"]);
		});
	});
});

describe("psytogen add agent", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inProject(
		body: (cwd: string, project: string) => Promise<void>,
		{ extra = [] as string[], flow = true } = {},
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-agent-"));
		try {
			for (const argv of [
				["new", "demo", ...extra],
				["add", "module", "Order", "demo"],
				["add", "entity", "Order", "demo"],
				...(flow ? [["add", "flow", "Order.fulfil", "demo"]] : []),
			]) {
				expect((await psytogenIn(cwd, ...argv)).code, argv.join(" ")).toBe(0);
			}
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const DEPLOY =
		"run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the models Agents, AgentTools and AgentDelegates written into backend/prisma/schema.prisma: the client gains their types, and their tables agents, agent_tools and agent_delegates are created from the migration written beside it";

	const ROLE =
		"give a user the role admin with pnpm command auth.provision role <email> admin, run again with the id it shows (psytogen add provisioning writes it): the agents' procedures answer the role admin alone";

	test("add agent: exit 0, written N · skipped 0 (the module's registration, its repository, its rule rule.ts, its services configure, retire, list, get, follow and rebuild and its command rebuild written, the composition inserted into, trpc.ts left as new wrote it), then the db:generate and db:deploy line and the role line; again, written 0 · skipped N and nothing to run, the project byte-equal", async () => {
		await inProject(async (cwd, project) => {
			expect(await psytogenIn(cwd, "add", "agent", "demo")).toEqual({
				code: 0,
				stdout: tally(`written N · skipped 0\n${DEPLOY}\n${ROLE}\n`),
				stderr: "",
			});
			const before = tree(project);
			const again = await psytogenIn(cwd, "add", "agent", "demo");
			expect([again.code, again.stderr]).toEqual([0, ""]);
			expect(again.stdout.split("\n")[0]).toEqual(
				tally("written 0 · skipped N"),
			);
			expect(again.stdout).not.toContain("run pnpm");
			expect(tree(project)).toEqual(before);
		});
	});

	test("--access signed-in: the warning on every run naming it and no role line; then add agent with no --access keeps it, exit 0, the warning and nothing written; --access role:admin refused, exit 2, naming the rule's access, nothing written", async () => {
		await inProject(async (cwd, project) => {
			const WARNING =
				"any signed-in user may configure and retire agents: --access signed-in";
			expect(
				await psytogenIn(cwd, "add", "agent", "demo", "--access", "signed-in"),
			).toEqual({
				code: 0,
				stdout: tally(`written N · skipped 0\n${DEPLOY}\n${WARNING}\n`),
				stderr: "",
			});
			const again = await psytogenIn(
				cwd,
				...["add", "agent", "demo", "--access", "signed-in"],
			);
			expect([again.code, again.stderr]).toEqual([0, ""]);
			const lines = again.stdout.split("\n");
			expect([lines[0], ...lines.slice(-2)]).toEqual([
				tally("written 0 · skipped N"),
				WARNING,
				"",
			]);
			expect(again.stdout).not.toContain("run pnpm");
			const before = tree(project);
			const kept = await psytogenIn(cwd, "add", "agent", "demo");
			expect([kept.code, kept.stderr]).toEqual([0, ""]);
			expect(kept.stdout).toBe(again.stdout);
			expect(tree(project)).toEqual(before);
			expect(
				await psytogenIn(cwd, "add", "agent", "demo", "--access", "role:admin"),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add agent is refused, nothing written: backend/src/modules/Agent/rule.ts admits the agents as signed-in, and --access role:admin names another; the file is the project's and is never rewritten: change its admits by hand, or run add agent without --access\n",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("refused, exit 2, nothing written: a project written with --no-auth, naming it; a project without the flow worker, naming add flow", async () => {
		await inProject(
			async (cwd, project) => {
				const before = tree(project);
				expect(await psytogenIn(cwd, "add", "agent", "demo")).toEqual({
					code: 2,
					stdout: "",
					stderr:
						"psytogen: add agent is refused, nothing written: this project was written with --no-auth (no backend/src/modules/Auth/hooks.ts); an agent's configuration records the user who made it\n",
				});
				expect(tree(project)).toEqual(before);
			},
			{ extra: ["--no-auth"] },
		);
		await inProject(
			async (cwd, project) => {
				const before = tree(project);
				expect(await psytogenIn(cwd, "add", "agent", "demo")).toEqual({
					code: 2,
					stdout: "",
					stderr:
						"psytogen: add agent needs the flow worker, which keeps the agents' read model: add a flow first (psytogen add flow <Module>.<name>)\n",
				});
				expect(tree(project)).toEqual(before);
			},
			{ flow: false },
		);
	});

	test("usage errors, exit 2: --access anyone for add agent, a positional after its root, and --access on add module", async () => {
		for (const [argv, line] of [
			[
				["add", "agent", "--access", "anyone"],
				"psytogen: --access for add agent must be signed-in or role:<name>; got \"anyone\" (an agent's configuration is an admin's to record)\n",
			],
			[
				["add", "agent", "demo", "more"],
				'psytogen: unexpected argument "more"\n',
			],
			[
				["add", "module", "Item", "--access", "signed-in"],
				"psytogen: --access does not apply to add module; it applies to add service, add surface, add page and add agent\n",
			],
		] as const) {
			expect(await psytogenIn(tmpdir(), ...argv)).toEqual({
				code: 2,
				stdout: "",
				stderr: line,
			});
		}
	});
});

describe("psytogen add agent-type", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inProject(
		body: (cwd: string, project: string) => Promise<void>,
		{ agents = true } = {},
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-agent-type-"));
		try {
			for (const argv of [
				["new", "demo"],
				["add", "module", "Order", "demo"],
				["add", "entity", "Order", "demo"],
				["add", "flow", "Order.fulfil", "demo"],
				...(agents ? [["add", "agent", "demo"]] : []),
			]) {
				expect((await psytogenIn(cwd, ...argv)).code, argv.join(" ")).toBe(0);
			}
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("add agent-type Order.triage: exit 0, written N · skipped N (the journal's tests, the pages' module, the declared pages by name and the tool navigate with its test, which the first flow wrote, among them, the module's services triageStart, triageSignal and triageFollow and the agents' talk and its test written, the journal's limits.ts given the agent type's caps, the project's models provider written and its path inserted into backend/psytogen.ts, the server's index.ts given its start's announceModels(), the agents' configure.ts given the models' names, the env module's env.ts given the keys' exports, and .env.example given the models' keys) and the install line for @psytogen/model; again, written 0 · skipped N, nothing to run, each key once, the project byte-equal", async () => {
		await inProject(async (cwd, project) => {
			const first = await psytogenIn(
				cwd,
				"add",
				"agent-type",
				"Order.triage",
				"demo",
			);
			expect([first.code, first.stderr]).toEqual([0, ""]);
			expect(first.stdout.split("\n")[0]).toEqual(
				tally("written N · skipped N"),
			);
			expect(first.stdout).toContain(
				"run pnpm install, to install the agent type's model adapter written into backend/package.json: @psytogen/model@0.0.0\n",
			);
			expect(first.stdout).toContain(
				"offer Order's records to its agents: psytogen add surface Order.get --binding agent --flow Order.triage\n",
			);
			const before = tree(project);
			const again = await psytogenIn(
				cwd,
				"add",
				"agent-type",
				"Order.triage",
				"demo",
			);
			expect([again.code, again.stderr]).toEqual([0, ""]);
			expect(again.stdout.split("\n")[0]).toEqual(
				tally("written 0 · skipped N"),
			);
			expect(again.stdout).not.toContain("run pnpm");
			expect(tree(project)).toEqual(before);
			expect(
				readFileSync(join(project, ".env.example"), "utf8").match(
					/^# (GOOGLE_GENERATIVE_AI|XAI)_API_KEY=$/gm,
				),
			).toHaveLength(2);
		});
	});

	test("refused, exit 2, nothing written: a project without add agent, naming it; add agent-type Agent.x and add flow Agent.x, each naming a module of its own", async () => {
		await inProject(
			async (cwd, project) => {
				const before = tree(project);
				expect(
					await psytogenIn(cwd, "add", "agent-type", "Order.triage", "demo"),
				).toEqual({
					code: 2,
					stdout: "",
					stderr:
						"psytogen: add agent-type needs the agents an agent type is started for: no backend/src/modules/Agent/configuration.ts (add them with psytogen add agent)\n",
				});
				expect(tree(project)).toEqual(before);
			},
			{ agents: false },
		);
		await inProject(async (cwd, project) => {
			const before = tree(project);
			for (const [form, line] of [
				[
					"agent-type",
					'psytogen: the agent type "Agent.x" is refused: the module Agent holds the agents\' configurations, which add agent writes; an agent type goes in a module of its own (psytogen add module <Name> and psytogen add entity <Name>, then psytogen add agent-type <Name>.x)\n',
				],
				[
					"flow",
					'psytogen: the flow "Agent.x" is refused: the module Agent holds the agents\' configurations (add agent wrote it), and its decide takes no create; an agent type goes in a module of its own, by psytogen add agent-type <Module>.<name>\n',
				],
			] as const) {
				expect(await psytogenIn(cwd, "add", form, "Agent.x", "demo")).toEqual({
					code: 2,
					stdout: "",
					stderr: line,
				});
			}
			expect(tree(project)).toEqual(before);
		});
	});

	test("usage errors, exit 2: a bad --model, --model on add flow, and add agent-type with no name", async () => {
		for (const [argv, line] of [
			[
				["add", "agent-type", "Order.triage", "--model", "Fast"],
				'psytogen: the model name "Fast" must start with a lower-case letter and hold only letters and digits, at most 32\n',
			],
			[
				["add", "flow", "Order.fulfil", "--model", "fast"],
				"psytogen: --model does not apply to add flow; it applies to reprice and add agent-type\n",
			],
			[
				["add", "agent-type", "Order"],
				"psytogen: add agent-type needs <Module>.<name>: psytogen add agent-type <Module>.<name> [--model <name>] [root]\n",
			],
		] as const) {
			expect(await psytogenIn(tmpdir(), ...argv)).toEqual({
				code: 2,
				stdout: "",
				stderr: line,
			});
		}
	});
});

describe("psytogen add corpus", () => {
	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	const DIMS_LINE = (value: string) =>
		`psytogen: --dims must be a whole number from 128 to 3072 (the embedding's outputDimensionality); got "${value}"\n`;

	test("usage errors, exit 2: add corpus with no module, a refused module name, an argument past the root, a --read or a --write it does not take, and --read or --write on another command", async () => {
		for (const [argv, line] of [
			[
				["add", "corpus"],
				"psytogen: add corpus needs <Module>: psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root]\n",
			],
			[
				["add", "corpus", "document"],
				'psytogen: the module name "document" must start with an upper-case letter and hold only letters and digits\n',
			],
			[
				["add", "corpus", "Document", "demo", "extra"],
				'psytogen: unexpected argument "extra"\n',
			],
			[
				["add", "corpus", "Document", "--read", "everyone"],
				'psytogen: --read must be anyone, signed-in, role:<name>, owner or agents; got "everyone"\n',
			],
			[
				["add", "corpus", "Document", "--read", "role:Staff"],
				'psytogen: the role name "Staff" must start with a lower-case letter and hold only letters and digits\n',
			],
			[
				["add", "flow", "Order.fulfil", "--read", "owner"],
				"psytogen: --read does not apply to add flow; it applies to add corpus\n",
			],
			[
				["add", "corpus", "Document", "--write", "everyone"],
				'psytogen: --write must be anyone, signed-in or role:<name>; got "everyone"\n',
			],
			[
				["add", "corpus", "Document", "--write", "owner"],
				"psytogen: --write owner is not a form of adding: every document is the person's who adds it, so it would admit whoever signed-in admits; to let each person add documents only they read, give --write signed-in --read owner\n",
			],
			[
				["add", "corpus", "Document", "--write", "agents"],
				"psytogen: --write agents is not a form of adding: no tool of an agent adds a document, and an agent's tool acts for the person it talks with; give who may add documents: anyone, signed-in or role:<name>\n",
			],
			[
				["add", "flow", "Order.fulfil", "--write", "signed-in"],
				"psytogen: --write does not apply to add flow; it applies to add corpus\n",
			],
		] as const) {
			expect(await psytogenIn(tmpdir(), ...argv)).toEqual({
				code: 2,
				stdout: "",
				stderr: line,
			});
		}
	});

	test("--dims, exit 2: not a whole number from 128 to 3072, refused naming it; on any command but add corpus, refused", async () => {
		for (const [argv, line] of [
			...["127", "3073", "768.5", "1e3"].map(
				(value) =>
					[
						["add", "corpus", "Document", "--dims", value],
						DIMS_LINE(value),
					] as const,
			),
			[["add", "corpus", "Document", "--dims=-1"], DIMS_LINE("-1")],
			[["add", "corpus", "Document", "--dims="], DIMS_LINE("")],
			[
				["add", "flow", "Order.fulfil", "--dims", "768"],
				"psytogen: --dims does not apply to add flow; it applies to add corpus\n",
			],
			[
				["trace", "Order.fulfil:1", "--dims", "768"],
				"psytogen: --dims does not apply to trace; it applies to add corpus\n",
			],
			[
				["check", ".", "--dims", "768"],
				"psytogen: --dims does not apply to check; it applies to add corpus\n",
			],
		] as const) {
			expect(await psytogenIn(tmpdir(), ...argv), argv.join(" ")).toEqual({
				code: 2,
				stdout: "",
				stderr: line,
			});
		}
	});

	test("add corpus Document with no --read and no --write on a project new wrote: exit 2, nothing written, naming both; with --read owner and no --write: exit 2, naming it; with --read owner --write signed-in: exit 0, written N · skipped N (its files, the pages' module among them, the module's repository, its read, write and follow rules and the scope its read rule gives a search, its get and follow services, each flow's follow service, its search, add, query, answerStart and benchStart services and its embedding gateway and the journal's tests among them, the two reads tests and the writes test, the corpus's own samples.ts, the starts test, the project's models provider's four files and .env.example given the model's key, and those a line was inserted into, the server's index.ts, the env module's env.ts and backend/package.json among them; the evals config new wrote skipped, as add eval skips it), the image, db:generate, db:deploy and integrated lines in the order they run, the two evals' accepts, then the install line; again, written 0 · skipped N, by hand the two accepts alone (the image already pgvector's), nothing to install, the project byte-equal; its read and write rules the forms --read and --write named, kept by the second run, which names neither", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-corpus-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			const project = join(cwd, "demo");
			const untouched = bytesUnder(project);
			expect(
				await psytogenIn(cwd, "add", "corpus", "Document", "demo"),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add corpus is refused, nothing written: add corpus needs --read <form>, who may read the corpus's documents: anyone, signed-in, role:<name>, owner or agents; there is no default; and --write <form>, who may add documents to the corpus: anyone, signed-in or role:<name>; there is no default\n",
			});
			expect(
				await psytogenIn(
					cwd,
					"add",
					"corpus",
					"Document",
					"--read",
					"owner",
					"demo",
				),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add corpus is refused, nothing written: add corpus needs --write <form>, who may add documents to the corpus: anyone, signed-in or role:<name>; there is no default\n",
			});
			expect(bytesUnder(project)).toEqual(untouched);
			const first = await psytogenIn(
				cwd,
				"add",
				"corpus",
				"Document",
				"--read",
				"owner",
				"--write",
				"signed-in",
				"demo",
			);
			expect([first.code, first.stderr]).toEqual([0, ""]);
			const lines = first.stdout.split("\n");
			expect(lines[0]).toEqual(tally("written N · skipped N"));
			const rule = readFileSync(
				join(project, "backend/src/modules/Document/rule.ts"),
				"utf8",
			);
			expect(rule).toContain(
				"export const mayRead = rule<Read>(anyOf(hasRole(ADMIN), isOwner));\n",
			);
			expect(rule).toContain("export const mayWrite = rule(signedIn);\n");
			expect(lines[1]).toBe("  vitest.evals.config.ts");
			expect(lines.slice(2, 6)).toEqual([
				"run docker compose up -d --wait to recreate the database on pgvector/pgvector:pg17-trixie (its data directory is kept)",
				"run pnpm --filter ./backend db:generate, for the models DocumentIndex and DocumentChunk written into backend/prisma/schema.prisma: the client gains their types",
				"run pnpm --filter ./backend db:deploy: their tables document_index and document_chunk are created from the two migrations written beside it (the second written by hand, the chunk table external to Prisma's migrations)",
				"the integrated run needs pgvector from now on: every test applies every migration",
			]);
			expect(lines.slice(6, 8)).toEqual([
				"run pnpm psytogen eval Document.bench --accept after pnpm install, and commit backend/src/modules/Document/evals/bench/bench.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed",
				"run pnpm psytogen eval Document.answer --accept after pnpm install, and commit backend/src/modules/Document/evals/answer/answer.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed",
			]);
			expect(lines[8]).toBe(
				"run pnpm install, to install the corpus's embedding adapter written into backend/package.json: @psytogen/model@0.0.0",
			);
			expect(lines.slice(9)).toEqual([""]);
			expect(readFileSync(join(project, "compose.yaml"), "utf8")).toContain(
				"    image: pgvector/pgvector:pg17-trixie\n",
			);
			const before = tree(project);
			const again = await psytogenIn(cwd, "add", "corpus", "Document", "demo");
			expect([again.code, again.stderr]).toEqual([0, ""]);
			const said = again.stdout.split("\n");
			expect(said[0]).toEqual(tally("written 0 · skipped N"));
			const after = said.findIndex(
				(line, at) => at > 0 && !line.startsWith("  "),
			);
			expect(after).toBeGreaterThan(1);
			expect(said.slice(after)).toEqual([
				"run pnpm psytogen eval Document.bench --accept after pnpm install, and commit backend/src/modules/Document/evals/bench/bench.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed",
				"run pnpm psytogen eval Document.answer --accept after pnpm install, and commit backend/src/modules/Document/evals/answer/answer.json: the eval holds a change written to fail, and pnpm evals fails a cell that does not pass while no result is committed",
				"",
			]);
			expect(tree(project)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});
