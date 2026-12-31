import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { resolveImport } from "../../checker.js";
import { readTree, type Tree } from "../../tree.js";
import type { ClientForm } from "../../vocabulary.js";
import { readClientPages } from "./index.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function at(files: Record<string, string[]>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-page-calls-"));
	made.push(dir);
	for (const [path, lines] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), `${lines.join("\n")}\n`);
	}
	return dir;
}

function read(root: string, form: ClientForm) {
	const outside: string[] = [];
	let tree: Tree | undefined;
	const pages = readClientPages(
		root,
		"backend/src",
		[{ name: "web", path: "web", form }],
		{
			accesses: { component: () => undefined, module: () => undefined },
			unread: () => undefined,
			outside: (file, text, form) => outside.push(`${file} ${form}: ${text}`),
			route: () => undefined,
			serves: (surface) => surface === "POST /api/files",
			resolve: (from, specifier) => {
				tree ??= readTree(root);
				return resolveImport(tree, from, specifier);
			},
		},
	);
	return {
		calls: Object.fromEntries(pages.map((p) => [p.name, p.calls])),
		outside,
		files: Object.fromEntries(pages.map((p) => [p.name, p.files])),
	};
}

const CLIENT = {
	"backend/src/paths/web.ts": [
		"export const urls = {",
		...["order", "chat", "signIn", "other", "again"].map(
			(name) => `\t${name}: () => "/${name}",`,
		),
		"};",
	],
	"web/src/trpc.ts": ["export const trpc = {} as any;"],
	"web/src/auth.ts": ["export const authClient = {} as any;"],
	"web/src/context.ts": ["export const callerContext = {} as any;"],
	"web/src/pages/OrderPage.tsx": [
		'import { trpc } from "../trpc.ts";',
		"const entity = trpc.order;",
		"export function OrderPage() {",
		"\tentity.get.query({ id: 1 });",
		"\ttrpc.order.follow.subscribe({}, {});",
		"\treturn null;",
		"}",
	],
	"web/src/pages/ChatPage.tsx": [
		'import { type Flow, Panel } from "../Panel.tsx";',
		'import { trpc } from "../trpc.ts";',
		"const flows = trpc.order;",
		"const kind = flows.shipStart;",
		"const FLOW: Flow = {",
		"\tstart: { mutate: (input: unknown) => kind.mutate(input) },",
		"\tfollow: flows.shipFollow,",
		"\tsignal: flows.shipSignal,",
		"};",
		"export function ChatPage() {",
		"\treturn Panel(FLOW);",
		"}",
	],
	"web/src/Panel.tsx": [
		'import { trpc } from "./trpc.ts";',
		"export type Flow = unknown;",
		"export function Panel(flow: Flow) {",
		"\treturn [flow, trpc.audit.mark];",
		"}",
	],
	"web/src/pages/SignInPage.tsx": [
		'import { authClient } from "../auth.ts";',
		"export function SignInPage() {",
		"\treturn authClient.signIn.email({});",
		"}",
	],
	"web/src/pages/OtherPage.tsx": [
		'import { load } from "../shared.ts";',
		"export function OtherPage() {",
		"\treturn load();",
		"}",
	],
	"web/src/pages/AgainPage.tsx": [
		'import { load } from "../shared.ts";',
		"export function AgainPage() {",
		"\treturn load();",
		"}",
	],
	"web/src/shared.ts": [
		'import { trpc } from "./trpc.ts";',
		"export function load() {",
		"\tconst { get } = trpc.order;",
		'\treturn [get, fetch("/api/orders")];',
		"}",
	],
};

test("an spa page's calls, read from its module and the client files it imports: the tRPC client in place, through an alias, through a constant of a procedure; the sign-in client, the mount's two surfaces; any other use, and fetch, one line each naming the form, once a file, and that page's calls not read; its files, its module, the client's files it imports and the places they import, whatever its calls", () => {
	const root = at({
		...CLIENT,
		"web/src/app-routes.tsx": [
			'import { Route } from "react-router";',
			'import { urls } from "../../backend/src/paths/web.ts";',
			...["Order", "Chat", "SignIn", "Other", "Again"].map(
				(p) => `import { ${p}Page } from "./pages/${p}Page.tsx";`,
			),
			"export const routes = [",
			...["order", "chat", "signIn", "other", "again"].map(
				(name) =>
					`\t<Route path={urls.${name}()} element={<${name[0]?.toUpperCase()}${name.slice(1)}Page />} />,`,
			),
			"];",
		],
	});
	const callsIn = (file: string) => (surface: string) => ({
		surface,
		file: `web/src/${file}`,
	});
	expect(read(root, "spa")).toEqual({
		calls: {
			order: ["order.get", "order.follow"].map(callsIn("pages/OrderPage.tsx")),
			chat: [
				...["order.shipStart", "order.shipFollow", "order.shipSignal"].map(
					callsIn("pages/ChatPage.tsx"),
				),
				callsIn("Panel.tsx")("audit.mark"),
			],
			signIn: ["GET /api/auth/*", "POST /api/auth/*"].map(
				callsIn("pages/SignInPage.tsx"),
			),
			other: undefined,
			again: undefined,
		},
		outside: [
			"web/src/shared.ts call: { get } = trpc.order",
			'web/src/shared.ts call: fetch("/api/orders")',
		],
		files: {
			order: ["web/src/pages/OrderPage.tsx", "web/src/trpc.ts"],
			chat: [
				"web/src/Panel.tsx",
				"web/src/pages/ChatPage.tsx",
				"web/src/trpc.ts",
			],
			signIn: ["web/src/auth.ts", "web/src/pages/SignInPage.tsx"],
			other: [
				"web/src/pages/OtherPage.tsx",
				"web/src/shared.ts",
				"web/src/trpc.ts",
			],
			again: [
				"web/src/pages/AgainPage.tsx",
				"web/src/shared.ts",
				"web/src/trpc.ts",
			],
		},
	});
});

const ANOTHER_WAY: [string, string[], Record<string, string[]>, string[]][] = [
	[
		"Reexported",
		['import { trpc } from "../client.ts";', "trpc.order.get.query({});"],
		{ "web/src/client.ts": ['export { trpc } from "./trpc.ts";'] },
		[
			'web/src/pages/ReexportedPage.tsx call: import { trpc } from "../client.ts";',
			'web/src/client.ts call: export { trpc } from "./trpc.ts";',
		],
	],
	[
		"Namespace",
		['import * as api from "../trpc.ts";', "api.trpc.order.get.query({});"],
		{},
		[
			'web/src/pages/NamespacePage.tsx call: import * as api from "../trpc.ts";',
		],
	],
	[
		"Exported",
		['import { entity } from "../alias.ts";', "entity.get.query({});"],
		{
			"web/src/alias.ts": [
				'import { trpc } from "./trpc.ts";',
				"export const entity = trpc.order;",
			],
		},
		["web/src/alias.ts call: entity = trpc.order"],
	],
	[
		"Another",
		[
			'import { trpc } from "../../../admin/src/trpc.ts";',
			"trpc.order.get.query({});",
		],
		{ "admin/src/trpc.ts": ["export const trpc = {} as any;"] },
		[
			'web/src/pages/AnotherPage.tsx call: import { trpc } from "../../../admin/src/trpc.ts";',
		],
	],
	[
		"Shadowed",
		[
			'import { trpc } from "../trpc.ts";',
			"const run = (trpc: any) => trpc.order.get.query({});",
		],
		{},
		[
			"web/src/pages/ShadowedPage.tsx call: (trpc: any) => trpc.order.get.query({})",
		],
	],
	[
		"Lazy",
		['import("./Inner.tsx");'],
		{},
		['web/src/pages/LazyPage.tsx call: import("./Inner.tsx")'],
	],
	[
		"Global",
		['window.fetch("/api/orders");'],
		{},
		['web/src/pages/GlobalPage.tsx call: window.fetch("/api/orders")'],
	],
];

test("a page reaching the client another way, a dynamic import or a fetch on a global: one line each naming the form, the page's calls absent; a page module re-exporting its component followed", () => {
	const pages = [...ANOTHER_WAY.map(([name]) => name), "Barrel"];
	const root = at({
		...CLIENT,
		"backend/src/paths/web.ts": [
			"export const urls = {",
			...pages.map((p) => `\t${p.toLowerCase()}: () => "/${p.toLowerCase()}",`),
			"};",
		],
		...Object.fromEntries(
			ANOTHER_WAY.map(([name, lines]) => [
				`web/src/pages/${name}Page.tsx`,
				[...lines, `export function ${name}Page() {}`],
			]),
		),
		...Object.assign({}, ...ANOTHER_WAY.map(([, , files]) => files)),
		"web/src/pages/index.ts": [
			'export { BarrelPage } from "./BarrelPage.tsx";',
		],
		"web/src/pages/BarrelPage.tsx": [
			'import { trpc } from "../trpc.ts";',
			"export function BarrelPage() {",
			"\treturn trpc.order.get.query({});",
			"}",
		],
		"web/src/app-routes.tsx": [
			'import { Route } from "react-router";',
			'import { urls } from "../../backend/src/paths/web.ts";',
			...ANOTHER_WAY.map(
				([p]) => `import { ${p}Page } from "./pages/${p}Page.tsx";`,
			),
			'import { BarrelPage } from "./pages/index.ts";',
			"export const routes = [",
			...pages.map(
				(p) =>
					`\t<Route path={urls.${p.toLowerCase()}()} element={<${p}Page />} />,`,
			),
			"];",
		],
	});
	const { calls, outside } = read(root, "spa");
	expect({ calls, outside }).toEqual({
		calls: {
			...Object.fromEntries(
				ANOTHER_WAY.map(([name]) => [name.toLowerCase(), undefined]),
			),
			barrel: [{ surface: "order.get", file: "web/src/pages/BarrelPage.tsx" }],
		},
		outside: ANOTHER_WAY.flatMap(([, , , lines]) => lines),
	});
});

test("an ssr page's server caller, <context>.get(callerContext).<key>.<procedure>(…) in the file its module imports, read at that file; the caller held in a constant one line naming the form", () => {
	const root = at({
		...CLIENT,
		"web/src/routes.ts": [
			'import { route } from "@react-router/dev/routes";',
			'import { urls } from "../../backend/src/paths/web.ts";',
			"export default [",
			'\troute(urls.order(), "./pages/Order.tsx"),',
			'\troute(urls.other(), "./pages/Held.tsx"),',
			"];",
		],
		"web/src/pages/Order.tsx": [
			'import { load } from "./Order.server.ts";',
			"export const loader = load;",
			"export default function Order() {",
			"\treturn null;",
			"}",
		],
		"web/src/pages/Order.server.ts": [
			'import { callerContext } from "../context.ts";',
			"export function load(context: any) {",
			"\treturn context.get(callerContext).auth.me({});",
			"}",
		],
		"web/src/pages/Held.tsx": [
			'import { callerContext } from "../context.ts";',
			"export function loader(context: any) {",
			"\tconst caller = context.get(callerContext);",
			"\treturn caller.order.get({});",
			"}",
			"export default function Held() {",
			"\treturn null;",
			"}",
		],
	});
	const { calls, outside } = read(root, "ssr");
	expect({ calls, outside }).toEqual({
		calls: {
			order: [{ surface: "auth.me", file: "web/src/pages/Order.server.ts" }],
			other: undefined,
		},
		outside: [
			"web/src/pages/Held.tsx call: caller = context.get(callerContext)",
		],
	});
});

const FETCHED: [string, string, string | undefined][] = [
	[
		"Upload",
		'fetch("/api/files", { method: "POST", headers: {}, body: file });',
		undefined,
	],
	[
		"Computed",
		'fetch(url, { method: "POST" });',
		'fetch(url, { method: "POST" })',
	],
	["Bare", 'fetch("/api/files");', 'fetch("/api/files")'],
	[
		"Unwritten",
		'fetch("/api/files", { method, body: file });',
		'fetch("/api/files", { method, body: file })',
	],
	[
		"Spread",
		'fetch("/api/files", { ...init, method: "POST" });',
		'fetch("/api/files", { ...init, method: "POST" })',
	],
	[
		"Unserved",
		'fetch("/api/other", { method: "POST" });',
		'fetch("/api/other", { method: "POST" })',
	],
	[
		"Lower",
		'fetch("/api/files", { method: "post" });',
		'fetch("/api/files", { method: "post" })',
	],
];

test('fetch("<path>", { method: "<METHOD>", … }) of a route the server serves, both written as strings, read as the call of that route, in a file the page imports too; a computed path, no method written, a spread, a route not served: one line each naming the form, the page\'s calls absent', () => {
	const pages = FETCHED.map(([name]) => name);
	const root = at({
		...CLIENT,
		"backend/src/paths/web.ts": [
			"export const urls = {",
			...pages.map((p) => `\t${p.toLowerCase()}: () => "/${p.toLowerCase()}",`),
			"};",
		],
		...Object.fromEntries(
			FETCHED.map(([name, line]) => [
				`web/src/pages/${name}Page.tsx`,
				name === "Upload"
					? [
							'import { send } from "../upload.ts";',
							`export function ${name}Page() {`,
							"\treturn send;",
							"}",
						]
					: [
							`export function ${name}Page(url: string, method: string, init: object) {`,
							`\t${line}`,
							"}",
						],
			]),
		),
		"web/src/upload.ts": [
			"export async function send(file: Blob) {",
			`\treturn ${FETCHED[0]?.[1]}`,
			"}",
		],
		"web/src/app-routes.tsx": [
			'import { Route } from "react-router";',
			'import { urls } from "../../backend/src/paths/web.ts";',
			...pages.map((p) => `import { ${p}Page } from "./pages/${p}Page.tsx";`),
			"export const routes = [",
			...pages.map(
				(p) =>
					`\t<Route path={urls.${p.toLowerCase()}()} element={<${p}Page />} />,`,
			),
			"];",
		],
	});
	const { calls, outside } = read(root, "spa");
	expect({ calls, outside }).toEqual({
		calls: {
			upload: [{ surface: "POST /api/files", file: "web/src/upload.ts" }],
			...Object.fromEntries(
				pages.slice(1).map((p) => [p.toLowerCase(), undefined]),
			),
		},
		outside: FETCHED.slice(1).map(
			([name, , text]) => `web/src/pages/${name}Page.tsx call: ${text}`,
		),
	});
});
