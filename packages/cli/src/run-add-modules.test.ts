import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evalBullet, flowBullet } from "@psytogen/generator";
import { describe, expect, test, vi } from "vitest";
import {
	bytesUnder,
	OPEN,
	oneLine,
	psytogenIn,
	REPO,
	tally,
} from "./run.support.js";

vi.setConfig({ testTimeout: 30_000 });

describe("psytogen add module", () => {
	const FIXTURES = join(REPO, "packages/generator/fixtures/add-module");
	const EXPECTED = readFileSync(join(FIXTURES, "expected-files.txt"), "utf8")
		.trimEnd()
		.split("\n");
	const COMPOSER = "backend/src/wiring/trpc/appRouter.ts";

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

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
		...newArgs: string[]
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-"));
		try {
			const made = await psytogenIn(cwd, "new", "demo", ...newArgs);
			expect(made.code).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("with a root: exit 0, written N · skipped 0 (its declaration, router and rule, and those it inserted into), the hand-written files", async () => {
		await withProject(async (cwd, project) => {
			const result = await psytogenIn(cwd, "add", "module", "Order", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			const files = Object.keys(tree(project));
			for (const path of EXPECTED) expect(files).toContain(path);
			expect(readFileSync(join(project, COMPOSER), "utf8")).toContain(
				"\torder: orderRouter,\n",
			);
		});
	});

	test("with no root: the current directory", async () => {
		await withProject(async (_cwd, project) => {
			const result = await psytogenIn(project, "add", "module", "Order");
			expect(result.code).toBe(0);
			expect(result.stdout).toEqual(tally("written N · skipped 0\n"));
		});
	});

	test("from inside backend/: the project root found through its psytogen.ts, the tree byte-equal to the same command's from the root", async () => {
		const own = (dir: string): Record<string, string> => {
			const out: [string, string][] = [];
			const walk = (at: string, prefix: string) => {
				for (const entry of readdirSync(at, { withFileTypes: true })) {
					if (entry.name === "node_modules") continue;
					const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
					if (entry.isDirectory()) walk(join(at, entry.name), path);
					else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
				}
			};
			walk(dir, "");
			return Object.fromEntries(
				out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
			);
		};
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-"));
		try {
			for (const copy of ["one", "two"]) {
				expect((await psytogenIn(cwd, "new", "demo", "--dir", copy)).code).toBe(
					0,
				);
			}
			const server = join(cwd, "two", "backend");
			for (const copy of ["one", "two"]) {
				const scope = join(cwd, copy, "backend", "node_modules", "@psytogen");
				mkdirSync(scope, { recursive: true });
				symlinkSync(
					join(REPO, "packages/mapper"),
					join(scope, "mapper"),
					"dir",
				);
			}
			const fromRoot = await psytogenIn(
				join(cwd, "one"),
				"add",
				"module",
				"Stock",
			);
			const fromServer = await psytogenIn(server, "add", "module", "Stock");
			expect(fromRoot).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(fromServer).toEqual(fromRoot);
			expect(own(join(cwd, "two"))).toEqual(own(join(cwd, "one")));
			expect(existsSync(join(server, "backend"))).toBe(false);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("from inside backend/ of a project not yet installed: its psytogen.ts read as text, nothing imported, the same stdout and exit 0 as from the root, the trees byte-equal", async () => {
		const own = (dir: string): Record<string, string> => {
			const out: [string, string][] = [];
			const walk = (at: string, prefix: string) => {
				for (const entry of readdirSync(at, { withFileTypes: true })) {
					if (entry.name === "node_modules") continue;
					const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
					if (entry.isDirectory()) walk(join(at, entry.name), path);
					else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
				}
			};
			walk(dir, "");
			return Object.fromEntries(
				out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
			);
		};
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-"));
		try {
			for (const copy of ["one", "two"]) {
				expect((await psytogenIn(cwd, "new", "demo", "--dir", copy)).code).toBe(
					0,
				);
			}
			const server = join(cwd, "two", "backend");
			for (const copy of ["one", "two"]) {
				expect(existsSync(join(cwd, copy, "backend", "node_modules"))).toBe(
					false,
				);
				const declaration = join(cwd, copy, "backend", "psytogen.ts");
				writeFileSync(
					declaration,
					`${readFileSync(declaration, "utf8")}throw new Error("backend/psytogen.ts was imported");\n`,
				);
			}
			const fromRoot = await psytogenIn(
				join(cwd, "one"),
				"add",
				"module",
				"Stock",
			);
			const fromServer = await psytogenIn(server, "add", "module", "Stock");
			expect(fromRoot).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(fromServer).toEqual(fromRoot);
			expect(own(join(cwd, "two"))).toEqual(own(join(cwd, "one")));
			expect(existsSync(join(server, "backend"))).toBe(false);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("a second run writes nothing, prints each path skipped, changes no byte, exit 0", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(cwd, "add", "module", "Order", "demo");
			const before = tree(project);
			const result = await psytogenIn(cwd, "add", "module", "Order", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${EXPECTED.length}`,
					...EXPECTED.map((path) => `  ${path}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("a composer without its anchors: refused naming both, nothing written, exit 2", async () => {
		await withProject(async (cwd, project) => {
			const path = join(project, COMPOSER);
			const text = readFileSync(path, "utf8")
				.replace("\t// psytogen:routers\n", "")
				.replace("// psytogen:router-imports\n", "");
			writeFileSync(path, text);
			const before = tree(project);
			const result = await psytogenIn(cwd, "add", "module", "Order", "demo");
			expect(result).toEqual({
				code: 2,
				stdout: "",
				stderr: `psytogen: add module is refused, nothing written: ${COMPOSER} holds no single // psytogen:routers; ${COMPOSER} holds no single // psytogen:router-imports\n`,
			});
			expect(tree(project)).toEqual(before);
		});
	});

	const refused: [string, string[], string][] = [
		[
			"a lower-case name",
			["add", "module", "orderLine", "demo"],
			'the module name "orderLine" must start with an upper-case letter and hold only letters and digits',
		],
		[
			"a name with a hyphen",
			["add", "module", "Order-Line", "demo"],
			'the module name "Order-Line" must start with an upper-case letter and hold only letters and digits',
		],
		["App", ["add", "module", "App", "demo"], "appRouter"],
		["Then", ["add", "module", "Then", "demo"], "tRPC"],
		[
			"no kind",
			["add"],
			"add needs a kind: psytogen add module <Name> [root] | psytogen add entity <Module> [root] | psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root] | psytogen add gateway <Module>.<name> --reaches <system> [options] [root] | psytogen add surface <Module>.<name> --binding <binding> [options] [root]",
		],
		[
			"an unknown kind",
			["add", "job", "Order.get"],
			'unknown kind "job"; psytogen add module <Name> [root] | psytogen add entity <Module> [root] | psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root] | psytogen add gateway <Module>.<name> --reaches <system> [options] [root] | psytogen add surface <Module>.<name> --binding <binding> [options] [root]',
		],
		[
			"no name",
			["add", "module"],
			"add module needs a module name: psytogen add module <Name> [root]",
		],
		[
			"a third positional",
			["add", "module", "Order", "demo", "extra"],
			'unexpected argument "extra"',
		],
		[
			"--dir on add",
			["add", "module", "Order", "--dir", "x"],
			"--dir does not apply to add module; it applies to new",
		],
		[
			"--include on add",
			["add", "module", "Order", "--include", "x"],
			"--include does not apply to add module; it applies to check, map, diff and view",
		],
		[
			"--binding on add module",
			["add", "module", "Order", "--binding", "trpc"],
			"--binding does not apply to add module; it applies to add surface",
		],
		[
			"--no-entity, gone",
			["add", "module", "Order", "demo", "--no-entity"],
			"--no-entity",
		],
		["no psytogen.ts", ["add", "module", "Order", "nowhere"], "no psytogen.ts"],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await withProject(async (cwd, project) => {
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(stderr).not.toContain(cwd);
				expect(tree(project)).toEqual(before);
				expect(readdirSync(cwd)).toEqual(["demo"]);
			});
		});
	}

	test("Me without auth: written, exit 0", async () => {
		await withProject(async (cwd) => {
			const result = await psytogenIn(cwd, "add", "module", "Me", "demo");
			expect(result.code).toBe(0);
			expect(result.stdout).toEqual(tally("written N · skipped 0\n"));
		}, "--no-auth");
	});

	test("a service anywhere but server: exit 2, one line naming the layout, nothing written", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-"));
		try {
			mkdirSync(join(cwd, "api"));
			writeFileSync(
				join(cwd, "api/psytogen.ts"),
				'export const service = { name: "x", path: "api" };\n',
			);
			const before = tree(cwd);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"module",
				"Order",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toContain(
				'add module needs the service at backend/, as psytogen new writes it; found "api"',
			);
			expect(tree(cwd)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe("psytogen add entity", () => {
	async function withModule(body: (cwd: string) => Promise<void>) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-entity-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("written, then a second run writing nothing, exit 0 both", async () => {
		await withModule(async (cwd) => {
			const first = await psytogenIn(cwd, "add", "entity", "Order", "demo");
			expect(first.code).toBe(0);
			expect(first.stdout).toEqual(tally("written N · skipped 0\n"));
			const again = await psytogenIn(cwd, "add", "entity", "Order", "demo");
			expect(again.code).toBe(0);
			expect(again.stdout.split("\n")[0]).toBe("written 0 · skipped 8");
		});
	});

	test("a module the project does not hold: exit 2, one line naming add module", async () => {
		await withModule(async (cwd) => {
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"entity",
				"Stock",
				"demo",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toContain("psytogen add module Stock");
		});
	});
});

describe("psytogen add service", () => {
	async function withModule(
		body: (cwd: string, project: string) => Promise<void>,
		...newArgs: string[]
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-service-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo", ...newArgs)).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	test("add service Order.lookup: exit 0, written N · skipped 0, the service's file; again, written 0 · skipped N, naming it", async () => {
		await withModule(async (cwd, project) => {
			expect(
				await psytogenIn(cwd, "add", "service", "Order.lookup", "demo"),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/services/lookup.ts"),
					"utf8",
				),
			).toContain("export const lookup = service({\n");
			expect(
				await psytogenIn(cwd, "add", "service", "Order.lookup", "demo"),
			).toEqual({
				code: 0,
				stdout: tally(
					"written 0 · skipped N\n  backend/src/modules/Order/services/lookup.ts\n",
				),
				stderr: "",
			});
		});
	});

	test("--access role:billingManager: exit 0, the service, its test, roles.ts and the module's rule.ts written; --access signed-in refused, exit 2, nothing written", async () => {
		await withModule(async (cwd, project) => {
			expect(
				await psytogenIn(
					cwd,
					"add",
					"service",
					"Order.bill",
					"--access",
					"role:billingManager",
					"demo",
				),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				readFileSync(
					join(project, "backend/src/providers/procedures/roles.ts"),
					"utf8",
				),
			).toContain('export const BILLING_MANAGER = "billingManager";\n');
			const refused = await psytogenIn(
				cwd,
				"add",
				"service",
				"Order.open",
				"--access",
				"signed-in",
				"demo",
			);
			expect(refused.code).toBe(2);
			expect(refused.stdout).toBe("");
			expect(refused.stderr).toContain("a surface's gate");
			expect(
				existsSync(join(project, "backend/src/modules/Order/services/open.ts")),
			).toBe(false);
		});
	});

	test("--access role:admin under --no-auth: exit 2, naming auth", async () => {
		await withModule(async (cwd) => {
			const refused = await psytogenIn(
				cwd,
				"add",
				"service",
				"Order.purge",
				"--access",
				"role:admin",
				"demo",
			);
			expect(refused.code).toBe(2);
			expect(refused.stderr).toContain("needs auth");
		}, "--no-auth");
	});
});

describe("psytogen add gateway", () => {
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

	test("add gateway Order.rates --reaches: exit 0, written N · skipped 0, the gateway's file naming the system; again, written 0 · skipped N, naming it; a bad name, a module not added, no --reaches, a blank one or one holding a quote, exit 2, nothing written", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-gateway-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			const project = join(cwd, "demo");
			expect(
				await psytogenIn(
					cwd,
					"add",
					"gateway",
					"Order.rates",
					"--reaches",
					"a rates API",
					"demo",
				),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/gateways/rates.ts"),
					"utf8",
				),
			).toContain('\treaches: "a rates API",\n');
			expect(
				await psytogenIn(
					cwd,
					"add",
					"gateway",
					"Order.rates",
					"--reaches",
					"a rates API",
					"demo",
				),
			).toEqual({
				code: 0,
				stdout: tally(
					"written 0 · skipped N\n  backend/src/modules/Order/gateways/rates.ts\n",
				),
				stderr: "",
			});
			const before = tree(project);
			for (const [name, reaches, words] of [
				[
					"Order.gateway",
					["--reaches", "git"],
					"a name the gateway's file binds",
				],
				[
					"Customer.rates",
					["--reaches", "git"],
					'the module "Customer" is not in this project',
				],
				["Order.rates", [], "add gateway needs --reaches <system>"],
				["Order.rates", ["--reaches", " "], "it is blank"],
				["Order.rates", ["--reaches", 'a "rates" API'], "holds a quote"],
			] as const) {
				const refused = await psytogenIn(
					cwd,
					"add",
					"gateway",
					name,
					...reaches,
					"demo",
				);
				expect([refused.code, refused.stdout]).toEqual([2, ""]);
				expect(refused.stderr).toContain(words);
			}
			expect(tree(project)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe("psytogen add port and add adapter", () => {
	test("add port Order.payments writes the port, its development adapter and test, the binding and its variable; add adapter Order.payments.card writes the adapter and binds it; again, each skips; an adapter of no port, or a name the files bind, exit 2, nothing written", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-port-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			const project = join(cwd, "demo");
			const read = (path: string) => readFileSync(join(project, path), "utf8");
			const order = "backend/src/modules/Order";
			expect(
				await psytogenIn(cwd, "add", "port", "Order.payments", "demo"),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				await psytogenIn(cwd, "add", "adapter", "Order.payments.card", "demo"),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(read(`${order}/gateways/payments.ts`)).toContain(
				"\t{\n\t\tcard,\n\t\tdevelopment,\n\t\t// psytogen:adapters\n\t},\n\tORDER_PAYMENTS,\n",
			);
			expect(read("backend/src/providers/env/env.ts")).toContain(
				'export const ORDER_PAYMENTS = Config.String("ORDER_PAYMENTS").pipe(\n\tinDevelopment(Config.succeed("development")),\n);\n// psytogen:config',
			);
			expect(read(".env.example")).toContain("# ORDER_PAYMENTS=\n");
			const before = bytesUnder(project);
			expect(
				(await psytogenIn(cwd, "add", "port", "Order.payments", "demo")).stdout,
			).toMatch(/^written 0 · skipped \d+\n/);
			expect(
				(await psytogenIn(cwd, "add", "adapter", "Order.payments.card", "demo"))
					.stdout,
			).toMatch(/^written 0 · skipped \d+\n/);
			for (const [words, refusal] of [
				[["adapter", "Order.mail.smtp"], 'the port "Order.mail" is not in'],
				[["adapter", "Order.payments.bound"], "a name the adapter's file"],
				[["adapter", "Order.payments.paymentsPort"], "the port's files bind"],
				[["port", "Order.development"], "a name the port's file binds"],
			] as const) {
				const refused = await psytogenIn(cwd, "add", ...words, "demo");
				expect([refused.code, refused.stdout]).toEqual([2, ""]);
				expect(refused.stderr).toContain(refusal);
			}
			expect(bytesUnder(project)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe("psytogen add template", () => {
	test("add template Order.welcome writes the template in its directory and its test; again, each skips; a name its file binds, or no module, exit 2, nothing written", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-template-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			const project = join(cwd, "demo");
			expect(
				await psytogenIn(cwd, "add", "template", "Order.welcome", "demo"),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				readFileSync(
					join(
						project,
						"backend/src/modules/Order/templates/welcome/welcome.ts",
					),
					"utf8",
				),
			).toContain('export const welcome = template({\n\tname: "welcome",');
			const before = bytesUnder(project);
			expect(
				(await psytogenIn(cwd, "add", "template", "Order.welcome", "demo"))
					.stdout,
			).toMatch(/^written 0 · skipped \d+\n/);
			for (const [name, refusal] of [
				["Order.template", "a name the template's file binds"],
				["Mail.welcome", 'the module "Mail" is not in this project'],
			] as const) {
				const refused = await psytogenIn(cwd, "add", "template", name, "demo");
				expect([refused.code, refused.stdout]).toEqual([2, ""]);
				expect(refused.stderr).toContain(refusal);
			}
			expect(bytesUnder(project)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe("psytogen add table", () => {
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

	test("add table Order.note: exit 0, written N · skipped 0; again, written 0 · skipped N; a short name, the store's table or a module not added, exit 2, nothing written", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-table-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo")).code,
			).toBe(0);
			const project = join(cwd, "demo");
			expect(
				await psytogenIn(cwd, "add", "table", "Order.note", "demo"),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/tables/note.ts"),
					"utf8",
				),
			).toContain("export const insertNote = repository(");
			expect(
				await psytogenIn(cwd, "add", "table", "Order.note", "demo"),
			).toEqual({
				code: 0,
				stdout: tally(
					[
						"written 0 · skipped N",
						"  backend/src/modules/Order/services/addNote.test.ts",
						"  backend/src/modules/Order/services/addNote.ts",
						"  backend/src/modules/Order/tables/note.ts",
						"  backend/test/integrated/Order.note.test.ts",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			const before = tree(project);
			for (const [name, words] of [
				["Order.ab", 'the name "ab" is shorter than 3'],
				["Order.facts", "the store's own table"],
				["Customer.note", 'the module "Customer" is not in this project'],
			] as const) {
				const refused = await psytogenIn(cwd, "add", "table", name, "demo");
				expect([refused.code, refused.stdout]).toEqual([2, ""]);
				expect(refused.stderr).toContain(words);
			}
			expect(tree(project)).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

describe("psytogen add surface", () => {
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

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
		...newArgs: string[]
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-surface-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo", ...newArgs)).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	const MCP_SURFACES = "backend/src/wiring/mcp/surfaces.ts";
	const TESTS = "backend/src/modules/Order/router.test.ts";
	const ROUTES = "backend/src/modules/Order/routes.ts";

	test("trpc, with a root: exit 0, written N · skipped 0 (the service services/get.ts and router.test.ts created, router.ts and surfaces.ts inserted into), the procedure declared", async () => {
		await withProject(async (cwd, project) => {
			const result = await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(readFileSync(join(project, SURFACES), "utf8")).toContain(
				'\tname: "order.get",\n',
			);
			expect(existsSync(join(project, TESTS))).toBe(true);
		});
	});

	test("trpc --kind subscription, with a root: exit 0, written N · skipped 0, the subscription offering its streaming service declared", async () => {
		await withProject(async (cwd, project) => {
			const result = await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.watch",
				"--binding",
				"trpc",
				"--kind",
				"subscription",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(readFileSync(join(project, SURFACES), "utf8")).toContain(
				'\tname: "order.watch",\n\tmodule: "Order",\n});\n',
			);
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/router.ts"),
					"utf8",
				),
			).toContain(
				"\twatch: protectedProcedure\n\t\t.input(orderWatch.input)\n\t\t.subscription(serveStream(orderWatch)),\n",
			);
			expect(existsSync(join(project, TESTS))).toBe(true);
		});
	});

	test("http with no root: the current directory; a second surface, of a role, counts the six files it changed as written (its service and the service's test, the routes and their test, roles.ts and the module's rule.ts), none skipped, backend/psytogen.ts not among them", async () => {
		await withProject(async (_cwd, project) => {
			const first = await psytogenIn(
				project,
				"add",
				"surface",
				"Order.status",
				"--binding",
				"http",
				"--method",
				"get",
			);
			expect(first.stdout).toEqual(tally("written N · skipped 0\n"));
			const second = await psytogenIn(
				project,
				"add",
				"surface",
				"Order.purge",
				"--binding",
				"http",
				"--method",
				"post",
				"--path",
				"/order/purge-all",
				"--access",
				"role:admin",
			);
			expect(second).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(readFileSync(join(project, ROUTES), "utf8")).toContain(
				'\t\turl: "/order/purge-all",\n',
			);
		});
	});

	const DEPENDENCY =
		"run pnpm install, to install the MCP provider's dependency written into backend/package.json: @modelcontextprotocol/server@2.3.1";

	test("mcp: the provider written on first use, its package written into backend/package.json and the pnpm install line printed, exit 0", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			const before = readFileSync(
				join(project, "backend/package.json"),
				"utf8",
			);
			const argv = [
				"add",
				"surface",
				"Order.getTool",
				"--binding",
				"mcp",
				"--offers",
				"get",
				"demo",
			];
			expect(await psytogenIn(cwd, ...argv)).toEqual({
				code: 0,
				stdout: tally(`written N · skipped 0\n${DEPENDENCY}\n`),
				stderr: "",
			});
			expect(
				readFileSync(join(project, "backend/src/wiring/mcp/tools.ts"), "utf8"),
			).toContain(
				'\ttool({ name: "order_getTool", service: orderGet, approval: true }),\n',
			);
			expect(
				readFileSync(
					join(project, "backend/src/modules/Auth/commands/issueKey.ts"),
					"utf8",
				),
			).toContain('name: "auth.issueKey",');
			expect(
				readFileSync(
					join(project, "backend/src/modules/Auth/commands/listKeys.ts"),
					"utf8",
				),
			).toContain('name: "auth.listKeys",');
			expect(
				readFileSync(
					join(project, "backend/src/modules/Auth/commands/revokeKey.ts"),
					"utf8",
				),
			).toContain('name: "auth.revokeKey",');
			expect(
				readFileSync(join(project, "backend/src/wiring/mcp/mcp.ts"), "utf8"),
			).toContain(
				'app.route({\n\t\tmethod: "POST",\n\t\turl: "/mcp",\n\t\tonRequest: [requireSession],\n\t\t// psytogen:hooks\n\t\thandler: async (request, reply) => {',
			);
			expect(
				readFileSync(join(project, "backend/src/modules/Auth/auth.ts"), "utf8"),
			).not.toContain("bearer(");
			const json = JSON.parse(before);
			json.dependencies["@modelcontextprotocol/server"] = "2.3.1";
			json.dependencies = Object.fromEntries(
				Object.entries(json.dependencies).sort(([a], [b]) =>
					a < b ? -1 : a > b ? 1 : 0,
				),
			);
			expect(readFileSync(join(project, "backend/package.json"), "utf8")).toBe(
				`${JSON.stringify(json, null, "\t")}\n`,
			);
			const tree1 = tree(project);
			expect(await psytogenIn(cwd, ...argv)).toEqual({
				code: 0,
				stdout: tally(
					`written 0 · skipped N\n  backend/src/modules/Auth/services/issueKey.ts\n  backend/src/modules/Auth/services/listKeys.ts\n  backend/src/modules/Auth/services/revokeKey.ts\n  backend/src/wiring/mcp/mcp.test.ts\n  backend/src/wiring/mcp/mcp.ts\n  backend/src/wiring/mcp/module.ts\n  ${MCP_SURFACES}\n  backend/src/wiring/mcp/tools.ts\n  backend/test/integrated/mcp.test.ts\n`,
				),
				stderr: "",
			});
			expect(tree(project)).toEqual(tree1);
		});
	});

	test("mcp on a project with auth and no session reader: refused in one line, exit 2; with the reader back, written, exit 0", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			const sessions = join(project, "backend/src/modules/Auth/sessions.ts");
			const reader = readFileSync(sessions, "utf8");
			rmSync(sessions);
			const argv = [
				"add",
				"surface",
				"Order.getTool",
				"--binding",
				"mcp",
				"--offers",
				"get",
				"demo",
			];
			expect(await psytogenIn(cwd, ...argv)).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add surface is refused, nothing written: backend/src/modules/Auth/sessions.ts is absent, and what it writes reads it\n",
			});
			writeFileSync(sessions, reader);
			expect(await psytogenIn(cwd, ...argv)).toEqual({
				code: 0,
				stdout: tally(`written N · skipped 0\n${DEPENDENCY}\n`),
				stderr: "",
			});
		});
	});

	test("mcp under --no-auth: the provider without auth, the tool declaring no access", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.find",
				"--binding",
				"trpc",
				"demo",
			);
			const result = await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.findTool",
				"--binding",
				"mcp",
				"--offers",
				"find",
				"demo",
			);
			expect(result.code).toBe(0);
			expect(
				readFileSync(join(project, "backend/src/wiring/mcp/mcp.ts"), "utf8"),
			).not.toContain("better-auth");
			expect(readFileSync(join(project, MCP_SURFACES), "utf8")).toContain(
				'\tname: "order_findTool",\n\tmodule: "Mcp",\n});\n',
			);
		}, "--no-auth");
	});

	test("mcp Order.get offering get, after Order.get on trpc: exit 0, the tool order_get in tools.ts offering the service get, declared as order_getTool by Mcp", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			const result = await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"mcp",
				"--offers",
				"get",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(`written N · skipped 0\n${DEPENDENCY}\n`),
				stderr: "",
			});
			expect(
				readFileSync(join(project, "backend/src/wiring/mcp/tools.ts"), "utf8"),
			).toContain(
				'\ttool({ name: "order_get", service: orderGet, approval: true }),\n',
			);
			expect(readFileSync(join(project, MCP_SURFACES), "utf8")).toContain(
				"export const order_getTool = defineSurface({\n",
			);
		});
	});

	test("add surface Order.find after Order.get: written N · skipped 0, the service services/find.ts created, router.ts, router.test.ts and surfaces.ts changed", async () => {
		await withProject(async (cwd) => {
			await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			expect(
				await psytogenIn(
					cwd,
					"add",
					"surface",
					"Order.find",
					"--binding",
					"trpc",
					"demo",
				),
			).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
		});
	});

	test("a second run of the same surface writes nothing, changes no byte, exit 0", async () => {
		await withProject(async (cwd, project) => {
			const argv = ["add", "surface", "Order.get", "--binding", "trpc", "demo"];
			await psytogenIn(cwd, ...argv);
			const before = tree(project);
			const result = await psytogenIn(cwd, ...argv);
			expect(result).toEqual({
				code: 0,
				stdout: tally(`written 0 · skipped N\n  ${TESTS}\n  ${SURFACES}\n`),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("an anchor absent: refused, one line naming the file and the marker, nothing written, exit 2", async () => {
		await withProject(async (cwd, project) => {
			const path = join(project, "backend/src/modules/Order/router.ts");
			const text = readFileSync(path, "utf8").replace(
				"\t// psytogen:procedures\n",
				"",
			);
			writeFileSync(path, text);
			const before = tree(project);
			const result = await psytogenIn(
				cwd,
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"demo",
			);
			expect(result).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add surface is refused, nothing written: backend/src/modules/Order/router.ts holds no single // psytogen:procedures\n",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	const refused: [string, string[], string][] = [
		[
			"no module.name",
			["add", "surface", "Order", "--binding", "trpc", "demo"],
			"add surface needs <Module>.<name>",
		],
		["no surface", ["add", "surface"], "add surface needs <Module>.<name>"],
		["no --binding", ["add", "surface", "Order.get", "demo"], "--binding"],
		[
			"--binding mcp offering no service of the module",
			[
				"add",
				"surface",
				"Order.getTool",
				"--binding",
				"mcp",
				"--offers",
				"get",
				"demo",
			],
			"--offers get names no service of Order",
		],
		[
			"--binding agent without --flow",
			["add", "surface", "Order.get", "--binding", "agent", "demo"],
			"--binding agent needs --flow",
		],
		[
			"--access on mcp",
			[
				"add",
				"surface",
				"Order.getTool",
				"--binding",
				"mcp",
				"--offers",
				"get",
				"--access",
				"anyone",
				"demo",
			],
			'--access on --binding mcp takes role:<name> alone, got "anyone"',
		],
		[
			"--binding grpc",
			["add", "surface", "Order.get", "--binding", "grpc", "demo"],
			'--binding must be one of trpc, http, mcp, agent, command, got "grpc"',
		],
		[
			"a module never added",
			["add", "surface", "Customer.get", "--binding", "trpc", "demo"],
			"Customer",
		],
		[
			"a surface name upper-case",
			["add", "surface", "Order.Get", "--binding", "trpc", "demo"],
			"surface name",
		],
		[
			"then",
			["add", "surface", "Order.then", "--binding", "trpc", "demo"],
			"tRPC",
		],
		[
			"a name of 33 characters",
			[
				"add",
				"surface",
				`Order.a${"b".repeat(32)}`,
				"--binding",
				"trpc",
				"demo",
			],
			"32",
		],
		[
			"--kind on http",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"http",
				"--method",
				"get",
				"--kind",
				"query",
				"demo",
			],
			"--kind applies to --binding trpc only",
		],
		[
			"--method on trpc",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"--method",
				"get",
				"demo",
			],
			"--method applies to --binding http only",
		],
		[
			"--path on trpc",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"--path",
				"/x",
				"demo",
			],
			"--path applies to --binding http only",
		],
		[
			"--flow on trpc",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"--flow",
				"x",
				"demo",
			],
			"--flow applies to --binding agent only",
		],
		[
			"http without --method",
			["add", "surface", "Order.status", "--binding", "http", "demo"],
			"--method",
		],
		[
			"--access admin",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"--access",
				"admin",
				"demo",
			],
			"--access",
		],
		[
			"--access role:admin with --offers",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"trpc",
				"--offers",
				"list",
				"--access",
				"role:admin",
				"demo",
			],
			"a role is asked in the service's rule",
		],
		[
			"--path with whitespace",
			[
				"add",
				"surface",
				"Order.status",
				"--binding",
				"http",
				"--method",
				"get",
				"--path",
				"/a b",
				"demo",
			],
			'--path must start with "/" and hold no quote, backtick, backslash, whitespace or "${", got "/a b"',
		],
		[
			"--path holding a template's placeholder",
			[
				"add",
				"surface",
				"Order.c",
				"--binding",
				"http",
				"--method",
				"get",
				"--path",
				`/a/${OPEN}b}`,
				"demo",
			],
			`--path must start with "/" and hold no quote, backtick, backslash, whitespace or "${OPEN}", got "/a/${OPEN}b}"`,
		],
		[
			"--method of none, named as given",
			[
				"add",
				"surface",
				"Order.status",
				"--binding",
				"http",
				"--method",
				"HEAD",
				"demo",
			],
			'--method must be one of get, post, put, patch, delete, got "HEAD"',
		],
		[
			"a name declared on another binding",
			[
				"add",
				"surface",
				"Order.get",
				"--binding",
				"http",
				"--method",
				"get",
				"demo",
			],
			'the surface name "get" is refused: Order declares it with binding trpc',
		],
		[
			"a taken router key",
			["add", "surface", "Order.get", "--binding", "trpc", "demo"],
			'"get"',
		],
		[
			"--dir on add surface",
			["add", "surface", "Order.get", "--binding", "trpc", "--dir", "x"],
			"--dir does not apply to add surface; it applies to new",
		],
		[
			"--binding on check",
			["check", "--binding", "trpc"],
			"--binding does not apply to check; it applies to add surface",
		],
		[
			"a second positional root",
			["add", "surface", "Order.get", "--binding", "trpc", "demo", "extra"],
			'unexpected argument "extra"',
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await withProject(async (cwd, project) => {
				if (name === "a name declared on another binding") {
					await psytogenIn(
						cwd,
						"add",
						"surface",
						"Order.get",
						"--binding",
						"trpc",
						"demo",
					);
				}
				if (name === "a taken router key") {
					const path = join(project, "backend/src/modules/Order/router.ts");
					writeFileSync(
						path,
						readFileSync(path, "utf8").replace(
							"\t// psytogen:procedures\n",
							"\tget: 1 as never,\n\t// psytogen:procedures\n",
						),
					);
				}
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(stderr).not.toContain(cwd);
				expect(tree(project)).toEqual(before);
				expect(readdirSync(cwd)).toEqual(["demo"]);
			});
		});
	}

	for (const access of ["signed-in", "role:x"]) {
		test(`--no-auth: --access ${access} exits 2 naming --no-auth, nothing written`, async () => {
			await withProject(async (cwd, project) => {
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(
					cwd,
					"add",
					"surface",
					"Order.get",
					"--binding",
					"trpc",
					"--access",
					access,
					"demo",
				);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain("--no-auth");
				expect(tree(project)).toEqual(before);
			}, "--no-auth");
		});
	}

	test("--no-auth: --access anyone, and the default, are written", async () => {
		await withProject(async (cwd) => {
			for (const argv of [
				["Order.find", "--binding", "trpc", "--access", "anyone"],
				["Order.ping", "--binding", "http", "--method", "get"],
			]) {
				const result = await psytogenIn(cwd, "add", "surface", ...argv, "demo");
				expect(result.code, argv[0]).toBe(0);
			}
		}, "--no-auth");
	});

	test("a route another module declares, its method given in upper case: the first written from post, the second read as POST and refused naming the module, exit 2, nothing written", async () => {
		await withProject(async (cwd, project) => {
			expect(
				(await psytogenIn(cwd, "add", "module", "Stock", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Stock", "demo")).code,
			).toBe(0);
			const http = (name: string, method: string, path: string) =>
				psytogenIn(
					cwd,
					...["add", "surface", name, "--binding", "http"],
					...["--method", method, "--path", path, "demo"],
				);
			expect(await http("Order.a", "post", "/x")).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(readFileSync(join(project, ROUTES), "utf8")).toContain(
				'method: "POST",',
			);
			const before = tree(project);
			expect(await http("Stock.b", "POST", "/x")).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: the route POST /x is refused: Order already declares it in backend/src/modules/Order/surfaces.ts\n",
			});
			expect(await http("Order.h", "GET", "/health")).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: the route GET /health is refused: the server's own GET /health is in backend/src/wiring/server/app.ts\n",
			});
			expect(tree(project)).toEqual(before);
			expect((await http("Order.g", "Get", "/g")).code).toBe(0);
		});
	});

	test("a second tool offering a service another tool offers: written, each tool its own", async () => {
		await withProject(async (cwd, project) => {
			const add = (...argv: string[]) =>
				psytogenIn(cwd, "add", "surface", ...argv, "demo");
			expect((await add("Order.list", "--binding", "trpc")).code).toBe(0);
			const tool = (name: string) =>
				add(name, "--binding", "mcp", "--offers", "list");
			expect((await tool("Order.lookup")).code).toBe(0);
			expect((await tool("Order.lookup2")).code).toBe(0);
			expect(
				readFileSync(join(project, "backend/src/wiring/mcp/tools.ts"), "utf8"),
			).toContain(
				'\ttool({ name: "order_lookup", service: orderList, approval: true }),\n\ttool({ name: "order_lookup2", service: orderList, approval: true }),\n',
			);
		});
	});
});

describe("psytogen add flow", () => {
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

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-flow-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const TWENTY = [
		"backend/src/modules/Journal/follow.ts",
		"backend/src/modules/Journal/from.test.ts",
		"backend/src/modules/Journal/from.ts",
		"backend/src/modules/Journal/limits.ts",
		"backend/src/modules/Journal/procedures.test.ts",
		"backend/src/modules/Journal/services/signal.ts",
		"backend/src/modules/Order/deps.ts",
		"backend/src/modules/Order/entity.test.ts",
		"backend/src/modules/Order/facts.test.ts",
		"backend/src/modules/Order/flows.ts",
		"backend/src/modules/Order/flows/biome.json",
		"backend/src/modules/Order/flows/fulfil.test.ts",
		"backend/src/modules/Order/flows/fulfil.ts",
		"backend/src/modules/Order/fulfil.start.test.ts",
		"backend/src/modules/Order/registration.ts",
		"backend/src/modules/Order/services/follow.ts",
		"backend/src/modules/Order/services/fulfilFollow.ts",
		"backend/src/modules/Order/services/fulfilList.ts",
		"backend/src/modules/Order/services/fulfilSignal.ts",
		"backend/src/modules/Order/services/fulfilStart.test.ts",
		"backend/src/modules/Order/services/fulfilStart.ts",
		"backend/src/modules/Order/services/get.ts",
		"backend/src/modules/Order/services/make.ts",
		"backend/src/modules/Order/surfaces.ts",
		"backend/src/providers/pages/declared.ts",
		"backend/src/providers/pages/module.ts",
		"backend/src/providers/pages/navigate.test.ts",
		"backend/src/providers/pages/navigate.ts",
		"backend/src/providers/pages/pages.ts",
		"backend/src/providers/pages/urls.ts",
		"backend/src/wiring/server/address.test.ts",
		"backend/src/wiring/worker/worker.test.ts",
		"backend/src/wiring/worker/worker.ts",
		"backend/test/integrated/Order.fulfil.kill.test.ts",
		"backend/test/integrated/Order.fulfil.worker.ts",
		"backend/test/integrated/schema.test.ts",
	];

	const FLOW_VERSION = "0.0.0";

	test("with a root: exit 0, written N · skipped 0 (its files created, the test of its start among them, the services services/fulfilStart.ts, services/get.ts, services/follow.ts, services/fulfilFollow.ts and services/fulfilSignal.ts and the pages' module among them, and the rest inserted into, env.ts and .env.example among them), backend/package.json holding the engine new wrote, no install line", async () => {
		await withProject(async (cwd, project) => {
			const before = readFileSync(
				join(project, "backend/package.json"),
				"utf8",
			);
			const result = await psytogenIn(
				cwd,
				"add",
				"flow",
				"Order.fulfil",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			for (const path of TWENTY)
				expect(existsSync(join(project, path))).toBe(true);
			const briefing = readFileSync(join(project, "CLAUDE.md"), "utf8");
			expect(briefing).toContain(
				`${flowBullet().join("\n")}\n<!-- psytogen:runtime -->\n`,
			);
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/router.ts"),
					"utf8",
				),
			).toContain(
				"\tget: protectedProcedure.input(orderGet.input).query(serve(orderGet)),\n\tfollow: protectedProcedure\n",
			);
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/router.ts"),
					"utf8",
				),
			).toContain("\tfulfilStart: protectedProcedure\n");
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/router.ts"),
					"utf8",
				),
			).toContain("\tfulfilFollow: protectedProcedure\n");
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/router.ts"),
					"utf8",
				),
			).toContain("\tfulfilSignal: publicProcedure\n");
			expect(
				readFileSync(
					join(project, "backend/src/modules/Order/flows.ts"),
					"utf8",
				),
			).toContain(
				'export const fulfilFlow = defineFlow({\n\tname: "Order.fulfil",\n\tmodule: "Order",\n});\n',
			);
			const json = JSON.parse(before);
			expect(
				JSON.parse(readFileSync(join(project, "backend/package.json"), "utf8")),
			).toEqual({
				...json,
				dependencies: Object.fromEntries(
					Object.entries({
						...json.dependencies,
						effect: "4.0.5",
						"@psytogen/flow": FLOW_VERSION,
					}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
				),
			});
		});
	});

	test("after add surface Order.get: exit 0, written N · skipped N (no entity.test.ts; the service get add surface wrote left as it is), then the kept: line saying why", async () => {
		await withProject(async (cwd, project) => {
			expect(
				(
					await psytogenIn(
						cwd,
						"add",
						"surface",
						"Order.get",
						"--binding",
						"trpc",
						"demo",
					)
				).code,
			).toBe(0);
			const result = await psytogenIn(
				cwd,
				"add",
				"flow",
				"Order.fulfil",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					[
						"written N · skipped N",
						"  backend/src/modules/Order/services/get.ts",
						"kept: backend/src/modules/Order/router.ts holds a get add flow did not write, so backend/src/modules/Order/entity.test.ts, the test of the get and the follow it writes, is not written; remove the key and run add flow again to have both",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(
				existsSync(join(project, "backend/src/modules/Order/entity.test.ts")),
			).toBe(false);
		});
	});

	test("a second run, from the root with no positional: written 0 · skipped N and each path, no line, no byte changed (the listed @psytogen/flow left alone)", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo");
			const before = tree(project);
			const result = await psytogenIn(project, "add", "flow", "Order.fulfil");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${TWENTY.length}`,
					...TWENTY.map((path) => `  ${path}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("a briefing holding the flows bullet in other words: the next add flow replaces it and says so; the next run replaces nothing", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo");
			const path = join(project, "CLAUDE.md");
			const today = readFileSync(path, "utf8");
			const current = `${flowBullet().join("\n")}\n`;
			expect(today).toContain(current);
			writeFileSync(
				path,
				today.replace(
					current,
					"- Flows: its longer words\n  and a continuation line\n",
				),
			);
			const result = await psytogenIn(project, "add", "flow", "Order.ship");
			expect(result.code).toBe(0);
			const lines = result.stdout.split("\n");
			expect(lines[0]).toEqual(tally("written N · skipped N"));
			expect(lines.filter((line) => line.startsWith("replaced in "))).toEqual([
				"replaced in CLAUDE.md, its words changed: - Flows:",
			]);
			expect(readFileSync(path, "utf8")).toBe(today);
			const before = tree(project);
			const again = await psytogenIn(project, "add", "flow", "Order.ship");
			expect(again.stdout).not.toContain("replaced in ");
			expect(tree(project)).toEqual(before);
		});
	});

	test("the flow Project.totals after the read model Project.totals: exit 2, the name of its list taken by the read model's in the module's surfaces.ts, one line on stderr, nothing written; Order.shipX after OrderShip.x is written, each in its own module's registration", async () => {
		await withProject(async (cwd, project) => {
			for (const argv of [
				["add", "module", "OrderShip", "demo"],
				["add", "entity", "OrderShip", "demo"],
				["add", "flow", "OrderShip.x", "demo"],
				["add", "flow", "Order.shipX", "demo"],
				["add", "module", "Project", "demo"],
				["add", "entity", "Project", "demo"],
				[
					"add",
					"read-model",
					"Project.totals",
					"--from",
					"Project",
					"--kept",
					"inline",
					"demo",
				],
			]) {
				expect((await psytogenIn(cwd, ...argv)).code, argv.join(" ")).toBe(0);
			}
			const before = tree(project);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"flow",
				"Project.totals",
				"demo",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toBe(
				'psytogen: the flow name "totals" is refused: backend/src/modules/Project/surfaces.ts already holds totalsListSurface, and there is no flows/totals.ts; add flow did not write it\n',
			);
			expect(tree(project)).toEqual(before);
		});
	});

	test("a project listing both packages prints no line, the listed specifier left as it is", async () => {
		await withProject(async (cwd, project) => {
			const path = join(project, "backend/package.json");
			const json = JSON.parse(readFileSync(path, "utf8"));
			json.dependencies.effect = "4.0.5";
			json.dependencies["@psytogen/flow"] = "file:../elsewhere/flow.tgz";
			writeFileSync(path, `${JSON.stringify(json, null, "\t")}\n`);
			const result = await psytogenIn(
				cwd,
				"add",
				"flow",
				"Order.fulfil",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			expect(
				JSON.parse(readFileSync(path, "utf8")).dependencies["@psytogen/flow"],
			).toBe("file:../elsewhere/flow.tgz");
		});
	});

	const refused: [string, string[], string][] = [
		[
			"a module not added",
			["add", "flow", "Invoice.fulfil", "demo"],
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
		[
			"no <Module>.<name>",
			["add", "flow", "fulfil", "demo"],
			"add flow needs <Module>.<name>: psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root]",
		],
		[
			"a refused flow name",
			["add", "flow", "Order.Fulfil", "demo"],
			'the flow name "Fulfil" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a flow name of 27 characters, where no formatter runs",
			["add", "flow", `Order.f${"x".repeat(26)}`, "demo"],
			`the flow name "f${"x".repeat(26)}" is longer than 26 characters: its follow procedure "f${"x".repeat(26)}Follow" would pass the surface name's 32; run pnpm install first and the name is taken\n`,
		],
		[
			"a refused module name",
			["add", "flow", "order.fulfil", "demo"],
			'the module name "order" must start with an upper-case letter',
		],
		[
			"--binding on add flow",
			["add", "flow", "Order.fulfil", "--binding", "trpc", "demo"],
			"--binding does not apply to add flow; it applies to add surface",
		],
		[
			"a second positional root",
			["add", "flow", "Order.fulfil", "demo", "extra"],
			'unexpected argument "extra"',
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await withProject(async (cwd, project) => {
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(stderr).not.toContain(cwd);
				expect(tree(project)).toEqual(before);
				expect(readdirSync(cwd)).toEqual(["demo"]);
			});
		});
	}
});

describe("psytogen add eval", () => {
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

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-eval-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo")).code,
			).toBe(0);
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const EVAL = "backend/src/modules/Order/evals/fulfil/fulfil.eval.ts";

	test("on a project psytogen new wrote: exit 0, written N · skipped N (the eval and the module's evals.ts created, the briefing inserted into), the config skipped, the evals bullet in the briefing once", async () => {
		await withProject(async (cwd, project) => {
			const result = await psytogenIn(
				cwd,
				"add",
				"eval",
				"Order.fulfil",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally("written N · skipped N\n  vitest.evals.config.ts\n"),
				stderr: "",
			});
			expect(existsSync(join(project, EVAL))).toBe(true);
			const briefing = readFileSync(join(project, "CLAUDE.md"), "utf8");
			expect(
				briefing
					.split("\n")
					.filter((line) => line.startsWith("- Evals: each in ")),
			).toHaveLength(1);
		});
	});

	test("a repeat, from the root with no positional: written 0 · skipped N, each path printed, no byte changed", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(cwd, "add", "eval", "Order.fulfil", "demo");
			const before = tree(project);
			const result = await psytogenIn(project, "add", "eval", "Order.fulfil");
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					`written 0 · skipped N\n  backend/src/modules/Order/evals.ts\n  ${EVAL}\n  vitest.evals.config.ts\n`,
				),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("a briefing holding the evals bullet in other words: the next add eval replaces it and says so; the next run replaces nothing", async () => {
		await withProject(async (cwd, project) => {
			await psytogenIn(cwd, "add", "eval", "Order.fulfil", "demo");
			const path = join(project, "CLAUDE.md");
			const today = readFileSync(path, "utf8");
			const current = `${evalBullet().join("\n")}\n`;
			expect(today).toContain(current);
			writeFileSync(
				path,
				today.replace(current, "- Evals: its longer words\n"),
			);
			const replaced = (stdout: string) =>
				stdout.split("\n").filter((line) => line.startsWith("replaced in "));
			const result = await psytogenIn(project, "add", "eval", "Order.fulfil");
			expect(result.code).toBe(0);
			expect(replaced(result.stdout)).toEqual([
				"replaced in CLAUDE.md, its words changed: - Evals:",
			]);
			expect(readFileSync(path, "utf8")).toBe(today);
			const again = await psytogenIn(project, "add", "eval", "Order.fulfil");
			expect(replaced(again.stdout)).toEqual([]);
		});
	});

	const refused: [string, string[], string][] = [
		[
			"the flow absent, by its file",
			["add", "eval", "Order.ship", "demo"],
			'the flow "ship" is not in module Order: no backend/src/modules/Order/flows/ship.ts (add it with psytogen add flow Order.ship)',
		],
		[
			"a migration from the version the flow is at",
			["add", "migration", "Order.fulfil", "--from", "1", "demo"],
			'the migration from "1" is refused: Order.fulfil is at version "1"; change version in backend/src/modules/Order/flows/fulfil.ts first',
		],
		[
			"a module not added",
			["add", "eval", "Invoice.fulfil", "demo"],
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
		[
			"no <Module>.<flow>",
			["add", "eval", "fulfil", "demo"],
			"add eval needs <Module>.<flow>: psytogen add eval <Module>.<flow> [root]",
		],
		[
			"no name at all",
			["add", "eval"],
			"add eval needs <Module>.<flow>: psytogen add eval <Module>.<flow> [root]",
		],
		[
			"a refused flow name",
			["add", "eval", "Order.Fulfil", "demo"],
			'the flow name "Fulfil" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a refused module name",
			["add", "eval", "order.fulfil", "demo"],
			'the module name "order" must start with an upper-case letter',
		],
		[
			"--binding on add eval",
			["add", "eval", "Order.fulfil", "--binding", "trpc", "demo"],
			"--binding does not apply to add eval; it applies to add surface",
		],
		[
			"--client on add eval",
			["add", "eval", "Order.fulfil", "--client", "demo"],
			"--client does not apply to add eval; it applies to new",
		],
		[
			"--service on add eval",
			["add", "eval", "Order.fulfil", "--service", "backend", "demo"],
			"--service does not apply to add eval; it applies to check, map, diff and view",
		],
		[
			"a second positional root",
			["add", "eval", "Order.fulfil", "demo", "extra"],
			'unexpected argument "extra"',
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await withProject(async (cwd, project) => {
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(stderr).not.toContain(cwd);
				expect(tree(project)).toEqual(before);
				expect(readdirSync(cwd)).toEqual(["demo"]);
			});
		});
	}

	test("a root without backend/psytogen.ts: exit 2, one line, nothing written", async () => {
		await withProject(async (cwd, project) => {
			rmSync(join(project, "backend", "psytogen.ts"));
			const before = tree(project);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"eval",
				"Order.fulfil",
				"demo",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).not.toContain(cwd);
			expect(tree(project)).toEqual(before);
		});
	});

	test("add with an unknown kind names add eval in its usage", async () => {
		const { code, stderr } = await psytogenIn(REPO, "add", "nonsense");
		expect(code).toBe(2);
		expect(stderr).toContain(
			"psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root] | psytogen add eval <Module>.<flow> [root]",
		);
	});
});

describe("psytogen add read-model", () => {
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

	async function withProject(
		body: (cwd: string, project: string) => Promise<void>,
		flow = true,
	) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-read-model-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "module", "Order", "demo")).code,
			).toBe(0);
			expect(
				(await psytogenIn(cwd, "add", "entity", "Order", "demo")).code,
			).toBe(0);
			if (flow) {
				expect(
					(await psytogenIn(cwd, "add", "flow", "Order.fulfil", "demo")).code,
				).toBe(0);
			}
			await body(cwd, join(cwd, "demo"));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const USAGE =
		"psytogen add read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot [--tables <t>] [root]";

	for (const [kept, name, stdout] of [
		[
			"inline",
			"orderSummary",
			`written N · skipped 0\nrun pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderSummary written into backend/prisma/schema.prisma: the client gains its type, and its table order_summary is created from the migration written beside it\nrun pnpm command order.rebuild '{"name":"orderSummary"}' --as <an admin's user id> after db:deploy on a database that already holds Order's facts: an inline read model folds only the facts appended after it, and the rebuild folds each entity's row from all of its facts\n`,
		],
		[
			"after",
			"orderFeed",
			`written N · skipped 0\nrun pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderFeed written into backend/prisma/schema.prisma: the client gains its type, and its table order_feed is created from the migration written beside it\n`,
		],
		[
			"snapshot",
			"orderSnapshot",
			`written N · skipped 0\nrun pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderSnapshot written into backend/prisma/schema.prisma: the client gains its type, and its table order_snapshot is created from the migration written beside it\n`,
		],
		["on-read", "orderTotal", "written N · skipped 0\n"],
	] as const) {
		test(`kept ${kept}: exit 0, ${stdout.split("\n")[0]}, the read model declared and its files written`, async () => {
			await withProject(async (cwd, project) => {
				const result = await psytogenIn(
					cwd,
					"add",
					"read-model",
					`Order.${name}`,
					"--from",
					"Order",
					"--kept",
					kept,
					"demo",
				);
				expect(result).toEqual({ code: 0, stdout: tally(stdout), stderr: "" });
				expect(
					readFileSync(
						join(project, "backend/src/modules/Order/readModels.ts"),
						"utf8",
					),
				).toContain(`\tkept: ["${kept}"],\n`);
				for (const file of [`${name}.ts`, `${name}.test.ts`]) {
					expect(
						existsSync(
							join(project, "backend/src/modules/Order/readModels", file),
						),
					).toBe(true);
				}
				expect(readFileSync(join(project, "CLAUDE.md"), "utf8")).toContain(
					"- Read models: each in `backend/src/modules/<Module>/readModels/`",
				);
				const settings = readFileSync(
					join(project, "backend/psytogen.ts"),
					"utf8",
				).includes("append:");
				expect(settings).toBe(false);
			});
		});
	}

	test("the same command again, from the root: written 0 · skipped N and the paths, no byte changed", async () => {
		await withProject(async (cwd, project) => {
			const argv = [
				"add",
				"read-model",
				"Order.orderSummary",
				"--from",
				"Order",
				"--kept",
				"inline",
			];
			await psytogenIn(cwd, ...argv, "demo");
			const before = tree(project);
			expect(await psytogenIn(project, ...argv)).toEqual({
				code: 0,
				stdout: tally(
					[
						"written 0 · skipped N",
						"  backend/src/modules/Journal/rebuild.ts",
						"  backend/src/modules/Order/commands/index.ts",
						"  backend/src/modules/Order/commands/rebuild.test.ts",
						"  backend/src/modules/Order/commands/rebuild.ts",
						"  backend/src/modules/Order/readModels.ts",
						"  backend/src/modules/Order/readModels/orderSummary.test.ts",
						"  backend/src/modules/Order/readModels/orderSummary.ts",
						"  backend/src/modules/Order/registration.ts",
						"  backend/src/modules/Order/services/orderSummaryList.test.ts",
						"  backend/src/modules/Order/services/orderSummaryList.ts",
						"  backend/src/modules/Order/services/rebuild.test.ts",
						"  backend/src/modules/Order/services/rebuild.ts",
						"  backend/src/providers/command/command.ts",
						"  backend/src/providers/command/module.ts",
						"  backend/src/wiring/command-runner/commands.test.ts",
						"  backend/src/wiring/command-runner/commands.ts",
						"  backend/src/wiring/command-runner/main.ts",
						"  backend/src/wiring/command-runner/module.ts",
						"  backend/test/erased.ts",
						"  backend/test/integrated/Order.erased.test.ts",
						"  backend/test/integrated/Order.orderSummary.rebuild.test.ts",
						"  backend/test/integrated/Order.orderSummary.test.ts",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("--tables names the table; a module without its anchor, and a project whose composition backend/src/wiring/worker/registrations.ts is renamed (as one generated before it holds none), are refused, naming each anchor, exit 2", async () => {
		await withProject(async (cwd, project) => {
			const module = join(project, "backend/src/modules/Order/module.ts");
			const result = await psytogenIn(
				cwd,
				"add",
				"read-model",
				"Order.orderFeed",
				"--from",
				"Order",
				"--kept",
				"after",
				"--tables",
				"feed",
				"demo",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					[
						"written N · skipped 0",
						"run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model OrderFeed written into backend/prisma/schema.prisma: the client gains its type, and its table feed is created from the migration written beside it",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(readFileSync(module, "utf8")).toContain('\t\t"feed",\n');
			writeFileSync(
				module,
				readFileSync(module, "utf8").replace(
					"\t\t// psytogen:module-tables\n",
					"",
				),
			);
			renameSync(
				join(project, "backend/src/wiring/worker/registrations.ts"),
				join(project, "backend/src/modules.ts"),
			);
			const before = tree(project);
			expect(
				await psytogenIn(
					cwd,
					"add",
					"read-model",
					"Order.orderList",
					"--from",
					"Order",
					"--kept",
					"after",
					"demo",
				),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add read-model is refused, nothing written: backend/src/modules/Order/module.ts holds no single // psytogen:module-tables; backend/src/wiring/worker/registrations.ts holds no single // psytogen:registration-imports; backend/src/wiring/worker/registrations.ts holds no single // psytogen:registrations\n",
			});
			expect(tree(project)).toEqual(before);
		});
	});

	test("no flow worker: exit 2, one line, nothing written", async () => {
		await withProject(async (cwd, project) => {
			const before = tree(project);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"read-model",
				"Order.orderTotal",
				"--from",
				"Order",
				"--kept",
				"on-read",
				"demo",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toBe(
				"psytogen: add read-model needs the flow worker, which keeps a read model's facts: add a flow first (psytogen add flow <Module>.<name>)\n",
			);
			expect(tree(project)).toEqual(before);
		}, false);
	});

	const good = ["--from", "Order", "--kept", "inline"];
	const refused: [string, string[], string][] = [
		[
			"no name at all",
			["add", "read-model"],
			`add read-model needs <Module>.<name>: ${USAGE}`,
		],
		[
			"no <Module>.<name>",
			["add", "read-model", "orderSummary", ...good, "demo"],
			`add read-model needs <Module>.<name>: ${USAGE}`,
		],
		[
			"a refused module name",
			["add", "read-model", "order.orderSummary", ...good, "demo"],
			'the module name "order" must start with an upper-case letter',
		],
		[
			"a refused read model name",
			["add", "read-model", "Order.OrderSummary", ...good, "demo"],
			'the read model name "OrderSummary" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a read model name of 2 characters, where no formatter runs",
			[
				"add",
				"read-model",
				"Order.or",
				"--from",
				"Order",
				"--kept",
				"after",
				"demo",
			],
			'the read model name "or" is shorter than 3 characters (a read model name is 3 to 18): a line generated across several with it would fit the project\'s 80 columns as one, which its lint refuses; run pnpm install first and the name is taken\n',
		],
		[
			"a read model name of 19 characters, where no formatter runs",
			["add", "read-model", "Order.orderSummaryByCusto", ...good, "demo"],
			'the read model name "orderSummaryByCusto" is longer than 18 characters (a read model name is 3 to 18): a line generated with it would pass the project\'s 80 columns, which its lint refuses; run pnpm install first and the name is taken\n',
		],
		[
			"a module not added",
			["add", "read-model", "Invoice.orderSummary", ...good, "demo"],
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
		[
			"--from absent",
			["add", "read-model", "Order.orderSummary", "--kept", "inline", "demo"],
			"add read-model needs --from <Entity>: the entity whose facts the read model derives from",
		],
		[
			"the entity absent",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				"--from",
				"Customer",
				"--kept",
				"inline",
				"demo",
			],
			'the entity "Customer" is not declared in backend/src/modules/Order/entities.ts: a read model derives from its module\'s own entity',
		],
		[
			"--kept absent",
			["add", "read-model", "Order.orderSummary", "--from", "Order", "demo"],
			"add read-model needs --kept inline, after, on-read or snapshot",
		],
		[
			"--kept not one of the four",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				"--from",
				"Order",
				"--kept",
				"later",
				"demo",
			],
			'--kept must be inline, after, on-read or snapshot; got "later"',
		],
		[
			"--kept twice",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				...good,
				"--kept",
				"after",
				"demo",
			],
			"one --kept per command; a second way of keeping a read model is a hand edit of its kept",
		],
		[
			"--tables with on-read",
			[
				"add",
				"read-model",
				"Order.orderTotal",
				"--from",
				"Order",
				"--kept",
				"on-read",
				"--tables",
				"total",
				"demo",
			],
			"--tables does not apply to --kept on-read: an on-read read model keeps no table",
		],
		[
			"--tables holding a comma",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				...good,
				"--tables",
				"a,b",
				"demo",
			],
			"--tables names one table: one table per read model from this command",
		],
		[
			"the store's own table",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				...good,
				"--tables",
				"facts",
				"demo",
			],
			'the table name "facts" is the store\'s own table',
		],
		[
			"better-auth's table, with auth",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				...good,
				"--tables",
				"session",
				"demo",
			],
			'the table name "session" is better-auth\'s: with auth, user, session, account and verification are its tables',
		],
		[
			"--binding on add read-model",
			[
				"add",
				"read-model",
				"Order.orderSummary",
				...good,
				"--binding",
				"trpc",
				"demo",
			],
			"--binding does not apply to add read-model; it applies to add surface",
		],
		[
			"--from on add flow",
			["add", "flow", "Order.ship", "--from", "Order", "demo"],
			"--from does not apply to add flow; it applies to history, add migration and add read-model",
		],
		[
			"--kept on add eval",
			["add", "eval", "Order.fulfil", "--kept", "inline", "demo"],
			"--kept does not apply to add eval; it applies to add read-model",
		],
		[
			"--tables on check",
			["check", "demo", "--tables", "x"],
			"--tables does not apply to check; it applies to add read-model",
		],
		[
			"--from on trace",
			["trace", "Order.fulfil:one", "--from", "Order"],
			"--from does not apply to trace; it applies to history, add migration and add read-model",
		],
		[
			"a second positional root",
			["add", "read-model", "Order.orderSummary", ...good, "demo", "extra"],
			'unexpected argument "extra"',
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await withProject(async (cwd, project) => {
				const before = tree(project);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(stderr).not.toContain(cwd);
				expect(tree(project)).toEqual(before);
				expect(readdirSync(cwd)).toEqual(["demo"]);
			});
		});
	}

	test("add with an unknown kind names add seo before add agent, add read-model before it", async () => {
		const { code, stderr } = await psytogenIn(REPO, "add", "nonsense");
		expect(code).toBe(2);
		expect(stderr).toContain(
			`psytogen add eval <Module>.<flow> [root] | psytogen add migration <Module>.<flow> --from <version> [root] | ${USAGE} | psytogen add seo <Module> [root] | psytogen add agent [--access signed-in|role:<name>] [root] | psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root] | psytogen add agent-type <Module>.<name> [--model <name>] [root] | psytogen add provisioning [root] | psytogen add files [root] | psytogen add policies [root] | psytogen add gdpr [root] | psytogen add backup [root] | psytogen add deploy --target <provider> [root] | psytogen add table <Module>.<name> [root] | psytogen add port <Module>.<name> [root] | psytogen add adapter <Module>.<port>.<name> [root] | psytogen add template <Module>.<name> [root]\n`,
		);
	});
});

describe("psytogen add provisioning", () => {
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

	test("add provisioning: exit 0, written N · skipped 0; again, written 0 · skipped N, the tree byte-equal; --no-auth exits 2, names it, and writes nothing", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-add-provisioning-"));
		try {
			expect((await psytogenIn(cwd, "new", "demo")).code).toBe(0);
			const project = join(cwd, "demo");
			expect(await psytogenIn(cwd, "add", "provisioning", "demo")).toEqual({
				code: 0,
				stdout: tally("written N · skipped 0\n"),
				stderr: "",
			});
			const before = tree(project);
			expect(await psytogenIn(cwd, "add", "provisioning", "demo")).toEqual({
				code: 0,
				stdout: tally(
					[
						"written 0 · skipped N",
						"  backend/src/modules/Auth/commands/index.ts",
						"  backend/src/modules/Auth/commands/provision.test.ts",
						"  backend/src/modules/Auth/commands/provision.ts",
						"  backend/src/modules/Auth/commands/setRole.test.ts",
						"  backend/src/modules/Auth/commands/setRole.ts",
						"  backend/src/modules/Auth/commands/users.test.ts",
						"  backend/src/modules/Auth/commands/users.ts",
						"  backend/src/modules/Auth/gateways/credential.ts",
						"  backend/src/modules/Auth/services/provision.test.ts",
						"  backend/src/modules/Auth/services/provision.ts",
						"  backend/src/modules/Auth/services/setRole.test.ts",
						"  backend/src/modules/Auth/services/setRole.ts",
						"  backend/src/modules/Auth/services/users.test.ts",
						"  backend/src/modules/Auth/services/users.ts",
						"  backend/src/modules/Auth/users.ts",
						"  backend/src/providers/command/command.ts",
						"  backend/src/providers/command/module.ts",
						"  backend/src/wiring/command-runner/commands.test.ts",
						"  backend/src/wiring/command-runner/commands.ts",
						"  backend/src/wiring/command-runner/main.ts",
						"  backend/src/wiring/command-runner/module.ts",
						"  backend/test/integrated/Auth.provision.test.ts",
						"  backend/test/integrated/Auth.setRole.test.ts",
						"  backend/test/integrated/Auth.users.test.ts",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(tree(project)).toEqual(before);
			expect((await psytogenIn(cwd, "new", "plain", "--no-auth")).code).toBe(0);
			const plain = join(cwd, "plain");
			const plainBefore = tree(plain);
			const refused = await psytogenIn(cwd, "add", "provisioning", "plain");
			expect(refused.code).toBe(2);
			expect(refused.stdout).toBe("");
			expect(refused.stderr).toContain("--no-auth");
			expect(tree(plain)).toEqual(plainBefore);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});
