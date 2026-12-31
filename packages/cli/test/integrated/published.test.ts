import { spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, expect, test } from "vitest";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const REGISTRY = fileURLToPath(new URL("../registry.mjs", import.meta.url));
const VERSION = "9.9.9";
const INSTALL_MS = 100_000;
const CASE_MS = 200_000;

const scratch = realpathSync(
	mkdtempSync(join(tmpdir(), "psytogen-published-it-")),
);
const registry = spawn(process.execPath, [REGISTRY], {
	stdio: ["ignore", "pipe", "inherit"],
});
afterAll(() => {
	registry.kill();
	rmSync(scratch, { recursive: true, force: true });
}, 60_000);

const answered: string[] = [];
const listening = new Promise<string>((resolve, reject) => {
	registry.once("exit", () => reject(new Error("the registry did not start")));
	createInterface({ input: registry.stdout }).on("line", (line) => {
		const port = /^listening (\d+)$/.exec(line)?.[1];
		if (port === undefined) answered.push(line);
		else resolve(`127.0.0.1:${port}`);
	});
});

const env: NodeJS.ProcessEnv = Object.fromEntries([
	...Object.entries(process.env).filter(
		([key]) =>
			!key.startsWith("VITEST") && key !== "NODE_ENV" && key !== "FORCE_COLOR",
	),
	["NO_COLOR", "1"],
	["pnpm_config_cache_dir", join(scratch, "cache")],
	["pnpm_config_minimum_release_age", "0"],
]);

function ran(cwd: string, command: string, ...args: string[]) {
	const { status, stdout, stderr } = spawnSync(command, args, {
		cwd,
		env,
		encoding: "utf8",
		timeout: INSTALL_MS,
	});
	return { status, output: `${stdout}${stderr}` };
}

const puts = async () => {
	await new Promise((resolve) => setTimeout(resolve, 100));
	return answered
		.splice(0)
		.filter((line) => !line.startsWith("GET "))
		.map((line) => line.replace("PUT @psytogen/", ""));
};

test(
	"a release published to a registry: a dry run sends nothing; the seven go in their order, the command line last, each with its README.md, to the registry asked for whatever the scope's is; the same command again sends nothing, and one holding other bytes of the version is stopped; pnpm dlx starts a project there that holds no package, installs the seven at the one version, checks, and drifts in nothing",
	async () => {
		const host = await listening;
		const token = `//${host}/:_authToken=a-fake-token\n`;
		const npmrc = `@psytogen:registry=http://${host}/\n${token}`;
		writeFileSync(
			join(scratch, ".npmrc"),
			`@psytogen:registry=http://127.0.0.1:9/\n${token}`,
		);
		const { packageManager } = JSON.parse(
			readFileSync(join(REPO, "package.json"), "utf8"),
		);
		writeFileSync(
			join(scratch, "package.json"),
			JSON.stringify({ private: true, packageManager }),
		);
		const release = join(scratch, "release");
		const packed = ran(
			scratch,
			process.execPath,
			join(REPO, "scripts", "pack.mjs"),
			VERSION,
			release,
		);
		expect(packed.status, packed.output).toBe(0);
		const publish = (directory: string, ...more: string[]) =>
			ran(
				scratch,
				process.execPath,
				join(REPO, "scripts", "publish.mjs"),
				directory,
				...["--registry", `http://${host}`, ...more],
			);

		const dry = publish(release, "--dry-run");
		expect(dry.status, dry.output).toBe(0);
		expect(await puts()).toEqual([]);

		const sent = publish(release);
		expect(sent.status, sent.output).toBe(0);
		expect(await puts()).toEqual([
			"flow 201",
			"mapper 201",
			"generator 201",
			"model 201",
			"observatory 201",
			"runtime 201",
			"cli 201",
		]);
		const page = await fetch(`http://${host}/@psytogen%2fcli`);
		expect(await page.json()).toMatchObject({
			versions: {
				[VERSION]: {
					readme: expect.stringContaining(
						`pnpm dlx @psytogen/cli@${VERSION} new`,
					),
				},
			},
		});

		const again = publish(release);
		expect(again.status, again.output).toBe(0);
		expect(
			again.output.match(/: there already, the same bytes$/gm),
		).toHaveLength(7);

		const other = join(scratch, "other");
		mkdirSync(other);
		for (const file of readdirSync(release)) {
			const bytes = readFileSync(join(release, file));
			writeFileSync(
				join(other, file),
				file === "psytogen-runtime.tgz"
					? gzipSync(gunzipSync(bytes), { level: 1 })
					: bytes,
			);
		}
		const stopped = publish(other);
		expect(stopped.status, stopped.output).toBe(1);
		expect(stopped.output).toContain(
			`publish: @psytogen/runtime ${VERSION} at http://${host}/ is not this release's: `,
		);
		expect(await puts()).toEqual([]);

		writeFileSync(join(scratch, ".npmrc"), npmrc);
		const started = ran(
			scratch,
			"pnpm",
			...["dlx", `@psytogen/cli@${VERSION}`, "new", "shop"],
		);
		expect(started.status, started.output).toBe(0);
		const shop = join(scratch, "shop");
		expect(existsSync(join(shop, "vendor"))).toBe(false);
		expect(existsSync(join(shop, ".npmrc"))).toBe(false);
		writeFileSync(join(shop, ".npmrc"), npmrc);
		const install = ran(shop, "pnpm", "install", "--prefer-offline");
		expect(install.status, install.output).toBe(0);
		const lockfile = readFileSync(join(shop, "pnpm-lock.yaml"), "utf8");
		const locked = [
			...lockfile.matchAll(/^ {2}'(@psytogen\/[^@']+)@([^'(]+)':$/gm),
		].map(([, name, version]) => `${name} ${version}`);
		expect([...new Set(locked)].sort()).toEqual(
			["cli", "flow", "generator", "mapper", "observatory", "runtime"].map(
				(name) => `@psytogen/${name} ${VERSION}`,
			),
		);

		const version = ran(shop, "pnpm", "psytogen", "--version");
		expect(version.output).toContain(`psytogen ${VERSION}`);
		const check = ran(shop, "pnpm", "psytogen", "check");
		expect(check.status, check.output).toBe(0);
		const map = ran(shop, "pnpm", "psytogen", "map", "--format", "json");
		expect(map.output).toContain(`"@psytogen/model": "${VERSION}"`);
		const drift = ran(shop, "pnpm", "psytogen", "drift");
		expect(drift.status, drift.output).toBe(0);
		expect(drift.output).toContain("changed 0 · absent 0");
	},
	CASE_MS,
);
