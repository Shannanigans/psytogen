import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, test } from "vitest";
import { holdsTarballs, readPsytogenPackages } from "./psytogen-packages.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0))
		rmSync(each, { recursive: true, force: true });
});

function tarball(files: Record<string, string>): Buffer {
	const blocks = Object.entries(files).flatMap(([path, text]) => {
		const bytes = Buffer.from(text);
		const header = Buffer.alloc(512);
		header.write(path, 0, 100);
		header.write(`${bytes.length.toString(8).padStart(11, "0")}\0`, 124, 12);
		header.write("ustar\0", 257, 6);
		return [header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)];
	});
	return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

describe("readPsytogenPackages", () => {
	test("each tarball of vendor/psytogen/ an override names, at its version and its build's first 12 characters; one not read, not there, not gzip, of another package or whose header's size is no octal number, is none and one line at its file; tarballs no override names are none at all", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-packages-"));
		roots.push(root);
		expect(readPsytogenPackages(root)).toEqual({ unread: [] });
		const vendor = join(root, "vendor/psytogen");
		mkdirSync(vendor, { recursive: true });
		const manifest = (json: object) =>
			tarball({
				"package/dist/index.js": "export {};\n",
				"package/package.json": JSON.stringify(json),
			});
		writeFileSync(
			join(vendor, "psytogen-runtime.tgz"),
			manifest({
				name: "@psytogen/runtime",
				version: "0.0.0",
				psytogenBuild: "3e572367ce9cf43deaceca68baa2a137",
			}),
		);
		writeFileSync(
			join(vendor, "psytogen-flow.tgz"),
			manifest({ name: "@psytogen/flow", version: "0.4.0" }),
		);
		writeFileSync(join(vendor, "psytogen-cli.tgz"), "not a tarball");
		const hostile = Buffer.alloc(1536);
		hostile.write("package/a.txt", 0, 100);
		hostile.write("-1750\0", 124, 12);
		hostile.write("ustar\0", 257, 6);
		writeFileSync(join(vendor, "psytogen-model.tgz"), gzipSync(hostile));
		writeFileSync(join(vendor, "psytogen-mapper.tgz"), manifest({ name: "x" }));
		expect(readPsytogenPackages(root)).toEqual({ unread: [] });
		expect(holdsTarballs(root)).toBe(false);
		const names = ["cli", "flow", "generator", "mapper", "model", "runtime"];
		writeFileSync(
			join(root, "pnpm-workspace.yaml"),
			`overrides:\n${names.map((name) => `  '@psytogen/${name}': file:vendor/psytogen/psytogen-${name}.tgz\n`).join("")}`,
		);
		expect(holdsTarballs(root)).toBe(true);
		expect(readPsytogenPackages(root)).toEqual({
			packages: {
				"@psytogen/flow": "0.4.0",
				"@psytogen/runtime": "0.0.0+3e572367ce9c",
			},
			unread: ["cli", "generator", "mapper", "model"].map((name) => ({
				file: `vendor/psytogen/psytogen-${name}.tgz`,
				text: `@psytogen/${name} is not read from this tarball, so its version is not on the map; put the release's own file back`,
			})),
		});
	});

	test("each package pnpm-workspace.yaml's overrides hold at an exact version, by its name, quoted or not; one there by a link, a range or a file elsewhere, one of another name or of another section is none", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-packages-"));
		roots.push(root);
		const said = (lines: readonly string[]) => {
			writeFileSync(join(root, "pnpm-workspace.yaml"), lines.join("\n"));
			return readPsytogenPackages(root);
		};
		expect(said(["packages:", "  - backend", ""])).toEqual({ unread: [] });
		expect(
			said([
				"allowBuilds:",
				"  '@psytogen/model': 1.0.0",
				"overrides:",
				"  '@psytogen/cli': 0.14.0",
				'  "@psytogen/flow": "0.14.0" # held',
				"",
				"  '@psytogen/generator': file:elsewhere/psytogen-generator.tgz",
				"  '@psytogen/mapper': link:../psytogen/packages/mapper",
				"  '@psytogen/runtime': ^0.14.0",
				"  mysql2: 3.25.0",
				"minimumReleaseAgeExclude:",
				"  '@psytogen/observatory': 0.14.0",
				"",
			]),
		).toEqual({
			packages: { "@psytogen/cli": "0.14.0", "@psytogen/flow": "0.14.0" },
			unread: [],
		});
	});
});
