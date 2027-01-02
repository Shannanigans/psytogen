import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { MODEL_KEYS } from "./add-agent-type.js";
import { addBackup } from "./add-backup.js";
import { addClient } from "./add-client.js";
import { addDeploy, targetProblem } from "./add-deploy.js";
import { addFiles } from "./add-files.js";
import { addModule } from "./add-module.js";
import { addAdapter, addPort } from "./add-port.js";
import { filesUnder, fullProject, WITH_AUTH } from "./fixtures.support.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});

function project(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-deploy-"));
	made.push(dir);
	newProject(dir, WITH_AUTH);
	addClient(dir, { client: "web", form: "ssr", base: "/" });
	return dir;
}
const read = (dir: string, path: string) =>
	readFileSync(join(dir, path), "utf8");
const tree = (dir: string) =>
	Object.fromEntries(filesUnder(dir).map((path) => [path, read(dir, path)]));

test("add deploy lists prisma, the command line and the provider's package where an install needs each, and run again writes nothing", () => {
	const dir = project();
	addDeploy(dir, { target: "railway" });
	const root = JSON.parse(read(dir, "package.json"));
	const backend = JSON.parse(read(dir, "backend/package.json"));
	expect(root.dependencies).toHaveProperty("@psytogen/cli");
	expect(root.devDependencies).not.toHaveProperty("@psytogen/cli");
	expect(root.devDependencies).toHaveProperty("railway");
	expect(backend.dependencies).toHaveProperty("prisma");
	expect(backend.devDependencies).not.toHaveProperty("prisma");
	const before = tree(dir);
	const again = addDeploy(dir, { target: "railway" });
	expect(again.written).toEqual([]);
	expect(again.byHand).toEqual([]);
	expect(tree(dir)).toEqual(before);
});

test("the blueprint names every setting a deployed server reads and none of development's, and one an add brings later is told", () => {
	const dir = project();
	writeFileSync(
		join(dir, ".env.example"),
		`${read(dir, ".env.example")}# WEB_PORT=5173\n# WIKI_TOKEN=\n`,
	);
	addDeploy(dir, { target: "railway" });
	const stated = read(dir, ".railway/railway.ts");
	for (const said of [
		"BETTER_AUTH_SECRET: { generator:",
		"SITE_ORIGIN:",
		'TRUST_PROXY: "true",',
		"RESEND_API_KEY: preserve(),",
		"WIKI_TOKEN: preserve(),",
	]) {
		expect(stated).toContain(said);
	}
	expect(stated).not.toMatch(/\b(WEB_PORT|PORT|HOST|POSTGRES_PASSWORD):/);
	const stop = readFileSync(
		new URL("../../runtime/src/stop.ts", import.meta.url),
		"utf8",
	);
	const within = Number(
		/STOPPED_WITHIN = (\d+)_000;/.exec(stop)?.[1] ?? Number.NaN,
	);
	expect(
		Number(/drainingSeconds: (\d+),/.exec(stated)?.[1]),
	).toBeGreaterThanOrEqual(within + 5);
	expect(stated).not.toContain("bucket");
	writeFileSync(
		join(dir, ".env.example"),
		`${read(dir, ".env.example")}S3_BUCKET=files\n`,
	);
	const { byHand } = addDeploy(dir, { target: "railway" });
	expect(
		byHand.map((line) =>
			line.replace("add by hand to .railway/railway.ts: ", ""),
		),
	).toEqual([
		"bucket,",
		"ref,",
		'const files = bucket("files", { region: "ams" });',
		'S3_BUCKET: ref(files, "BUCKET"),',
		"resources: [db, files, server],",
	]);
});

test("an add after add deploy names its setting in the blueprint once, or prints its line where the file has lost the anchor or what the line uses, and one taken out stays out", () => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-deploy-"));
	made.push(dir);
	newProject(dir, WITH_AUTH);
	addModule(dir, { name: "Order" });
	addDeploy(dir, { target: "railway" });
	const blueprint = ".railway/railway.ts";
	const before = read(dir, blueprint);
	const line = "\t\t\tORDER_PAYMENTS: preserve(),\n";
	const port = { module: "Order", name: "payments" };
	const added = addPort(dir, port);
	expect(added.written).toContain(blueprint);
	expect(added.byHand).toBeUndefined();
	const stated = read(dir, blueprint);
	expect(stated.split(line)).toHaveLength(2);
	expect(stated.replace(line, "")).toBe(before);
	writeFileSync(join(dir, blueprint), before);
	const again = addPort(dir, port);
	expect([again.written, again.byHand]).toEqual([[], undefined]);
	expect(read(dir, blueprint)).toBe(before);
	const anchorless = before.replace("\t\t\t// psytogen:settings\n", "");
	writeFileSync(join(dir, blueprint), anchorless);
	const told = addPort(dir, { module: "Order", name: "parcels" });
	expect(told.written).not.toContain(blueprint);
	expect(told.byHand).toEqual([
		"add by hand to .railway/railway.ts: ORDER_PARCELS: preserve(),",
	]);
	expect(read(dir, blueprint)).toBe(anchorless);
	const unimported = before
		.replace(/\bpreserve,\s*/, "")
		.replace(/^.*: preserve\(\),\n/gm, "");
	writeFileSync(join(dir, blueprint), unimported);
	expect(addPort(dir, { module: "Order", name: "refunds" }).byHand).toEqual([
		"add by hand to .railway/railway.ts: preserve,",
		"add by hand to .railway/railway.ts: ORDER_REFUNDS: preserve(),",
	]);
	expect(read(dir, blueprint)).toBe(unimported);
	const client = { client: "web", form: "ssr", base: "/" } as const;
	expect(addClient(dir, client).byHand).toBeUndefined();
	expect(read(dir, blueprint)).toMatch(
		/\t\t\tSITE_ORIGIN: "https:.*RAILWAY_PUBLIC_DOMAIN.*,\n\t\t\t\/\/ psytogen:settings\n/,
	);
});

test("deploy/README.md says what to give each setting a start refuses without, under What to set", () => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-deploy-"));
	made.push(dir);
	fullProject(dir, "ssr");
	addFiles(dir);
	addBackup(dir, { flow: "link:/f", runtime: "link:/r" });
	addDeploy(dir, { target: "railway" });
	const env = read(dir, "backend/src/providers/env/env.ts");
	const needed = env
		.split(/^export /m)
		.map((text) => text.split(/;$/m)[0] ?? "")
		.filter((text) => /^const [A-Z0-9_]+ = Config\b/.test(text))
		.filter((text) => !/Config\.(?:option|withDefault)\(/.test(text))
		.map((text) => /^const (\w+)/.exec(text)?.[1]);
	needed.push(...MODEL_KEYS.map(({ name }) => name));
	expect(needed).toEqual(
		expect.arrayContaining(["DATABASE_URL", "RESEND_API_KEY", "BACKUP_KEY"]),
	);
	const text = read(dir, "deploy/README.md");
	const said = text.split("\n## What to set\n")[1]?.split("\n## ")[0] ?? "";
	expect(needed.filter((name) => !said.includes(`\`${name}\``))).toEqual([]);
});

const DEPLOY = "backend/src/modules/Deploy";

test("a provider Psytogen does not supply gets all Railway does but what names Railway, its adapter blank and chosen", () => {
	const theirs = project();
	const { byHand } = addDeploy(theirs, { target: "harbor" });
	const ours = project();
	addDeploy(ours, { target: "railway" });
	const harbor = tree(theirs);
	const railway = tree(ours);
	const adapter = `${DEPLOY}/adapters/deploy/`;
	expect(Object.keys(railway).filter((path) => !(path in harbor))).toEqual([
		".railway/railway.ts",
		`${adapter}railway/README.md`,
		`${adapter}railway/index.test.ts`,
		`${adapter}railway/index.ts`,
	]);
	expect(
		Object.keys(harbor).filter((path) => railway[path] !== harbor[path]),
	).toEqual([
		`${adapter}harbor/index.test.ts`,
		`${adapter}harbor/index.ts`,
		`${DEPLOY}/gateways/deploy.ts`,
		"backend/src/providers/env/env.ts",
		"package.json",
	]);
	expect(harbor[`${adapter}harbor/index.ts`]).toContain(
		'export const harbor = adapter(deployPort, "harbor", (): Deploy => ({}));',
	);
	expect(harbor["backend/src/providers/env/env.ts"]).toContain(
		'Config.String("DEPLOY").pipe(\n\tConfig.withDefault("harbor"),',
	);
	expect(byHand).toContainEqual(
		expect.stringContaining(
			'Psytogen supplies no provider "harbor", only railway: write',
		),
	);
	const again = addDeploy(theirs, { target: "harbor" });
	expect([again.written, again.byHand]).toEqual([[], []]);
	expect(tree(theirs)).toEqual(harbor);
});

test("a second provider, by either command, is bound beside the first, which stays chosen", () => {
	const dir = project();
	addDeploy(dir, { target: "harbor" });
	const { byHand } = addDeploy(dir, { target: "railway" });
	expect(byHand).toContainEqual(
		expect.stringContaining("make it DEPLOY's default"),
	);
	addAdapter(dir, { module: "Deploy", port: "deploy", name: "quay" });
	expect(read(dir, `${DEPLOY}/gateways/deploy.ts`)).toMatch(
		/\{\n\t\tharbor,\n\t\tquay,\n\t\trailway,\n/,
	);
	expect(read(dir, `${DEPLOY}/adapters/deploy/quay/index.ts`)).toContain(
		"(): Deploy => ({})",
	);
	expect(read(dir, "backend/src/providers/env/env.ts")).toContain(
		'withDefault("harbor")',
	);
});

test("a name that no adapter can have is refused", () => {
	expect(targetProblem("harbor")).toBeUndefined();
	expect(targetProblem("fly.io")).toContain("only letters and digits");
});
