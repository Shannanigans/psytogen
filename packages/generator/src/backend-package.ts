import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lineEnding } from "./write.js";

export const BACKEND_PACKAGE = "backend/package.json";

export type BackendPackagePatch = {
	readonly dependencies: Readonly<Record<string, string>>;
	readonly devDependencies: Readonly<Record<string, string>>;
	readonly scripts: Readonly<Record<string, string>>;
	readonly exports?: Readonly<Record<string, string>>;
};

export type BackendPackageFields = {
	name?: unknown;
	dependencies?: Record<string, unknown>;
	devDependencies?: Record<string, unknown>;
	scripts?: Record<string, unknown>;
	exports?: unknown;
};

export function readBackendPackage(
	root: string,
): BackendPackageFields | "absent" | "unreadable" {
	return readPackage(root, BACKEND_PACKAGE);
}

function readPackage(
	root: string,
	file: string,
): BackendPackageFields | "absent" | "unreadable" {
	const path = join(root, ...file.split("/"));
	if (!existsSync(path)) return "absent";
	try {
		return (JSON.parse(readFileSync(path, "utf8")) ??
			{}) as BackendPackageFields;
	} catch {
		return "unreadable";
	}
}

export function projectNameOf(
	fields: BackendPackageFields,
): string | undefined {
	return typeof fields.name === "string"
		? /^@([^/]+)\/backend$/.exec(fields.name)?.[1]
		: undefined;
}

function fieldsOf(root: string): BackendPackageFields {
	const read = readBackendPackage(root);
	return typeof read === "string" ? {} : read;
}

function filterOf(fields: BackendPackageFields): string {
	return typeof fields.name === "string" ? fields.name : "./backend";
}

export function installLine(
	root: string,
	packages: readonly string[],
	options: { dev?: boolean } = {},
): string {
	const dev = options.dev === true ? " --save-dev" : "";
	return `pnpm --filter ${filterOf(fieldsOf(root))} add --save-exact${dev} ${packages.join(" ")}`;
}

export function patchLine(
	root: string,
	patch: BackendPackagePatch,
): string | undefined {
	const fields = fieldsOf(root);
	const missing = (
		wanted: Readonly<Record<string, string>>,
		has: Record<string, unknown> | undefined,
	) =>
		Object.entries(wanted)
			.filter(([name]) => has?.[name] === undefined)
			.map(([name, version]) => `${name}@${version}`);
	const dependencies = missing(patch.dependencies, fields.dependencies);
	const dev = missing(patch.devDependencies, fields.devDependencies);
	const scripts = Object.entries(patch.scripts)
		.filter(([name, text]) => fields.scripts?.[name] !== text)
		.map(([name, text]) => `'${scriptKey(name)}=${text}'`);
	const parts = [
		...(dependencies.length > 0 ? [installLine(root, dependencies)] : []),
		...(dev.length > 0 ? [installLine(root, dev, { dev: true })] : []),
		...(scripts.length > 0
			? [`pnpm --filter ${filterOf(fields)} pkg set ${scripts.join(" ")}`]
			: []),
	];
	return parts.length > 0 ? parts.join(" && ") : undefined;
}

function scriptKey(name: string): string {
	return /^[A-Za-z0-9_-]+$/.test(name)
		? `scripts.${name}`
		: `scripts["${name}"]`;
}

/** Code-unit order, as pnpm sorts a dependency list. */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function merged(
	list: unknown,
	added: Readonly<Record<string, string>>,
): Record<string, unknown> {
	const all: Record<string, unknown> = {
		...((list ?? {}) as Record<string, unknown>),
		...added,
	};
	return Object.fromEntries(
		Object.keys(all)
			.sort(compare)
			.map((key) => [key, all[key]]),
	);
}

export function mergeBackendPackage(
	text: string,
	patch: BackendPackagePatch,
): string {
	const names = (record: Readonly<Record<string, string>>) =>
		Object.keys(record).length;
	const exports = patch.exports ?? {};
	if (
		names(patch.dependencies) +
			names(patch.devDependencies) +
			names(patch.scripts) +
			names(exports) ===
		0
	) {
		return text;
	}
	const json = JSON.parse(text) as Record<string, unknown>;
	if (names(exports) > 0) {
		const held =
			typeof json.exports === "string" ? { ".": json.exports } : json.exports;
		json.exports = { ...((held ?? {}) as Record<string, unknown>), ...exports };
	}
	if (names(patch.scripts) > 0) {
		json.scripts = {
			...((json.scripts ?? {}) as Record<string, unknown>),
			...patch.scripts,
		};
	}
	if (names(patch.dependencies) > 0) {
		json.dependencies = merged(json.dependencies, patch.dependencies);
	}
	if (names(patch.devDependencies) > 0) {
		json.devDependencies = merged(json.devDependencies, patch.devDependencies);
	}
	return `${JSON.stringify(json, null, "\t")}\n`
		.split("\n")
		.join(lineEnding(text));
}

export function addBackendPackage(
	root: string,
	patch: BackendPackagePatch,
): string[] {
	return addToPackage(root, BACKEND_PACKAGE, patch);
}

export function addToPackage(
	root: string,
	file: string,
	patch: BackendPackagePatch,
): string[] {
	const path = join(root, ...file.split("/"));
	const text = readFileSync(path, "utf8");
	const fields = JSON.parse(text) as BackendPackageFields;
	const absent = (
		wanted: Readonly<Record<string, string>>,
		has: Record<string, unknown> | undefined,
	) =>
		Object.fromEntries(
			Object.entries(wanted).filter(([name]) => has?.[name] === undefined),
		);
	const missing: BackendPackagePatch = {
		dependencies: absent(patch.dependencies, fields.dependencies),
		devDependencies: absent(patch.devDependencies, fields.devDependencies),
		scripts: absent(patch.scripts, fields.scripts),
		exports: absent(
			patch.exports ?? {},
			typeof fields.exports === "object" && fields.exports !== null
				? (fields.exports as Record<string, unknown>)
				: undefined,
		),
	};
	const merged = mergeBackendPackage(text, missing);
	if (merged !== text) writeFileSync(path, merged);
	return [
		...Object.entries(missing.dependencies),
		...Object.entries(missing.devDependencies),
	].map(([name, version]) => `${name}@${version}`);
}

export function makeDependency(
	root: string,
	file: string,
	name: string,
): boolean {
	const path = join(root, ...file.split("/"));
	const text = readFileSync(path, "utf8");
	const json = JSON.parse(text) as BackendPackageFields;
	const version = json.devDependencies?.[name];
	if (version === undefined || json.dependencies?.[name] !== undefined) {
		return false;
	}
	delete json.devDependencies?.[name];
	json.dependencies = merged(json.dependencies, { [name]: String(version) });
	writeFileSync(
		path,
		`${JSON.stringify(json, null, "\t")}\n`.split("\n").join(lineEnding(text)),
	);
	return true;
}

export function backendPackageProblem(
	command: string,
	root: string,
): string | undefined {
	return packageProblem(command, root, BACKEND_PACKAGE);
}

export function packageProblem(
	command: string,
	root: string,
	file: string,
): string | undefined {
	const read = readPackage(root, file);
	if (read === "absent") {
		return `${command} needs ${file} under the root, as psytogen new writes it, to write into it`;
	}
	if (read === "unreadable") {
		return `${command} cannot write into ${file}: it is not JSON`;
	}
	return undefined;
}

export const FLOW_PACKAGE = "@psytogen/flow";

export const RUNTIME_PACKAGE = "@psytogen/runtime";

export const EFFECT_VERSION = "4.0.5";
