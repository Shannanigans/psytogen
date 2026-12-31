import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	EVAL_RUNS_DIR,
	type EvalResult,
	type EvalRunKept,
	recordedRun,
} from "@psytogen/flow";
import { describeDeviation } from "@psytogen/mapper";
import { THEME_PROPERTIES } from "@psytogen/observatory/model";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { browse, type Page } from "./chrome.support.js";
import { runPipeline } from "./pipeline.js";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "./view-reads.js";
import type { ViewServer } from "./view-server.js";

const CHROME = process.env.PSYTOGEN_CHROME ?? "";
const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };
const LAID_OUT = `/^\\d+ connectors?\\b/.test(document.querySelector(".map-status")?.textContent ?? "")`;
const CLEAN = fileURLToPath(new URL("../fixtures/clean/", import.meta.url));
const AGENTS = fileURLToPath(
	new URL("../../mapper/fixtures/agents/", import.meta.url),
);
const DIAGRAMS = fileURLToPath(
	new URL("../../mapper/fixtures/diagrams/", import.meta.url),
);
const FACTS = fileURLToPath(
	new URL("../../mapper/fixtures/facts/", import.meta.url),
);
const FACTS_TEMPLATE = fileURLToPath(
	new URL("../../generator/templates/entity/facts.ts", import.meta.url),
);

const dump = (url: string, ready: string) =>
	browse(CHROME, url, async (page) => {
		await page.until(`document.querySelector(".frame.drawn") && (${ready})`);
		return String(await page.evaluate("document.documentElement.outerHTML"));
	});

const signedIn = async (view: ViewServer) => {
	const answered: { path: string; dest: string; status: number }[] = [];
	const proxy = createServer((req, res) => {
		const out = request(
			{
				host: "127.0.0.1",
				port: view.port,
				path: req.url,
				method: req.method,
				headers: {
					...req.headers,
					host: `127.0.0.1:${view.port}`,
					cookie: `psytogen-view-${view.port}=${view.token}`,
				},
			},
			(answer) => {
				answered.push({
					path: (req.url ?? "").replace(/\?.*$/, ""),
					dest: String(req.headers["sec-fetch-dest"] ?? ""),
					status: answer.statusCode ?? 502,
				});
				res.writeHead(answer.statusCode ?? 502, answer.headers);
				answer.pipe(res);
			},
		);
		out.on("error", () => res.destroy());
		req.pipe(out);
	});
	await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
	const { port } = proxy.address() as AddressInfo;
	return {
		at: (path: string) => `http://127.0.0.1:${port}${path}`,
		answered,
		close: () =>
			new Promise<void>((done) => {
				proxy.close(() => done());
				proxy.closeAllConnections();
			}),
	};
};

const framed = (dom: string, key = "clean") => {
	expect(dom).not.toContain('role="alert"');
	expect(dom).toContain('<div class="frame drawn">');
	expect(dom).toMatch(
		new RegExp(`href="/api/${key}/theme/a-(?:dark|light)\\.css"`),
	);
};

describe.skipIf(CHROME === "")("the observatory in a browser", () => {
	let dir: string;
	let view: ViewServer;

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), "psytogen-observatory-"));
		const root = join(dir, "project");
		cpSync(CLEAN, root, { recursive: true });
		mkdirSync(join(dir, "home"));
		view = await startView({
			root,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
	}, 60_000);

	afterAll(async () => {
		await view?.close();
		rmSync(dir, { recursive: true, force: true });
	});

	test("the address psytogen view prints opens the map under the server's policy, in the frame, drawn with a theme the server read", async () => {
		const dom = await dump(view.url, "document.querySelector('svg.map .n')");
		framed(dom);
		expect(dom).toMatch(
			/<a class="side-link" aria-current="page"[^>]*href="\/clean\/map"/,
		);
		expect(dom).toContain(
			'<main class="screen map-main" aria-label="the map">',
		);
	}, 60_000);

	test("the flows screen under the server's policy, in the frame, Flows current in the sidebar: a project with no flow saying so in words, and a project's flows listed with the chosen one's diagram drawn, the top bar counting them from the screen's one `flows` read", async () => {
		const through = await signedIn(view);
		try {
			const dom = await dump(
				through.at("/clean/flows"),
				"document.querySelector('.flows-list .note-line')?.textContent.includes('declares')",
			);
			framed(dom);
			expect(dom).toMatch(
				/<a class="side-link" aria-current="page"[^>]*href="\/clean\/flows"/,
			);
			expect(dom).toContain("This project declares no flow.");
			expect(
				through.answered.filter((a) => a.path === "/api/clean/events"),
			).toHaveLength(1);
		} finally {
			await through.close();
		}
		const project = join(dir, "agents");
		cpSync(AGENTS, project, { recursive: true });
		const flows = join(project, "backend/src/modules/Support/flows");
		const agent = readFileSync(join(flows, "agent.ts"), "utf8");
		writeFileSync(
			join(flows, "agent.ts"),
			`import { from1 } from "./agent.from-1.ts";\n${agent.replace('version: "1",', 'version: "2",\n\t\t\t\tmigrations: { "1": from1 },')}`,
		);
		writeFileSync(
			join(flows, "agent.from-1.ts"),
			'import { migration } from "@psytogen/flow";\n\nexport const from1 = migration();\n',
		);
		const agents = await startView({
			root: join(project, "backend"),
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
		const there = await signedIn(agents);
		try {
			const dom = await dump(
				there.at("/agents/flows/Support.agent"),
				"document.querySelector('svg.fd-svg .k-ask') && document.querySelector('header.top .ro[title=\"the flows the map reads\"]')",
			);
			framed(dom, "agents");
			expect(dom).toContain(
				'<span class="label">Flows</span><span class="val">4</span>',
			);
			expect(
				there.answered.filter((a) => a.path === "/api/agents/flows"),
			).toHaveLength(1);
			expect(
				[...dom.matchAll(/<button[^>]*class="row flow-cols[^"]*"[^>]*>/g)]
					.length,
			).toBe(4);
			expect(dom).toMatch(
				/<button[^>]*class="row flow-cols sel"[^>]*>(?:(?!<\/button>).)*Support\.agent/s,
			);
			expect(dom).toMatch(
				/<svg[^>]*class="fd-svg"[^>]*aria-label="Support\.agent, its steps and waits"/,
			);
			expect(dom.replace(/<!-- -->/g, "")).toContain(
				'<span class="label">version 1</span><span>with no transform (a dry run checks its input)</span>',
			);
			expect(dom).toContain(
				'<span class="label">id</span><span class="cut" title="Schema.String">Schema.String</span>',
			);
			const card = `svg.map g.n[data-id="flow:Support.Support.agent"]`;
			const said = await browse(
				CHROME,
				there.at("/agents/map"),
				async (page) => {
					await page.until(
						`document.querySelector(".frame.drawn") && ${LAID_OUT} && document.querySelector('${card}')`,
					);
					await page.click(card);
					await page.until(
						`document.querySelector("aside.map-panel .bigname")?.textContent === "Support.agent"`,
					);
					return page.evaluate(
						`document.querySelector("aside.map-panel").innerHTML`,
					);
				},
			);
			expect(said).toContain(
				'<span class="cut" title="{ id: Schema.String }">{ id: Schema.String }</span>',
			);
			expect(said).toContain(
				'<span class="label">migrates from</span><span>1 with no transform (a dry run checks its input)</span>',
			);
		} finally {
			await there.close();
			await agents.close();
		}
	}, 60_000);

	test("g i opens Instances, which on a project whose code states no journal says so in the header's words and draws no pane of the running system; a key bar too narrow for its entries hides its acts last", async () => {
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(`document.querySelector("svg.map .n") !== null`);
			await page.press("g");
			await page.press("i");
			await page.until(
				`document.querySelector(".instances-screen.run-away .note-line .v")?.textContent === "no journal"`,
			);
			return {
				path: await page.evaluate("location.pathname"),
				current: await page.evaluate(
					`document.querySelector('.sidebar a[aria-current="page"]')?.getAttribute("aria-label")`,
				),
				header: await page.evaluate(
					`[...document.querySelectorAll("header.top .ro")].map((r) => r.textContent).find((t) => t.startsWith("Database"))`,
				),
				panes: await page.evaluate(
					`document.querySelectorAll(".run-strip, .run-table, .run-coming, .run-latest").length`,
				),
				narrow: await (async () => {
					const bar = `[...document.querySelectorAll("footer.keybar .grp")].map((g) => (g.classList.contains("act") ? "act " : "") + (g.hidden ? "hidden" : "shown"))`;
					await page.size(1000, 720);
					await page.until(`${bar}.includes("hidden")`);
					return [...new Set((await page.evaluate(bar)) as string[])].sort();
				})(),
			};
		});
		expect(seen).toEqual({
			path: "/clean/instances",
			current: "Instances",
			header: "Databaseno journal",
			panes: 0,
			narrow: ["act shown", "hidden", "shown"],
		});
	}, 60_000);

	test("the sidebar holds the screens, expanded with no choice made only 1440 wide and above; \\ and its button each turn it and the choice outlives a reload; a top bar too narrow hides its readouts whole, from the right, none cut, and one in red after every calm one", async () => {
		const state = `[document.querySelector(".side-toggle")?.getAttribute("aria-expanded"), localStorage.getItem("obs.sidebar")].join(" ")`;
		const seen = await browse(CHROME, view.url, async (page) => {
			const drawn = `document.querySelector("svg.map .n") !== null && document.querySelector(".frame.drawn .side-toggle") !== null && [...document.querySelectorAll("header.top .readouts > .ro")].some((r) => r.textContent.startsWith("Database"))`;
			await page.until(drawn);
			const first = await page.evaluate(state);
			const wide = await page.evaluate(
				`matchMedia("(min-width: 1440px)").matches`,
			);
			const other = first === "true " ? "false" : "true";
			await page.press("\\");
			await page.until(`${state}.startsWith(${JSON.stringify(other)})`);
			const pressed = await page.evaluate(state);
			await page.evaluate("window.unloaded = false; location.reload()");
			await page.until(`window.unloaded === undefined && ${drawn}`);
			const reloaded = await page.evaluate(state);
			await page.evaluate(`document.querySelector(".side-toggle").click()`);
			const clicked = await page.evaluate(state);
			await page.evaluate(
				`document.querySelector("header.top").style.width = "400px"`,
			);
			await page.until(
				`document.querySelector("header.top .readouts > .ro[hidden]") !== null`,
			);
			const bar = await page.evaluate(`JSON.stringify((() => {
				const all = [...document.querySelectorAll("header.top .readouts > .ro")];
				const hidden = all.map((r) => r.hidden);
				return {
					rightmost: hidden.every((h, i) => !h || hidden.slice(i).every(Boolean)),
					cut: all.filter((r) => !r.hidden && [r, ...r.children].some((x) => x.scrollWidth > x.clientWidth + 1)).length,
				};
			})())`);
			const red = await page.evaluate(`(async () => {
				const box = document.querySelector("header.top .readouts");
				const all = [...box.querySelectorAll(":scope > .ro")];
				const last = all.at(-1);
				last.hidden = false;
				const room = Math.ceil(last.getBoundingClientRect().width) + 1;
				last.classList.add("warn");
				box.style.flex = "none";
				box.style.width = room + "px";
				await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
				return [all.length > 1, !last.hidden, all.slice(0, -1).every((r) => r.hidden)].join(" ");
			})()`);
			return {
				first,
				wide,
				pressed,
				reloaded,
				clicked,
				bar: JSON.parse(String(bar)),
				red,
				links: await page.evaluate(
					`[...document.querySelectorAll(".sidebar nav a")].map((a) => a.getAttribute("aria-label") + " " + a.dataset.key).join(", ")`,
				),
			};
		});
		const was = seen.wide ? "true" : "false";
		const now = seen.wide ? "false" : "true";
		expect(seen).toEqual({
			first: `${was} `,
			wide: seen.wide,
			pressed: `${now} ${now === "true" ? "expanded" : "collapsed"}`,
			reloaded: `${now} ${now === "true" ? "expanded" : "collapsed"}`,
			clicked: `${was} ${was === "true" ? "expanded" : "collapsed"}`,
			bar: { rightmost: true, cut: 0 },
			red: "true true true",
			links:
				"Map g m, Flows g f, Instances g i, Agents g a, Users g u, Evals g e, Settings g s",
		});
	}, 60_000);

	test("Settings › Appearance lists Psytogen's themes and the three places under the server's policy, the frame's stylesheet and A's theme each loaded as a stylesheet", async () => {
		const through = await signedIn(view);
		try {
			const dom = await dump(
				through.at("/clean/settings"),
				"document.querySelector('button.theme-row')",
			);
			framed(dom);
			expect(dom).toContain('<h2 class="title">Appearance</h2>');
			expect(
				[
					...dom.matchAll(
						/<button[^>]*class="pick theme-row[^>]*>.*?<span class="v">([^<]*)<\/span>/g,
					),
				].map(([, name]) => name),
			).toEqual(["A", "B"]);
			expect(
				[
					...dom.matchAll(
						/<div class="row dir-row"><span class="dimv">([^<]*)<\/span>/g,
					),
				].map(([, from]) => from),
			).toEqual(["Psytogen", "you", "this project"]);
			const styles = through.answered
				.filter((a) => a.dest === "style" && a.status === 200)
				.map((a) => a.path);
			expect(styles).toContainEqual(
				expect.stringMatching(/^\/_assets\/[^/]+\.css$/),
			);
			expect(styles).toContainEqual(
				expect.stringMatching(/^\/api\/clean\/theme\/a-(?:dark|light)\.css$/),
			);
		} finally {
			await through.close();
		}
	}, 60_000);

	test("the map loads with every module's lane drawn in bands; b lays out the rings and only then, and draws every lane there; each card's label inside its card in the theme's fonts; n pressed three times at once, light, dark, then system, leaves each theme layer its newest link alone, the system's; the small text hidden at the widest zoom; the page opened again reads the rings alone", async () => {
		const lanes = `[...document.querySelectorAll("svg.map .lane-name")].map((t) => t.textContent).sort()`;
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(LAID_OUT);
			const asked = `performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/api/clean/map/")).filter((p, i, all) => all.indexOf(p) === i)`;
			const before = await page.evaluate(asked);
			const modules = await page.evaluate(
				`fetch("/api/clean/map/bands").then((r) => r.json()).then((a) => a.model.lanes.filter((l) => l.kind === "module").map((l) => l.title).sort())`,
			);
			const bands = await page.evaluate(lanes);
			await page.press("b");
			await page.until(
				`document.querySelector('.map-tools [aria-pressed="true"]')?.textContent === "Rings" && document.querySelector("svg.map .ring-label") !== null && ${LAID_OUT}`,
			);
			const rings = await page.evaluate(lanes);
			const overflow = await page.evaluate(
				`[...document.querySelectorAll("svg.map .n")].filter((g) => { const r = g.querySelector(".cb").getBBox(); const t = g.querySelector(".cl").getBBox(); return t.x + t.width > r.x + r.width + 0.5; }).length`,
			);
			await page.press("n");
			await page.press("n");
			await page.press("n");
			const links = `[...document.querySelectorAll("link[data-look]")].map((l) => [l.dataset.look, new URL(l.href).pathname])`;
			const system = `(matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")`;
			await page.until(
				`(() => { const l = ${links}; return document.querySelector("button.mode")?.getAttribute("aria-label") === "Theme: system (currently " + ${system} + ")" && l.length === 2 && l.every(([, p]) => p.endsWith("/a-" + ${system} + ".css")); })()`,
			);
			for (let i = 0; i < 12; i++) await page.press("-");
			await page.until(`document.querySelector("svg.map.lod-far") !== null`);
			const far = await page.evaluate(
				`getComputedStyle(document.querySelector("svg.map .n .cl")).visibility`,
			);
			const after = await page.evaluate(asked);
			await page.evaluate("window.left = true; location.reload()");
			await page.until(
				`window.left === undefined && document.querySelector("svg.map .ring-label") !== null && ${LAID_OUT}`,
			);
			return {
				modules,
				bands,
				before,
				rings,
				after,
				overflow,
				far,
				again: await page.evaluate(asked),
			};
		});
		expect(seen).toEqual({
			modules: expect.arrayContaining([expect.any(String)]),
			bands: seen.modules,
			before: ["/api/clean/map/bands", "/api/clean/map/bands/rounded"],
			rings: seen.modules,
			after: [
				"/api/clean/map/bands",
				"/api/clean/map/bands/rounded",
				"/api/clean/map/rings",
				"/api/clean/map/rings/rounded",
			],
			overflow: 0,
			far: "hidden",
			again: ["/api/clean/map/rings", "/api/clean/map/rings/rounded"],
		});
	}, 60_000);
	test("a provider is a card of the Platform lane, its purpose on hover and never drawn on the map, and selected its panel is headed Provider and says the purpose as a service's description", async () => {
		const root = join(dir, "platform");
		cpSync(CLEAN, root, { recursive: true });
		mkdirSync(join(root, "providers/db"), { recursive: true });
		writeFileSync(
			join(root, "providers/db/module.ts"),
			'export const db = { kind: "module", name: "Db", path: "providers/db", layer: "providers", purpose: "Opens the orders\' database.", pages: [], tables: [] };\n',
		);
		writeFileSync(
			join(root, "providers/db/index.ts"),
			"export const db = 1;\n",
		);
		writeFileSync(
			join(root, "psytogen.ts"),
			`${readFileSync(join(root, "psytogen.ts"), "utf8").replace('["modules/orders"]', '["modules/orders", "providers/db"]')}\nexport const providers = { kind: "layer", name: "providers", mayImport: [] };\n`,
		);
		const own = await startView({
			root,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
		try {
			const seen = await browse(CHROME, own.url, async (page) => {
				const card = `document.querySelector('svg.map g.n[data-id="provider:Db"]')`;
				await page.until(`document.querySelector(".frame.drawn") && ${card}`);
				const drawn = await page.evaluate(
					`[[...document.querySelectorAll("svg.map text")].some((t) => t.textContent.includes("database")), ${card}.querySelector("title").textContent, [...document.querySelectorAll("svg.map .lane-title, svg.map text.client-title")].map((t) => t.textContent).join("|")]`,
				);
				for (const key of ["/", "D", "b", "Enter"]) await page.press(key);
				await page.until(
					`document.querySelector("aside.map-panel .pane-head .title")?.textContent === "Provider"`,
				);
				const panel = await page.evaluate(
					`[document.querySelector("aside.map-panel .pane-head .meta")?.textContent, document.querySelector("aside.map-panel .desc")?.textContent]`,
				);
				return { drawn, panel };
			});
			expect(seen).toEqual({
				drawn: [
					false,
					"Provider · Db: Opens the orders' database.",
					"Platform",
				],
				panel: ["Platform", "Opens the orders' database."],
			});
		} finally {
			await own.close();
		}
	}, 60_000);

	test("the panel with nothing selected lists the configuration, each value a row with its words; a card selected dims the lanes and groups holding nothing it lights, its own lane's name and group's box left whole", async () => {
		const root = join(dir, "configuration");
		cpSync(FACTS, root, { recursive: true });
		const env = join(root, "backend/src/providers/env");
		mkdirSync(env, { recursive: true });
		writeFileSync(
			join(env, "module.ts"),
			'export const env = { kind: "module", name: "Env", path: "backend/src/providers/env", layer: "providers", purpose: "Reads the settings.", pages: [], tables: [] };\n',
		);
		writeFileSync(
			join(env, "env.ts"),
			'import { Config } from "effect";\n\nexport const PORT = Config.Number("PORT");\n\nexport const TOKEN = Config.Redacted("TOKEN");\n',
		);
		const declaration = join(root, "backend/psytogen.ts");
		writeFileSync(
			declaration,
			`${readFileSync(declaration, "utf8").replace('"backend/src/modules/Stock",', '"backend/src/modules/Stock",\n\t"backend/src/providers/env",')}\nexport const providers = { kind: "layer", name: "providers", mayImport: [] };\n`,
		);
		const own = await startView({
			root,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
		try {
			const seen = await browse(CHROME, own.url, async (page) => {
				const card = `svg.map g.n[data-id="entity:Order.Order"]`;
				await page.until(
					`document.querySelector(".frame.drawn") && ${LAID_OUT} && document.querySelector('${card}')`,
				);
				const configuration = await page.evaluate(
					`[...document.querySelectorAll("aside.map-panel .sect")].filter((s) => s.querySelector(".label")?.firstChild?.textContent === "Configuration").map((s) => [...s.querySelectorAll(".kv-grid > span")].map((e) => e.textContent))`,
				);
				const dimmed = () =>
					page.evaluate(
						`[...document.querySelectorAll("svg.map text.lane-name, svg.map text.client-title, svg.map .box")].filter((e) => e.closest(".dim") !== null).length`,
					);
				const before = await dimmed();
				await page.click(card);
				await page.until(
					`document.querySelector("aside.map-panel .bigname")?.textContent === "Order.Order"`,
				);
				const titles = await page.evaluate(
					`[...document.querySelectorAll("svg.map text.lane-name, svg.map text.client-title")].map((t) => [t.textContent, t.closest(".dim") !== null])`,
				);
				return { configuration, before, titles };
			});
			expect(seen).toEqual({
				configuration: [
					["PORT", "read by no part", "TOKEN", "secret · read by no part"],
				],
				before: 0,
				titles: [
					["Platform", true],
					["Order", false],
					["Stock", true],
				],
			});
		} finally {
			await own.close();
		}
	}, 60_000);

	test("an entity's card is tagged entity, and selected its panel lists its facts, each with its version and its fields as a table's columns; one whose facts were not read lists none", async () => {
		const root = join(dir, "facts");
		cpSync(FACTS, root, { recursive: true });
		writeFileSync(
			join(root, "backend/src/modules/Order/facts.ts"),
			readFileSync(FACTS_TEMPLATE, "utf8").split("{{Name}}").join("Order"),
		);
		const own = await startView({
			root,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
		try {
			const seen = await browse(CHROME, own.url, async (page) => {
				const card = (name: string) =>
					`svg.map g.n[data-id="entity:${name}.${name}"]`;
				await page.until(
					`document.querySelector(".frame.drawn") && ${LAID_OUT} && document.querySelector('${card("Order")}')`,
				);
				const tags = await page.evaluate(
					`["Order", "Stock"].map((n) => document.querySelector(\`svg.map g.n[data-id="entity:\${n}.\${n}"] text.ct\`)?.textContent)`,
				);
				const panel = async (name: string) => {
					await page.click(card(name));
					await page.until(
						`document.querySelector("aside.map-panel .bigname")?.textContent === "${name}.${name}"`,
					);
					return page.evaluate(
						`[document.querySelector("aside.map-panel .pane-head .title").textContent, [...document.querySelectorAll("aside.map-panel .sect")].filter((s) => s.querySelector(".label")?.firstChild?.textContent === "Facts").map((s) => [...s.children].slice(1).map((e) => e.classList.contains("fact-head") ? [e.firstChild.textContent, e.querySelector(".tg").textContent] : [...e.children].map((c) => c.textContent)))]`,
					);
				};
				return {
					tags,
					order: await panel("Order"),
					stock: await panel("Stock"),
				};
			});
			expect(seen).toEqual({
				tags: ["entity", "entity"],
				order: [
					"Entity",
					[
						[
							["OrderCreated", "version 1"],
							[
								"id",
								"Schema.String",
								"by",
								"Schema.String? · names the person",
							],
						],
					],
				],
				stock: ["Entity", []],
			});
		} finally {
			await own.close();
		}
	}, 60_000);

	test("the map's top bar says what check says before its coverage figure, a tree check passes drawing no deviation's mark and no c; v draws coverage over the map with its panel and presses the header's coverage figure, d the changes against the main branch in their place, each said in words where the tree holds no main branch", async () => {
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(`document.querySelector("svg.map .n") !== null`);
			await page.until(
				`[...document.querySelectorAll(".top .readouts .ro")].map((r) => r.textContent).slice(0, 2).join(" | ").startsWith("Checkpasses | Coverage")`,
			);
			await page.press("v");
			await page.until(
				`document.querySelectorAll(".map-cov .cov-fig").length === 3 && document.querySelector(".cov-tag") !== null && document.querySelector('.chip.overlay[aria-pressed="true"]')?.textContent.includes("Coverage") && /^Coverage\\d+ of \\d+ files$/.test(document.querySelector('.top button.ro-act[aria-pressed="true"]')?.textContent ?? "")`,
			);
			const marked = await page.evaluate(
				`document.querySelectorAll("svg.map .deviates, [data-key='c']").length + (document.querySelector("footer.keybar").textContent.includes("check") ? 1 : 0)`,
			);
			const coverage = String(
				await page.evaluate(`document.querySelector(".map-cov").textContent`),
			);
			await page.press("d");
			await page.until(
				`document.querySelector(".map-cov") === null && document.querySelector(".map-changes .note-line")?.textContent.includes("no main branch")`,
			);
			return { marked, coverage };
		});
		expect(seen.marked).toBe(0);
		expect(seen.coverage).toContain("Covered, as check counts it");
		expect(seen.coverage).not.toContain('role="alert"');
	}, 120_000);
	test("w opens the worktrees over the screen, said in words where the tree is in no repository, and w closes it", async () => {
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(`document.querySelector("svg.map .n") !== null`);
			await page.press("w");
			await page.until(
				`document.querySelector('.worktrees .note-line')?.textContent.includes("not inside a git repository")`,
			);
			const said = String(
				await page.evaluate(`document.querySelector(".worktrees").textContent`),
			);
			await page.press("w");
			await page.until(`document.querySelector(".worktrees") === null`);
			return said;
		});
		expect(seen).toContain("0 worktrees of clean");
	}, 60_000);
	test("⌘K and ctrl K open the palette on every screen and esc closes it; a card's name typed and enter go to the Map with that card selected", async () => {
		const palette = `document.querySelector('.canopy.palette input[aria-label="go to"]')`;
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(`document.querySelector("svg.map .n") !== null`);
			const opened: string[] = [];
			const screens: [string[], string][] = [
				[[], "/clean/map"],
				[["g", "f"], "/clean/flows"],
				[["g", "i"], "/clean/instances"],
				[["g", "e"], "/clean/evals"],
				[["g", "s"], "/clean/settings"],
			];
			for (const [i, [keys, path]] of screens.entries()) {
				for (const key of keys) await page.press(key);
				await page.until(`location.pathname === "${path}"`);
				await page.evaluate(
					`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ${i % 2 === 0 ? "metaKey" : "ctrlKey"}: true, bubbles: true }))`,
				);
				await page.until(
					`document.activeElement === ${palette} && document.querySelectorAll(".canopy.palette .item").length > 0`,
				);
				opened.push(path);
				await page.press("Escape");
				await page.until(`${palette} === null`);
			}
			await page.evaluate(
				`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }))`,
			);
			await page.until(`document.activeElement === ${palette}`);
			for (const key of "orders.list") await page.press(key);
			await page.until(
				`document.querySelector(".canopy.palette .item.sel")?.textContent.includes("orders.list")`,
			);
			await page.press("Enter");
			await page.until(
				`location.pathname === "/clean/map" && document.querySelector("aside.map-panel .bigname")?.textContent === "orders.list"`,
			);
			return opened;
		});
		expect(seen).toEqual([
			"/clean/map",
			"/clean/flows",
			"/clean/instances",
			"/clean/evals",
			"/clean/settings",
		]);
	}, 120_000);
});

describe.skipIf(CHROME === "")("the diagrams fixture in a browser", () => {
	let dir: string;
	let view: ViewServer;

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), "psytogen-observatory-evals-"));
		mkdirSync(join(dir, "home"));
		view = await startView({
			root: DIAGRAMS,
			options: {},
			page: OBSERVATORY_PAGE,
			home: join(dir, "home"),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: 0,
			watch: () => ({ close: () => undefined }),
		});
	}, 60_000);

	afterAll(async () => {
		await view?.close();
		rmSync(dir, { recursive: true, force: true });
	});

	test("an eval's address opens Evals, current in the sidebar: the eval listed by its committed passes and its result's commit and age as git reads them, its cases with the committed result, and its recorded history with the case's cut", async () => {
		const through = await signedIn(view);
		try {
			const dom = await dump(
				through.at("/diagrams/evals/Order.fulfil"),
				"document.querySelectorAll('.hist .eval-facts').length > 6",
			);
			framed(dom, "diagrams");
			expect(dom).toMatch(
				/<a class="side-link" aria-current="page"[^>]*href="\/diagrams\/evals"/,
			);
			expect(dom).toContain('<main class="screen evals-screen"');
			expect(dom).toContain("2 of 4 pass");
			const age =
				"[0-9a-f]{7,} · (?:just now|yesterday|\\d+ (?:minute|hour|day|week|month|year)s? ago)";
			expect(dom).toMatch(new RegExp(`committed ${age}`));
			expect(dom).toMatch(
				new RegExp(
					`<div class="gc committed">committed<span class="sub">${age}`,
				),
			);
			expect(dom).toContain("Order.fulfil:Order-1");
			expect(dom).toContain("point after-start: replayed from here");
			expect(dom).toContain("2 facts differ");
			expect(
				through.answered.filter((a) => a.path.startsWith("/api/diagrams/eval")),
			).not.toContainEqual(expect.objectContaining({ status: 400 }));
		} finally {
			await through.close();
		}
	}, 60_000);

	test("the map opened at 1280x720 and 1440x800, in bands and in rings, the sidebar collapsed and open, draws no card or text under its tools and no band's name across the pane's left edge; at 1280x720 in bands it opens at 55%", async () => {
		const measured = `(() => {
			const pane = document.querySelector("section.map-view").getBoundingClientRect();
			const tools = document.querySelector(".map-tools").getBoundingClientRect().bottom;
			const shown = [...document.querySelectorAll("svg.map g.n .cb, svg.map text")].filter((e) => getComputedStyle(e).visibility !== "hidden" && (e.tagName !== "text" || e.textContent.trim() !== "")).map((e) => [e, e.getBoundingClientRect()]);
			const meets = (b) => b.right > pane.left + 0.5 && b.left < pane.right - 0.5;
			return [
				document.querySelector(".map-tools .zoomro").textContent,
				shown.filter(([, b]) => meets(b) && b.bottom > pane.top + 0.5 && b.top < tools - 0.5).length,
				shown.filter(([e, b]) => /band-|ring-/.test(e.getAttribute("class")) && b.left < pane.left - 0.5 && b.right > pane.left + 0.5).length,
			].join(" ");
		})()`;
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(LAID_OUT);
			const opened: string[] = [];
			for (const [w, h] of [
				[1280, 720],
				[1440, 800],
			] as const)
				for (const arrangement of ["bands", "rings"]) {
					await page.size(w, h);
					await page.evaluate(
						`window.left = true; localStorage.setItem("obs.arrangement", "${arrangement}"); location.reload()`,
					);
					await page.until(
						`window.left === undefined && document.querySelector('.map-tools [aria-pressed="true"]')?.textContent === "${arrangement === "bands" ? "Bands" : "Rings"}" && ${LAID_OUT}`,
					);
					opened.push(`${w} ${arrangement} ${await page.evaluate(measured)}`);
				}
			return opened;
		});
		expect(seen.map((s) => s.replace(/ \d+% /, " "))).toEqual([
			"1280 bands 0 0",
			"1280 rings 0 0",
			"1440 bands 0 0",
			"1440 rings 0 0",
		]);
		expect(seen[0]).toMatch(/^1280 bands 55% /);
	}, 120_000);

	test("the top bar's Check counts the deviations check reports and is the button c presses, c in the key bar: the Check panel lists each in check's words and order, those placed on the map marked there in bands and in rings, and one chosen selects its card, its edge still red beside the selection's reticle and its panel saying it in red", async () => {
		const said = (await runPipeline(DIAGRAMS, {})).output.report.deviations.map(
			describeDeviation,
		);
		const marks = `[document.querySelectorAll("svg.map g.n.deviates").length, document.querySelectorAll("svg.map .lane-mark.deviates").length]`;
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(LAID_OUT);
			await page.until(
				`document.querySelector(".top .readouts .ro")?.textContent.startsWith("Check${said.length} deviations")`,
			);
			const button = await page.evaluate(
				`document.querySelector(".top .readouts .ro").matches('button.ro-act[data-key="c"]') && document.querySelector("footer.keybar").textContent.includes("check")`,
			);
			const bands = (await page.evaluate(marks)) as number[];
			const [at, id, cards, titles] = (await page.evaluate(
				`fetch("/api/diagrams/map/bands").then((r) => r.json()).then(({ model }) => { const on = (kinds) => new Set(model.deviations.filter((d) => kinds.includes(d.at.kind)).map((d) => d.at.id)).size; const at = model.deviations.findIndex((d) => d.at.kind === "card"); return [at, model.deviations[at].at.id, on(["card"]), on(["lane", "group"])]; })`,
			)) as [number, string, number, number];
			await page.press("c");
			await page.until(
				`document.querySelectorAll(".map-check .lnk").length === ${said.length}`,
			);
			const rows = (await page.evaluate(
				`[...document.querySelectorAll(".map-check .lnk")].map((b) => b.children[1].firstChild.textContent)`,
			)) as string[];
			await page.evaluate(
				`document.querySelectorAll(".map-check .lnk")[${at}].click()`,
			);
			await page.until(
				`document.querySelector("svg.map g.n.sel")?.dataset.id === ${JSON.stringify(id)} && document.querySelector("aside.map-panel .note-line.deviates") !== null`,
			);
			const chosen = await page.evaluate(
				`[...document.querySelectorAll("aside.map-panel .note-line.deviates")].map((d) => d.textContent)`,
			);
			const edges = await page.evaluate(
				`[getComputedStyle(document.querySelector("svg.map g.n.sel .cb")).stroke, getComputedStyle(document.querySelector("svg.map g.n.deviates:not(.sel) .cb")).stroke, getComputedStyle(document.querySelector("svg.map g.n.sel .ret")).opacity]`,
			);
			await page.press("b");
			await page.until(
				`document.querySelector("svg.map .ring-label") !== null && ${LAID_OUT}`,
			);
			return {
				button,
				bands,
				placed: [cards, titles],
				rows,
				chosen,
				edges,
				rings: await page.evaluate(marks),
				line: rows[at],
			};
		});
		expect(seen.button).toBe(true);
		expect(seen.rows).toEqual(said);
		expect(seen.chosen).toContain(seen.line);
		expect(seen.bands).toEqual(seen.placed);
		expect(seen.placed[0]).toBeGreaterThan(0);
		expect(seen.placed[1]).toBeGreaterThan(0);
		expect(seen.rings).toEqual(seen.bands);
		const [selected, deviating, reticle] = seen.edges as string[];
		expect([selected, reticle]).toEqual([deviating, "1"]);
	}, 120_000);

	test("t selects the store: its panel heads it, every table card lit and every relation drawn, each a column holds dotted and each a key holds solid; t again lets it go", async () => {
		const seen = await browse(CHROME, view.url, async (page) => {
			await page.until(`document.querySelector(".frame.drawn") && ${LAID_OUT}`);
			const shown = `[document.querySelectorAll("svg.map g.n.k-table.reach").length, document.querySelectorAll("svg.map .edges.glow path.e.k-relation.hot").length, document.querySelectorAll("svg.map .edges.glow path.e.k-relation.held.hot").length]`;
			const before = await page.evaluate(shown);
			const keybar = await page.evaluate(
				`document.querySelector("footer.keybar").textContent.includes("ttables")`,
			);
			const model = (await page.evaluate(
				`fetch("/api/diagrams/map/bands").then((r) => r.json()).then(({ model }) => [model.stores[0].tables.length, model.connectors.filter((c) => c.kind === "relation").length, model.connectors.filter((c) => c.held).length])`,
			)) as number[];
			await page.press("t");
			await page.until(
				`document.querySelector("aside.map-panel .pane-head .title")?.textContent === "Store" && ${shown}.join() === ${JSON.stringify(model.join())}`,
			);
			const dashes = await page.evaluate(
				`[...document.querySelectorAll("svg.map .edges.glow path.e.k-relation.hot")].map((p) => [p.classList.contains("held"), getComputedStyle(p).strokeDasharray])`,
			);
			await page.press("t");
			await page.until(
				`document.querySelector("aside.map-panel .pane-head .meta")?.textContent === "nothing" && ${shown}.join() === "0,0,0"`,
			);
			return { before, keybar, model, dashes };
		});
		const [tables, relations, held] = seen.model as number[];
		expect(seen.keybar).toBe(true);
		expect(seen.before).toEqual([0, 0, 0]);
		expect(tables).toBeGreaterThan(0);
		expect(held).toBeGreaterThan(0);
		expect(relations).toBeGreaterThan(held as number);
		const dashes = seen.dashes as [boolean, string][];
		expect(dashes).toHaveLength(relations as number);
		expect(
			dashes.filter(([dotted, dash]) => dotted !== (dash !== "none")),
		).toEqual([]);
	}, 120_000);
});

describe.skipIf(CHROME === "")(
	"a direction character in a project's text, in a browser",
	() => {
		const RLO = String.fromCodePoint(0x202e);
		const NAME = `orders.${RLO}${String.fromCodePoint(0x2066)}${RLO}${String.fromCodePoint(0x2066)}tsil`;
		let dir: string;
		let view: ViewServer;

		beforeAll(async () => {
			dir = mkdtempSync(join(tmpdir(), "psytogen-observatory-direction-"));
			const root = join(dir, "project");
			cpSync(CLEAN, root, { recursive: true });
			const surfaces = join(root, "modules/orders/surfaces.ts");
			writeFileSync(
				surfaces,
				readFileSync(surfaces, "utf8").replace("orders.list", NAME),
			);
			mkdirSync(join(dir, "home"));
			view = await startView({
				root,
				options: {},
				page: OBSERVATORY_PAGE,
				home: join(dir, "home"),
				psytogen: OBSERVATORY_THEMES,
				properties: THEME_PROPERTIES,
				port: 0,
				watch: () => ({ close: () => undefined }),
			});
		}, 60_000);

		afterAll(async () => {
			await view?.close();
			rmSync(dir, { recursive: true, force: true });
		});

		test("a card's name holding U+202E is drawn with its code point in the muted tone, inside its card; the palette's query keeps the character as it is, and its choice, the card's id, selects the card", async () => {
			const seen = await browse(CHROME, view.url, async (page) => {
				await page.until(LAID_OUT);
				const card = `[...document.querySelectorAll("svg.map g.n")].find((g) => g.querySelector(".cl")?.textContent.startsWith("orders."))`;
				await page.until(
					`(() => { const r = ${card}.querySelector(".cb").getBBox(); const t = ${card}.querySelector(".cl").getBBox(); return t.x + t.width <= r.x + r.width + 0.5; })()`,
				);
				const label = await page.evaluate(
					`JSON.stringify([${card}.querySelector(".cl").textContent, ${card}.querySelector(".cl tspan.direction")?.textContent])`,
				);
				const raw = await page.evaluate(
					`/[\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/.test(document.body.innerText)`,
				);
				await page.evaluate(
					`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }))`,
				);
				const palette = `document.querySelector('.canopy.palette input[aria-label="go to"]')`;
				await page.until(`document.activeElement === ${palette}`);
				for (const key of `orders.${RLO}`) await page.press(key);
				await page.until(
					`document.querySelector(".canopy.palette .item.sel")?.textContent.includes("orders.⟨U+202E⟩")`,
				);
				const query = await page.evaluate(`${palette}.value`);
				await page.press("Enter");
				await page.until(
					`document.querySelector("aside.map-panel .bigname")?.textContent === "orders.⟨U+202E⟩⟨U+2066⟩⟨U+202E⟩⟨U+2066⟩tsil"`,
				);
				return { label: JSON.parse(String(label)), raw, query };
			});
			expect(seen.label[0]).toMatch(/^orders\.⟨U\+202E⟩/);
			expect(seen.label[1]).toBe("⟨U+202E⟩");
			expect(seen.raw).toBe(false);
			expect(seen.query).toBe(`orders.${RLO}`);
		}, 120_000);
	},
);

describe.skipIf(CHROME === "")(
	"an eval with no committed result, accepted in a browser",
	() => {
		const EVAL_DIR = "backend/src/modules/Order/evals/fulfil";
		let dir: string;
		let root: string;
		let view: ViewServer;

		beforeAll(async () => {
			dir = mkdtempSync(join(tmpdir(), "psytogen-observatory-accept-"));
			root = join(dir, "project");
			cpSync(DIAGRAMS, root, { recursive: true });
			rmSync(join(root, EVAL_DIR, "fulfil.json"));
			mkdirSync(join(dir, "home"));
			view = await startView({
				root,
				options: {},
				page: OBSERVATORY_PAGE,
				home: join(dir, "home"),
				psytogen: OBSERVATORY_THEMES,
				properties: THEME_PROPERTIES,
				port: 0,
				watch: () => ({ close: () => undefined }),
			});
		}, 60_000);

		afterAll(async () => {
			await view?.close();
			rmSync(dir, { recursive: true, force: true });
		});

		test("A never accepts in silence: with no run here, or the committed column chosen, it asks nothing and the head says why until the next act; a finished run chosen is accepted into the committed result as --accept-run writes it, and the list, mapped again by the act with no watcher, no longer says no accepted result", async () => {
			const head = `document.querySelector(".eval-head .eval-asked.refused")?.textContent ?? ""`;
			const accept = `[...document.querySelectorAll(".eval-head .acts button")].find((b) => b.textContent.includes("accept this run"))`;
			const ready = `document.querySelector(".frame.drawn") && document.querySelector(".eval-head") && [...document.querySelectorAll(".eval-row .st")].some((s) => s.textContent === "no accepted result")`;
			const evals = async (page: Page) => {
				await page.until(LAID_OUT);
				await page.press("g");
				await page.press("e");
				await page.until(ready);
			};
			const none = await browse(CHROME, view.url, async (page) => {
				await evals(page);
				const disabled = await page.evaluate(`${accept}.disabled`);
				await page.evaluate(`${accept}.click()`);
				await page.until(`(${head}) !== ""`);
				return { disabled, said: await page.evaluate(head) };
			});
			expect(none.disabled).toBe(false);
			expect(none.said).toBe(
				"nothing accepted: Order.fulfil has no run here to accept; R runs a cell, then → chooses its run and A accepts it",
			);
			const ran = await Effect.runPromise(
				recordedRun(
					join(root, EVAL_RUNS_DIR),
					{
						eval: "Order.fulfil",
						flow: "Order.fulfil",
						case: "recorded",
						point: "after-start",
						change: "none",
					},
					Effect.succeed({
						person: { model: false },
						answers: [],
						replayed: [],
						case: "recorded",
						point: "after-start",
						change: "none",
						cutAt: 1,
						verdict: "pass",
						score: 1,
						reason: "no fact differs",
						spend: {
							recorded: NONE,
							replayed: NONE,
							person: NONE,
							judge: NONE,
						},
						differing: [],
					} satisfies EvalResult & EvalRunKept),
				),
			);
			expect(ran.verdict).toBe("pass");
			const seen = await browse(CHROME, view.url, async (page) => {
				await evals(page);
				await page.until(`document.querySelector(".eval-results")`);
				await page.press("Enter");
				await page.press("ArrowDown");
				await page.press("A");
				await page.until(`(${head}) !== ""`);
				await new Promise((done) => setTimeout(done, 2_500));
				const committedChosen = await page.evaluate(head);
				const dialogBefore = await page.evaluate(
					`document.querySelector("[role=dialog]") !== null`,
				);
				await page.press("ArrowRight");
				await page.press("A");
				await page.until(
					`document.querySelector("[role=dialog]")?.textContent.includes("--accept-run Order.fulfil/")`,
				);
				await page.press("Enter");
				await page.until(
					`document.querySelector(".eval-head .eval-asked.ok") || document.querySelector("[role=dialog] [role=alert]")`,
				);
				const answered = await page.evaluate(
					`document.querySelector(".eval-head .eval-asked.ok")?.textContent ?? document.querySelector("[role=dialog] [role=alert]")?.textContent`,
				);
				await page.until(
					`[...document.querySelectorAll(".eval-row .st")].map((s) => s.textContent).join() === "1 of 1 pass"`,
				);
				return {
					committedChosen,
					dialogBefore,
					answered,
					left: await page.evaluate(head),
				};
			});
			expect(seen.committedChosen).toBe(
				"nothing accepted: Order.fulfil's committed result is chosen, not a run; → chooses a run, then A accepts it",
			);
			expect(seen.dialogBefore).toBe(false);
			expect(seen.answered).toMatch(
				/^Order\.fulfil\/recorded:after-start under none: pass · accepted from Order\.fulfil\/.+--recorded--after-start--none\.json$/,
			);
			expect(seen.left).toBe("");
			const written = JSON.parse(
				readFileSync(join(root, EVAL_DIR, "fulfil.json"), "utf8"),
			) as { results: { case: string; point: string; change: string }[] };
			expect(
				written.results.map((r) => `${r.case}:${r.point}:${r.change}`),
			).toEqual(["recorded:after-start:none"]);
		}, 120_000);
	},
);
